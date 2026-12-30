// server.ts
import "dotenv/config";
import express from "express";
import fs3 from "node:fs";
import path3 from "node:path";

// server/authVerify.ts
import fs from "node:fs";
import path from "node:path";
var cachedFbConfig = null;
function getFirebaseConfig() {
  if (cachedFbConfig) return cachedFbConfig;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf8");
    cachedFbConfig = JSON.parse(raw);
    return cachedFbConfig;
  } catch {
    return null;
  }
}
async function verifyFirebaseUserDetailed(idToken, fetchImpl = fetch) {
  if (!idToken) {
    return { ok: false, status: 401, reason: "no_token", message: "No ID token provided." };
  }
  const cfg = getFirebaseConfig();
  if (!cfg || !cfg.apiKey) {
    return {
      ok: false,
      status: 500,
      reason: "server_error",
      message: "Firebase server configuration is missing."
    };
  }
  try {
    const res = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken })
      }
    );
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const detail = errBody.error?.message || `HTTP ${res.status}`;
      if (res.status >= 500) {
        return {
          ok: false,
          status: 500,
          reason: "server_error",
          message: `Firebase token verification error (${detail}).`
        };
      }
      return {
        ok: false,
        status: 401,
        reason: "invalid_token",
        message: `Firebase ID token could not be verified (${detail}).`
      };
    }
    const data = await res.json();
    const u = data.users?.[0];
    if (!u?.localId) {
      return {
        ok: false,
        status: 401,
        reason: "invalid_token",
        message: "Firebase ID token did not return a user record."
      };
    }
    return {
      ok: true,
      user: {
        uid: u.localId,
        email: u.email ?? null,
        emailVerified: Boolean(u.emailVerified),
        displayName: u.displayName ?? null
      }
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      reason: "server_error",
      message: err instanceof Error && err.message ? `Token verification request failed: ${err.message}` : "Token verification request failed."
    };
  }
}
async function verifyFirebaseUser(idToken) {
  const res = await verifyFirebaseUserDetailed(idToken);
  return res.ok ? res.user : null;
}
async function checkUserAdminInFirestore(idToken, uid, fetchImpl = fetch) {
  if (!idToken) {
    return { ok: false, status: 401, reason: "no_token", message: "No ID token provided." };
  }
  if (!uid) {
    return { ok: false, status: 401, reason: "invalid_token", message: "Missing user ID." };
  }
  const cfg = getFirebaseConfig();
  if (!cfg || !cfg.projectId || !cfg.firestoreDatabaseId) {
    return {
      ok: false,
      status: 500,
      reason: "server_error",
      message: "Firebase project or database configuration is missing."
    };
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`
      }
    });
    if (res.status === 404) {
      return {
        ok: false,
        status: 403,
        reason: "document_not_found",
        message: `User document users/${uid} was not found.`
      };
    }
    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        reason: "invalid_token",
        message: "Firestore rejected the Firebase ID token (HTTP 401)."
      };
    }
    if (res.status === 403) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        status: 403,
        reason: "firestore_permission_denied",
        message: `Firestore denied reading users/${uid} (HTTP 403)${errText ? `: ${errText.slice(0, 140)}` : "."}`
      };
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        status: 500,
        reason: "server_error",
        message: `Firestore error while reading users/${uid} (HTTP ${res.status})${errText ? `: ${errText.slice(0, 140)}` : "."}`
      };
    }
    const data = await res.json();
    const isAdminField = data.fields?.is_admin;
    if (!isAdminField) {
      return {
        ok: false,
        status: 403,
        reason: "is_admin_missing_or_false",
        message: `User document users/${uid} does not have an is_admin field.`
      };
    }
    if (isAdminField.booleanValue !== true) {
      const state = isAdminField.booleanValue === false ? "is_admin is false" : "is_admin is not boolean true";
      return {
        ok: false,
        status: 403,
        reason: "is_admin_missing_or_false",
        message: `User document users/${uid}: ${state}.`
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      reason: "server_error",
      message: err instanceof Error && err.message ? `Could not read users/${uid} from Firestore: ${err.message}` : `Could not read users/${uid} from Firestore.`
    };
  }
}
function extractBearerToken(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

// server/adminMetrics.ts
import { DateTime as DateTime2 } from "luxon";

// src/lib/deadline.ts
import { DateTime } from "luxon";
function resolveValidTimezone(tz, fallback = "Africa/Lagos") {
  if (tz && tz.trim()) {
    const candidate = tz.trim();
    const dt = DateTime.now().setZone(candidate);
    if (dt.isValid) return candidate;
  }
  const fb = DateTime.now().setZone(fallback);
  if (fb.isValid) return fallback;
  return "UTC";
}
function buildDeadlineUtcIso(input) {
  const resolvedTimezone = resolveValidTimezone(input.timezone, resolveValidTimezone(input.userTimezone));
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date.trim())) {
    return {
      deadlineAtIso: null,
      resolvedTimezone,
      defaultedTime: false
    };
  }
  const dateStr = input.date.trim();
  let timeStr = "23:59";
  let defaultedTime = true;
  if (input.time && /^\d{1,2}:\d{2}$/.test(input.time.trim())) {
    const [hStr, mStr] = input.time.trim().split(":");
    const h = Number(hStr);
    const m = Number(mStr);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      timeStr = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      defaultedTime = false;
    }
  }
  const dt = DateTime.fromISO(`${dateStr}T${timeStr}:00`, { zone: resolvedTimezone });
  if (!dt.isValid) {
    return {
      deadlineAtIso: null,
      resolvedTimezone,
      defaultedTime: false
    };
  }
  return {
    deadlineAtIso: dt.toUTC().toISO(),
    resolvedTimezone,
    defaultedTime
  };
}
var KIND_PRIORITY = {
  day_of: 5,
  "2d": 4,
  "7d": 3,
  halfway: 2,
  next_day: 1
};
var KIND_LABEL = {
  next_day: "next morning",
  halfway: "halfway",
  "7d": "7-day",
  "2d": "2-day",
  day_of: "day-of"
};
function computeReminderSchedule(deadlineAtIso, userTimezone, nowIso) {
  if (!deadlineAtIso) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: false,
      isClosed: false,
      summaryText: "No reminders scheduled until a deadline is added."
    };
  }
  const tz = resolveValidTimezone(userTimezone);
  const deadlineDt = DateTime.fromISO(deadlineAtIso, { zone: "utc" }).setZone(tz);
  const nowDt = nowIso ? DateTime.fromISO(nowIso, { zone: "utc" }).setZone(tz) : DateTime.now().setZone(tz);
  if (!deadlineDt.isValid) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: false,
      isClosed: false,
      summaryText: "Invalid deadline date."
    };
  }
  if (deadlineDt <= nowDt) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: false,
      isClosed: true,
      summaryText: "This deadline has already passed."
    };
  }
  const nowDay = nowDt.startOf("day");
  const deadlineDay = deadlineDt.startOf("day");
  const daysAway = Math.round(deadlineDay.diff(nowDay, "days").days);
  if (daysAway <= 0) {
    return {
      upcoming: [],
      passedLabels: [],
      closesToday: true,
      isClosed: false,
      summaryText: "Closing today \u2014 no reminder will be scheduled. Apply today before it closes."
    };
  }
  const candidates = [];
  if (daysAway < 3) {
    candidates.push({ kind: "next_day", day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: "day_of", day: deadlineDay });
  } else if (daysAway <= 14) {
    candidates.push({ kind: "next_day", day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: "2d", day: deadlineDay.minus({ days: 2 }) });
    candidates.push({ kind: "day_of", day: deadlineDay });
  } else if (daysAway <= 45) {
    candidates.push({ kind: "next_day", day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: "7d", day: deadlineDay.minus({ days: 7 }) });
    candidates.push({ kind: "2d", day: deadlineDay.minus({ days: 2 }) });
    candidates.push({ kind: "day_of", day: deadlineDay });
  } else {
    candidates.push({ kind: "next_day", day: nowDay.plus({ days: 1 }) });
    candidates.push({ kind: "halfway", day: nowDay.plus({ days: Math.floor(daysAway / 2) }) });
    candidates.push({ kind: "7d", day: deadlineDay.minus({ days: 7 }) });
    candidates.push({ kind: "2d", day: deadlineDay.minus({ days: 2 }) });
    candidates.push({ kind: "day_of", day: deadlineDay });
  }
  const passedLabels = [];
  const byLocalDate = /* @__PURE__ */ new Map();
  for (const c of candidates) {
    const sendDt = c.day.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
    if (sendDt <= nowDt) {
      passedLabels.push(KIND_LABEL[c.kind]);
      continue;
    }
    if (sendDt >= deadlineDt) {
      continue;
    }
    const localDate = sendDt.toISODate() || sendDt.toFormat("yyyy-MM-dd");
    const existing = byLocalDate.get(localDate);
    if (!existing || KIND_PRIORITY[c.kind] > KIND_PRIORITY[existing.kind]) {
      byLocalDate.set(localDate, { kind: c.kind, sendDt });
    }
  }
  const upcoming = Array.from(byLocalDate.entries()).sort((a, b) => a[1].sendDt.toMillis() - b[1].sendDt.toMillis()).slice(0, 5).map(([localDate, item]) => ({
    kind: item.kind,
    sendAtIso: item.sendDt.toUTC().toISO() || "",
    localDate,
    localLabel: item.sendDt.toFormat("ccc d MMM"),
    passed: false
  }));
  if (upcoming.length === 0) {
    return {
      upcoming: [],
      passedLabels,
      closesToday: false,
      isClosed: false,
      summaryText: "This deadline closes before the next 9am reminder."
    };
  }
  const dateList = upcoming.map((u) => u.localLabel);
  const formattedDates = dateList.length === 1 ? dateList[0] : `${dateList.slice(0, -1).join(", ")} and ${dateList[dateList.length - 1]}`;
  const timeNote = upcoming.length === 1 ? "at 9am" : upcoming.length === 2 ? "both at 9am" : "all at 9am";
  return {
    upcoming,
    passedLabels,
    closesToday: false,
    isClosed: false,
    summaryText: `By email on ${formattedDates}, ${timeNote}.`
  };
}
function formatTimeLeftForSubject(deadlineAtIso, userTimezone, nowIso) {
  if (!deadlineAtIso) return "soon";
  const tz = resolveValidTimezone(userTimezone);
  const deadlineDt = DateTime.fromISO(deadlineAtIso, { zone: "utc" }).setZone(tz);
  const nowDt = nowIso ? DateTime.fromISO(nowIso, { zone: "utc" }).setZone(tz) : DateTime.now().setZone(tz);
  if (!deadlineDt.isValid) return "soon";
  const diffMs = deadlineDt.toMillis() - nowDt.toMillis();
  if (diffMs <= 0) return "0 hours";
  const diffHours = diffMs / (1e3 * 60 * 60);
  if (diffHours < 24) {
    const hrs = Math.max(1, Math.ceil(diffHours));
    return `${hrs} ${hrs === 1 ? "hour" : "hours"}`;
  }
  const calendarDaysDiff = Math.floor(
    deadlineDt.startOf("day").diff(nowDt.startOf("day"), "days").days
  );
  const floorDays = Math.max(1, Math.floor(diffHours / 24));
  const days = calendarDaysDiff >= 1 ? Math.min(floorDays, calendarDaysDiff) : floorDays;
  return `${days} ${days === 1 ? "day" : "days"}`;
}
var MINUTE_MS = 60 * 1e3;
var HOUR_MS = 60 * MINUTE_MS;
var DAY_MS = 24 * HOUR_MS;
var THREE_DAYS_MS = 3 * DAY_MS;
var SEVEN_DAYS_MS = 7 * DAY_MS;
function formatDeadlineFull(deadlineAtIso, userTimezone) {
  if (!deadlineAtIso) return "No deadline set";
  const tz = resolveValidTimezone(userTimezone);
  const dt = DateTime.fromISO(deadlineAtIso, { zone: "utc" }).setZone(tz);
  if (!dt.isValid) return "No deadline set";
  const city = tz.includes("/") ? tz.split("/").pop()?.replace(/_/g, " ") : tz;
  return `${dt.toFormat("ccc d MMM yyyy")}, ${dt.toFormat("h:mma").toLowerCase()} ${city} time`;
}
var MAX_ELIGIBILITY_RULES = 6;
var SUBMISSION_ITEM_RE = /\b(cv|resume|curriculum vitae|transcript|passport|national id|nin\b|id card|valid id|student id|admission letter|acceptance letter|recommendation|reference letter|referee|photo|photograph|headshot|essay|personal statement|statement of purpose|sop\b|motivation letter|cover letter|research proposal|writing sample|portfolio|certificate|diploma|degree copy|birth certificate|application form|online form|fee\b|payment|receipt|interview|video|pitch deck|ielts|toefl|gre\b|gmat\b|english proficiency|proof of|copy of|letter of|word limit|words\b|pdf\b|doc\b|docx\b|submit|upload|attach|send a|prepare)\b/i;
var ELIGIBILITY_RULE_RE = /\b(citizen|citizenship|nationality|national of|nigerian|nigeria|african|africa|latam|latin america|eastern europe|european|west africa|sub[- ]saharan|international student|resident|residing|living in|based in|located in|location:|undergraduate|postgraduate|graduate\b|masters?|m\.?sc|phd|doctoral|doctorate|secondary school|high school|final[- ]year|fresh graduate|\d00\s*level|\byear\s*[1-6]\b|cgpa|gpa|2:1|2:2|first class|second class|third class|honours|honors|grade|minimum score|age\b|years? old|under \d{2}|aged \d{2}|born (after|before|on)|no older than|female|women|male|gender|stem\b|degree in|field of|major in|enrolled in|years? of experience|\d+\+?\s*years?\b|open to|must be|applicants must|eligible|no prior)\b/i;
var WORKING_HOURS_NOISE_RE = /\b(working hours|business hours|core hours|overlap\s+with|time\s*zone\s+overlap|hours\s+per\s+week|hours\/week|shift|flexible\s+hours|availability|work\s+(?:in|during)\s+(?:us|uk|eu|est|pst|cet|gmt|utc)\s+hours)\b/i;
var SOFT_SKILL_NOISE_RE = /\b(strong communication|excellent communication|team player|self[- ]starter|detail[- ]oriented|problem[- ]solving|fast learner|passion for|ability to work independently|proactive|collaborative mindset)\b/i;
var TECH_SKILL_WORD_RE = /\b(python|javascript|typescript|node\.?js|nodejs|react(?:\.js)?|next\.?js|vue(?:\.js)?|angular|svelte|rust|golang|\bgo\b|java\b|kotlin|swift|c\+\+|c#|php|ruby|rails|django|flask|fastapi|express(?:\.js)?|nest\.?js|laravel|spring\s*boot|sql|postgres(?:ql)?|mysql|mariadb|mongodb|redis|sqlite|firebase|supabase|dynamodb|graphql|rest\s*apis?|apis?|grpc|microservices|docker|kubernetes|k8s|terraform|aws|gcp|google cloud|azure|cloud\b|ci\/cd|git\b|github|gitlab|linux|html|css|tailwind|sass|webpack|vite|prisma|drizzle|sequelize|crm|salesforce|hubspot|zendesk|jira|notion|figma|power\s*bi|tableau|excel|spark|airflow|kafka|pandas|numpy|pytorch|tensorflow|machine learning|llm|ai tools|frameworks?|databases?|backend|frontend|full[- ]?stack|devops|testing|jest|playwright|cypress|unit test|oauth|jwt|stripe|webhooks?|saas|erp)\b/i;
var PURE_ELIGIBILITY_WITHOUT_SKILL_RE = /\b(citizen|citizenship|nationality|national of|based in|located in|living in|residing in|resident|location:|latam|latin america|eastern europe|africa|nigeria|nigerian|europe|asia|undergraduate|postgraduate|graduate\b|masters?|m\.?sc|phd|doctoral|doctorate|secondary school|high school|\d00\s*level|\byear\s*[1-6]\b|final[- ]year|cgpa|gpa|2:1|2:2|first class|second class|third class|age\b|years? old|under \d{2}|aged \d{2}|born (after|before|on)|no older than|female|women|male|gender)\b/i;
var EXPERIENCE_YEARS_RE = /\b(\d+\s*\+?\s*(?:[-–]\s*\d+\s*)?years?(?:\s+of)?(?:\s+[\w/-]+){0,3}\s+experience|years?\s+of\s+experience|minimum\s+\d+\s*\+?\s*years?)\b/i;
var LOCATION_ONLY_REGION_RE = /^(?:location\s*:\s*)?(?:based in|located in|living in|residing in|residents? of|open to|from|candidates? in|applicants? in|must be in|citizens? of|nationals? of)?\s*(?:latam|latin america|africa|sub[- ]saharan africa|west africa|east africa|north africa|south africa|eastern europe|western europe|europe|eu|asia|southeast asia|south asia|middle east|mena|north america|south america|nigeria|ghana|kenya|rwanda|egypt|morocco|uk|united kingdom|us|usa|united states|canada|remote|emea|apac|global|worldwide)(?:\s*(?:,|\/|or|and)\s*(?:latam|latin america|africa|sub[- ]saharan africa|west africa|east africa|north africa|south africa|eastern europe|western europe|europe|eu|asia|southeast asia|south asia|middle east|mena|north america|south america|nigeria|ghana|kenya|rwanda|egypt|morocco|uk|united kingdom|us|usa|united states|canada|remote|emea|apac|global|worldwide))*$/i;
var LOCATION_PREFIX_RE = /^(?:location\s*:\s*|based\s+in\s+|located\s+in\s+|living\s+in\s+|residing\s+in\s+|residents?\s+of\s+|must\s+be\s+(?:based|located|living|residing)\s+in\s+|open\s+to\s+(?:candidates|applicants|residents)\s+(?:in|from)\s+|from\s+|candidates?\s+in\s+|applicants?\s+in\s+)/i;
var KNOWN_REGIONS_MAP = [
  { pattern: /\b(latam|latin america)\b/i, canonical: "LATAM" },
  { pattern: /\bsub[- ]saharan africa\b/i, canonical: "Sub-Saharan Africa" },
  { pattern: /\bwest africa\b/i, canonical: "West Africa" },
  { pattern: /\beast africa\b/i, canonical: "East Africa" },
  { pattern: /\bnorth africa\b/i, canonical: "North Africa" },
  { pattern: /\bsouth africa\b/i, canonical: "South Africa" },
  { pattern: /\bafrica\b/i, canonical: "Africa" },
  { pattern: /\beastern europe\b/i, canonical: "Eastern Europe" },
  { pattern: /\bwestern europe\b/i, canonical: "Western Europe" },
  { pattern: /\beurope\b/i, canonical: "Europe" },
  { pattern: /\bnigeria\b/i, canonical: "Nigeria" },
  { pattern: /\bghana\b/i, canonical: "Ghana" },
  { pattern: /\bkenya\b/i, canonical: "Kenya" },
  { pattern: /\brwanda\b/i, canonical: "Rwanda" },
  { pattern: /\bmena\b/i, canonical: "MENA" },
  { pattern: /\bmiddle east\b/i, canonical: "Middle East" },
  { pattern: /\bemea\b/i, canonical: "EMEA" },
  { pattern: /\bapac\b/i, canonical: "APAC" },
  { pattern: /\b(?:uk|united kingdom)\b/i, canonical: "UK" },
  { pattern: /\b(?:usa|united states|\bus\b)\b/i, canonical: "US" },
  { pattern: /\bcanada\b/i, canonical: "Canada" },
  { pattern: /\bsoutheast asia\b/i, canonical: "Southeast Asia" },
  { pattern: /\bsouth asia\b/i, canonical: "South Asia" },
  { pattern: /\basia\b/i, canonical: "Asia" }
];
function isSubmissionItem(item) {
  const trimmed = item.trim();
  if (!trimmed) return false;
  if (SUBMISSION_ITEM_RE.test(trimmed)) return true;
  if (ELIGIBILITY_RULE_RE.test(trimmed)) return false;
  return false;
}
function isWorkingHoursOrSoftRule(item) {
  const trimmed = item.trim();
  if (!trimmed) return true;
  if (WORKING_HOURS_NOISE_RE.test(trimmed)) return true;
  if (SOFT_SKILL_NOISE_RE.test(trimmed) && !PURE_ELIGIBILITY_WITHOUT_SKILL_RE.test(trimmed)) {
    return true;
  }
  return false;
}
function isSkillOrToolItem(item) {
  const trimmed = item.trim();
  if (!trimmed) return false;
  if (!TECH_SKILL_WORD_RE.test(trimmed)) return false;
  if (EXPERIENCE_YEARS_RE.test(trimmed)) {
    const skillMatches = trimmed.match(new RegExp(TECH_SKILL_WORD_RE.source, "gi")) || [];
    if (skillMatches.length <= 1) return false;
  }
  if (PURE_ELIGIBILITY_WITHOUT_SKILL_RE.test(trimmed)) return false;
  return true;
}
function extractSkillNames(raw) {
  const cleaned = raw.trim().replace(/^(?:experience\s+(?:with|in)|proficiency\s+(?:with|in)|strong\s+(?:knowledge|experience|skills?)\s+(?:of|in|with)|knowledge\s+of|familiarity\s+with|hands[- ]on\s+(?:experience\s+)?(?:with|in)|skills?\s*:\s*|tools?\s*:\s*|tech\s*stack\s*:\s*|must\s+know|proficient\s+in|working\s+knowledge\s+of)\s*/i, "").replace(/^(?:required|preferred|bonus|nice\s+to\s+have)\s*:\s*/i, "").replace(/\.$/, "").trim();
  if (!cleaned) return [];
  const protectedStr = cleaned.replace(/ci\/cd/gi, "CI__CD");
  const tokens = splitOutsideParens(protectedStr, /* @__PURE__ */ new Set([",", ";", "/"])).flatMap((part) => part.split(/\s+(?:and|or)\s+/i)).map(
    (t) => t.replace(/CI__CD/g, "CI/CD").replace(/^[\s•*\-–—]+/, "").replace(/^(?:a|an|the)\s+/i, "").replace(/\s+(?:experience|skills?|knowledge|proficiency|expertise|background|tools?)$/i, "").trim()
  ).filter((t) => t.length >= 2 && t.length <= 40);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const t of tokens) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    if (isWorkingHoursOrSoftRule(t)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}
function isPureLocationRule(rule) {
  const trimmed = rule.trim().replace(/\.$/, "");
  if (!trimmed) return false;
  if (/\b(undergraduate|postgraduate|graduate|masters?|phd|level|cgpa|gpa|2:1|2:2|first class|second class|age|years? old|under \d{2}|years?\s+of\s+experience|experience|female|women|male|degree|course|computer science|engineering)\b/i.test(
    trimmed
  )) {
    return false;
  }
  if (/^location\s*:/i.test(trimmed)) return true;
  if (LOCATION_ONLY_REGION_RE.test(trimmed)) return true;
  return false;
}
function extractLocationTokens(rule) {
  const stripped = rule.trim().replace(/\.$/, "").replace(LOCATION_PREFIX_RE, "").trim();
  if (!stripped) return [];
  const parts = splitOutsideParens(stripped, /* @__PURE__ */ new Set([",", ";", "/"])).flatMap((p) => p.split(/\s+(?:or|and)\s+/i)).map((p) => p.trim()).filter(Boolean);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const part of parts) {
    const matched = KNOWN_REGIONS_MAP.find((r) => r.pattern.test(part));
    const label = matched ? matched.canonical : part;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}
function formatLocationList(places) {
  if (places.length === 0) return "";
  if (places.length === 1) return `Location: ${places[0]}`;
  if (places.length === 2) return `Location: ${places[0]} or ${places[1]}`;
  return `Location: ${places.slice(0, -1).join(", ")} or ${places[places.length - 1]}`;
}
function mergeLocationEligibilityRules(rules) {
  const locationPlaces = [];
  const seenPlaces = /* @__PURE__ */ new Set();
  let firstLocationIndex = -1;
  let locationRuleCount = 0;
  const nonLocation = [];
  for (let i = 0; i < rules.length; i += 1) {
    const r = rules[i].trim();
    if (!r) continue;
    if (isPureLocationRule(r)) {
      if (firstLocationIndex === -1) firstLocationIndex = i;
      locationRuleCount += 1;
      for (const place of extractLocationTokens(r)) {
        const key = place.toLowerCase();
        if (!seenPlaces.has(key)) {
          seenPlaces.add(key);
          locationPlaces.push(place);
        }
      }
    } else {
      nonLocation.push({ index: i, text: r });
    }
  }
  if (locationRuleCount <= 1) {
    return rules.map((r) => r.trim()).filter(Boolean);
  }
  const mergedLocation = formatLocationList(locationPlaces);
  const result = [];
  let inserted = false;
  for (const item of nonLocation) {
    if (!inserted && item.index > firstLocationIndex) {
      result.push(mergedLocation);
      inserted = true;
    }
    result.push(item.text);
  }
  if (!inserted && mergedLocation) {
    result.push(mergedLocation);
  }
  return result;
}
function splitOutsideParens(input, delimiters) {
  const parts = [];
  let buf = "";
  let depth = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "(") {
      depth += 1;
      buf += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      buf += ch;
    } else if (depth === 0 && delimiters.has(ch)) {
      parts.push(buf);
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}
function cleanChecklistToken(token) {
  return token.replace(/^[\s•*\-–—]+/, "").replace(/^(?:and|or)\s+/i, "").replace(/[.;:\s]+$/, "").trim();
}
var GENERIC_LIST_PREFIX_RE = /^(?:required\s+documents|documents\s+required|documents\s+needed|supporting\s+documents|application\s+documents|documents|what\s+you\s+need|you(?:'ll|\s+will)\s+need|requirements|required|attachments|submit|checklist)\s*:\s*/i;
function splitCommaSeparatedChecklistItems(rawItems) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const pushUnique = (val) => {
    const clean = cleanChecklistToken(val);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  for (const raw of rawItems || []) {
    const str = String(raw || "").trim();
    if (!str) continue;
    const coarseSegments = splitOutsideParens(str, /* @__PURE__ */ new Set(["\n", ";", "\u2022"]));
    for (const seg of coarseSegments) {
      const trimmedSeg = seg.trim().replace(GENERIC_LIST_PREFIX_RE, "");
      if (!trimmedSeg) continue;
      const colonIdx = trimmedSeg.indexOf(":");
      if (colonIdx > 0 && colonIdx < 45 && !trimmedSeg.slice(0, colonIdx).includes(",")) {
        pushUnique(trimmedSeg);
        continue;
      }
      const commaParts = splitOutsideParens(trimmedSeg, /* @__PURE__ */ new Set([","]));
      if (commaParts.length > 1) {
        for (const part of commaParts) {
          pushUnique(part);
        }
      } else {
        pushUnique(trimmedSeg);
      }
    }
  }
  return out;
}
function splitEligibilityAndDocuments(rawEligibility, rawRequirements) {
  const eligibility = [];
  const requirements = [];
  const seenElig = /* @__PURE__ */ new Set();
  const seenReq = /* @__PURE__ */ new Set();
  const pushElig = (val) => {
    const clean = val.trim();
    const key = clean.toLowerCase();
    if (!clean || seenElig.has(key)) return;
    seenElig.add(key);
    eligibility.push(clean);
  };
  const pushReq = (val) => {
    const clean = val.trim();
    const key = clean.toLowerCase();
    if (!clean || seenReq.has(key)) return;
    seenReq.add(key);
    requirements.push(clean);
  };
  const hasExplicitEligibility = Array.isArray(rawEligibility);
  for (const item of rawEligibility || []) {
    pushElig(String(item));
  }
  const expandedRequirements = splitCommaSeparatedChecklistItems(
    (rawRequirements || []).map((r) => String(r))
  );
  for (const clean of expandedRequirements) {
    if (!clean) continue;
    if (isSubmissionItem(clean)) {
      pushReq(clean);
    } else if (!hasExplicitEligibility || ELIGIBILITY_RULE_RE.test(clean)) {
      pushElig(clean);
    } else {
      pushReq(clean);
    }
  }
  return { eligibility, requirements };
}
function normalizeEligibilityAndSkills(params) {
  const isJobOrInternship = params.category === "job" || params.category === "internship";
  const separated = splitEligibilityAndDocuments(params.eligibility, params.requirements);
  const skillList = [];
  const seenSkills = /* @__PURE__ */ new Set();
  const pushSkill = (name) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenSkills.has(key)) return;
    seenSkills.add(key);
    skillList.push(clean);
  };
  for (const s of params.skills || []) {
    for (const part of extractSkillNames(String(s))) {
      pushSkill(part);
    }
  }
  const filteredEligibility = [];
  for (const rule of separated.eligibility) {
    if (isWorkingHoursOrSoftRule(rule)) {
      continue;
    }
    if (isSkillOrToolItem(rule)) {
      if (isJobOrInternship) {
        for (const skill of extractSkillNames(rule)) {
          pushSkill(skill);
        }
      }
      continue;
    }
    filteredEligibility.push(rule);
  }
  const mergedEligibility = mergeLocationEligibilityRules(filteredEligibility).slice(
    0,
    MAX_ELIGIBILITY_RULES
  );
  return {
    eligibility: mergedEligibility,
    requirements: separated.requirements,
    skills: isJobOrInternship ? skillList.slice(0, 20) : []
  };
}

// server/adminMetrics.ts
function toIsoOrNull(val) {
  if (!val || typeof val !== "string") return null;
  const ms = Date.parse(val);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}
function parseProviderAndModel(rawModel) {
  const str = typeof rawModel === "string" ? rawModel.trim() : "";
  if (!str) return { provider: "unknown", model: "unknown" };
  const base = str.split("|")[0].trim();
  const colonIdx = base.indexOf(":");
  if (colonIdx > 0) {
    const provider = base.slice(0, colonIdx).trim().toLowerCase();
    const model = base.slice(colonIdx + 1).trim();
    return {
      provider: provider || "unknown",
      model: model || "unknown"
    };
  }
  if (base.toLowerCase().includes("gemini")) {
    return { provider: "gemini", model: base };
  }
  if (base.toLowerCase().includes("groq") || base.toLowerCase().includes("oss") || base.toLowerCase().includes("llama")) {
    return { provider: "groq", model: base };
  }
  return { provider: "unknown", model: base };
}
function normalizeExtractionFailureReason(errorText) {
  const raw = (errorText || "").trim();
  if (!raw) return "Unknown error";
  const lower = raw.toLowerCase();
  if (lower.includes("couldn't read enough text") || lower.includes("link fetch failed") || lower.includes("direct=") || lower.includes("invalid url")) {
    return "Link could not be fetched";
  }
  if (lower.includes("schema validation failed") || lower.includes("expected format") || lower.includes("valid json")) {
    return "Invalid AI JSON output";
  }
  if (lower.includes("429") || lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Rate limit (429)";
  }
  if (lower.includes("503") || lower.includes("busy") || lower.includes("overloaded")) {
    return "Model busy / unavailable (503)";
  }
  if (lower.includes("413") || lower.includes("too large") || lower.includes("10 mb")) {
    return "Screenshots over 10 MB (413)";
  }
  if (lower.includes("api_key") || lower.includes("not configured on the server")) {
    return "API key missing on server";
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("abort") || lower.includes("network")) {
    return "Timeout or network error";
  }
  if (lower.includes("does not exist") || lower.includes("model_not_found")) {
    return "Model unavailable";
  }
  return raw.length > 72 ? `${raw.slice(0, 69)}...` : raw;
}
function buildAiHealthData(logs) {
  let succeededReads = 0;
  let failedReadsCount = 0;
  let durationSum = 0;
  let durationCount = 0;
  const reasonCounts = /* @__PURE__ */ new Map();
  const pmMap = /* @__PURE__ */ new Map();
  const failedList = [];
  for (const log of logs) {
    const errStr = typeof log.error === "string" && log.error.trim() ? log.error.trim() : null;
    const isFail = Boolean(errStr);
    if (isFail) {
      failedReadsCount += 1;
    } else {
      succeededReads += 1;
    }
    const durationMs = typeof log.durationMs === "number" && Number.isFinite(log.durationMs) && log.durationMs >= 0 ? Math.round(log.durationMs) : null;
    if (durationMs !== null) {
      durationSum += durationMs;
      durationCount += 1;
    }
    const { provider, model } = parseProviderAndModel(log.model);
    const pmKey = `${provider}::${model}`;
    const entry = pmMap.get(pmKey) || {
      provider,
      model,
      total: 0,
      succeeded: 0,
      failed: 0,
      durationSum: 0,
      durationCount: 0
    };
    entry.total += 1;
    if (isFail) entry.failed += 1;
    else entry.succeeded += 1;
    if (durationMs !== null) {
      entry.durationSum += durationMs;
      entry.durationCount += 1;
    }
    pmMap.set(pmKey, entry);
    if (isFail && errStr) {
      const reason = normalizeExtractionFailureReason(errStr);
      reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);
      const inputType = log.inputType === "link" || log.inputType === "screenshot" ? log.inputType : "text";
      const createdAt = toIsoOrNull(log.createdAt) || (/* @__PURE__ */ new Date(0)).toISOString();
      failedList.push({
        id: log.id,
        userId: typeof log.userId === "string" ? log.userId : "",
        inputType,
        provider,
        model,
        error: errStr,
        createdAt,
        rawInput: typeof log.rawInput === "string" && log.rawInput ? log.rawInput : null,
        durationMs
      });
    }
  }
  const totalReads = succeededReads + failedReadsCount;
  const successRate = totalReads > 0 ? Math.round(succeededReads / totalReads * 1e3) / 10 : null;
  const averageReadTimeMs = durationCount > 0 ? Math.round(durationSum / durationCount) : null;
  const failuresByReason = Array.from(reasonCounts.entries()).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  const providerModelBreakdown = Array.from(pmMap.values()).map((e) => ({
    provider: e.provider,
    model: e.model,
    total: e.total,
    succeeded: e.succeeded,
    failed: e.failed,
    successRate: e.total > 0 ? Math.round(e.succeeded / e.total * 1e3) / 10 : null,
    averageReadTimeMs: e.durationCount > 0 ? Math.round(e.durationSum / e.durationCount) : null
  })).sort((a, b) => b.total - a.total);
  const failedReads = failedList.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 50);
  return {
    totalReads,
    succeededReads,
    failedReadsCount,
    successRate,
    averageReadTimeMs,
    failuresByReason,
    providerModelBreakdown,
    failedReads
  };
}
function normalizeFeedbackItems(docs) {
  return docs.map((d) => {
    const rawType = d.type;
    const type = rawType === "bug" || rawType === "complaint" || rawType === "idea" || rawType === "question" ? rawType : "bug";
    const rawStatus = d.status;
    const status = rawStatus === "new" || rawStatus === "in_progress" || rawStatus === "resolved" ? rawStatus : "new";
    const createdAt = toIsoOrNull(d.createdAt) || (/* @__PURE__ */ new Date(0)).toISOString();
    const updatedAt = toIsoOrNull(d.updatedAt) || createdAt;
    const screenshot = typeof d.screenshotDataUrl === "string" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(d.screenshotDataUrl) ? d.screenshotDataUrl : null;
    return {
      id: d.id,
      userId: typeof d.userId === "string" ? d.userId : "",
      email: typeof d.email === "string" ? d.email : "",
      type,
      message: typeof d.message === "string" ? d.message : "",
      screenshotDataUrl: screenshot,
      canContact: d.canContact === true,
      page: typeof d.page === "string" ? d.page : "/",
      device: typeof d.device === "string" ? d.device : "Unknown device",
      appVersion: typeof d.appVersion === "string" ? d.appVersion : "1.0.0",
      status,
      adminNote: typeof d.adminNote === "string" && d.adminNote.trim() ? d.adminNote : null,
      createdAt,
      updatedAt
    };
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
function computeAdminDashboardData(params) {
  const tz = resolveValidTimezone(params.timezone, "Africa/Lagos");
  const nowMs = params.nowMs ?? Date.now();
  const nowDt = DateTime2.fromMillis(nowMs, { zone: "utc" }).setZone(tz);
  const startOfTodayMs = nowDt.startOf("day").toMillis();
  const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1e3;
  const oppCountByUser = /* @__PURE__ */ new Map();
  let iveAppliedTaps = 0;
  for (const opp of params.opportunities) {
    const uid = typeof opp.userId === "string" ? opp.userId : "";
    if (uid) {
      oppCountByUser.set(uid, (oppCountByUser.get(uid) || 0) + 1);
    }
    if (opp.status === "applied" || Boolean(toIsoOrNull(opp.appliedAt))) {
      iveAppliedTaps += 1;
    }
  }
  let newUsersToday = 0;
  let newUsersThisWeek = 0;
  let usersWithTwoPlusOpps = 0;
  const users = params.users.map((u) => {
    const uid = typeof u.userId === "string" && u.userId ? u.userId : u.id;
    const createdAt = toIsoOrNull(u.createdAt);
    const createdMs = createdAt ? Date.parse(createdAt) : NaN;
    if (!Number.isNaN(createdMs)) {
      if (createdMs >= startOfTodayMs) newUsersToday += 1;
      if (createdMs >= sevenDaysAgoMs) newUsersThisWeek += 1;
    }
    const opportunitiesCount = oppCountByUser.get(uid) || 0;
    if (opportunitiesCount >= 2) {
      usersWithTwoPlusOpps += 1;
    }
    return {
      userId: uid,
      fullName: typeof u.fullName === "string" && u.fullName.trim() ? u.fullName.trim() : "Student",
      email: typeof u.email === "string" ? u.email : "",
      createdAt,
      lastActiveAt: toIsoOrNull(u.lastActiveAt),
      opportunitiesCount,
      onboarded: u.onboarded === true,
      remindersEnabled: u.remindersEnabled !== false
    };
  });
  users.sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
    return tb - ta;
  });
  let readsToday = 0;
  for (const log of params.extractionLogs) {
    const createdAt = toIsoOrNull(log.createdAt);
    const ms = createdAt ? Date.parse(createdAt) : NaN;
    if (!Number.isNaN(ms) && ms >= startOfTodayMs) {
      readsToday += 1;
    }
  }
  const aiHealth = buildAiHealthData(params.extractionLogs);
  const feedback = normalizeFeedbackItems(params.feedback);
  return {
    generatedAt: new Date(nowMs).toISOString(),
    timezone: tz,
    overview: {
      totalUsers: params.users.length,
      newUsersToday,
      newUsersThisWeek,
      usersWithTwoPlusOpps,
      totalOpportunities: params.opportunities.length,
      iveAppliedTaps,
      readsToday,
      readSuccessRate: aiHealth.successRate,
      remindersSentThisWeek: params.reminders.counts.sent,
      remindersFailedThisWeek: params.reminders.counts.failed
    },
    users,
    aiHealth,
    reminders: params.reminders,
    feedback
  };
}
function filterAndSortReminders(items) {
  let scheduled = 0;
  let sent = 0;
  let failed = 0;
  let cancelled = 0;
  for (const item of items) {
    if (item.status === "scheduled") scheduled += 1;
    else if (item.status === "sent") sent += 1;
    else if (item.status === "failed") failed += 1;
    else if (item.status === "cancelled") cancelled += 1;
  }
  return { scheduled, sent, failed, cancelled };
}

// server/firestoreRest.ts
function decodeFirestoreValue(val) {
  if (!val || typeof val !== "object") return null;
  if ("nullValue" in val) return null;
  if (typeof val.stringValue === "string") return val.stringValue;
  if (typeof val.booleanValue === "boolean") return val.booleanValue;
  if (typeof val.integerValue === "string") {
    const n = Number(val.integerValue);
    return Number.isFinite(n) ? n : val.integerValue;
  }
  if (typeof val.doubleValue === "number") return val.doubleValue;
  if (typeof val.timestampValue === "string") return val.timestampValue;
  if (val.arrayValue) {
    return (val.arrayValue.values || []).map((item) => decodeFirestoreValue(item));
  }
  if (val.mapValue) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}
function decodeFirestoreDocument(doc) {
  const parts = doc.name.split("/");
  const id = parts[parts.length - 1] || "";
  const result = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    result[k] = decodeFirestoreValue(v);
  }
  if (!result.createdAt && doc.createTime) {
    result.createdAt = doc.createTime;
  }
  if (!result.updatedAt && doc.updateTime) {
    result.updatedAt = doc.updateTime;
  }
  return result;
}
async function listFirestoreCollection(collectionName, idToken, maxDocs = 3e3) {
  const cfg = getFirebaseConfig();
  if (!cfg?.projectId || !cfg.firestoreDatabaseId) {
    throw new Error("Firebase project configuration is missing.");
  }
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}`;
  const docs = [];
  let pageToken;
  while (docs.length < maxDocs) {
    const url = new URL(base);
    url.searchParams.set("pageSize", "300");
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`
      }
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      const err = new Error(
        `Firestore REST list failed (${collectionName}, HTTP ${res.status}): ${errText.slice(0, 200)}`
      );
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    for (const d of data.documents || []) {
      docs.push(decodeFirestoreDocument(d));
    }
    if (!data.nextPageToken || (data.documents || []).length === 0) {
      break;
    }
    pageToken = data.nextPageToken;
  }
  return docs;
}
async function updateFeedbackDocViaRest(params) {
  const cfg = getFirebaseConfig();
  if (!cfg?.projectId || !cfg.firestoreDatabaseId) {
    return { ok: false, status: 500, message: "Firebase configuration is missing." };
  }
  const docName = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/feedback/${params.feedbackId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:commit`;
  const fields = {
    status: { stringValue: params.status },
    adminNote: params.adminNote && params.adminNote.trim() ? { stringValue: params.adminNote.trim().slice(0, 2e3) } : { nullValue: null }
  };
  const res = await fetch(commitUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.idToken}`
    },
    body: JSON.stringify({
      writes: [
        {
          currentDocument: { exists: true },
          updateMask: { fieldPaths: ["status", "adminNote"] },
          update: {
            name: docName,
            fields
          },
          updateTransforms: [
            {
              fieldPath: "updatedAt",
              setToServerValue: "REQUEST_TIME"
            }
          ]
        }
      ]
    })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      status: res.status === 404 ? 404 : res.status === 403 ? 403 : 502,
      message: `Could not update feedback (${res.status}): ${errText.slice(0, 160)}`
    };
  }
  return { ok: true };
}

// server/remindersDb.ts
import { Pool } from "pg";
var pool = null;
var cachedPoolUrl = null;
var schemaReadyPromise = null;
function getRemindersDbUrl() {
  const raw = (process.env.REMINDERS_DATABASE_URL || process.env.DATABASE_URL || "").trim();
  return raw || null;
}
function isRemindersDbConfigured() {
  return getRemindersDbUrl() !== null;
}
function validateRemindersDbUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: "REMINDERS_DATABASE_URL is empty." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      reason: "REMINDERS_DATABASE_URL is not a valid postgresql:// connection string."
    };
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return {
      valid: false,
      reason: `REMINDERS_DATABASE_URL must start with postgresql:// or postgres:// (found ${parsed.protocol}).`
    };
  }
  if (!parsed.hostname) {
    return {
      valid: false,
      reason: "REMINDERS_DATABASE_URL is missing a database host."
    };
  }
  return { valid: true };
}
function describeRemindersDbError(err) {
  const parts = [];
  if (err && typeof err === "object") {
    const anyErr = err;
    if (anyErr.code) parts.push(String(anyErr.code));
    if (anyErr.message) parts.push(String(anyErr.message));
    if (Array.isArray(anyErr.errors)) {
      for (const inner of anyErr.errors) {
        if (inner && typeof inner === "object") {
          const iErr = inner;
          if (iErr.code) parts.push(String(iErr.code));
          if (iErr.message) parts.push(String(iErr.message));
        }
      }
    }
  } else if (err) {
    parts.push(String(err));
  }
  const combined = parts.join(" ");
  const lower = combined.toLowerCase();
  if (combined.includes("ETIMEDOUT") || combined.includes("ECONNREFUSED") || combined.includes("ENOTFOUND") || lower.includes("connection timeout") || lower.includes("timed out")) {
    return "Could not reach your reminders Postgres database (connection timed out). In Supabase, use the Session Pooler URI (aws-0-...pooler.supabase.com) instead of the direct db. host or https:// project URL, or use Neon\u2019s connection string.";
  }
  if (combined.includes("password authentication failed") || combined.includes("28P01")) {
    return "Reminders database rejected the username or password. Double-check REMINDERS_DATABASE_URL in Secrets.";
  }
  return parts.find((p) => p.trim().length > 0) || "Could not connect to the reminders database.";
}
function getRemindersPoolResult() {
  const url = getRemindersDbUrl();
  if (!url) return { pool: null };
  const validation = validateRemindersDbUrl(url);
  if (!validation.valid) {
    return { pool: null, error: validation.reason };
  }
  if (!pool || cachedPoolUrl !== url) {
    if (pool && cachedPoolUrl !== url) {
      void pool.end().catch(() => {
      });
      schemaReadyPromise = null;
    }
    cachedPoolUrl = url;
    const isLocal = url.includes("localhost") || url.includes("127.0.0.1") || url.includes("sslmode=disable");
    const nextPool = new Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 6e3,
      idleTimeoutMillis: 3e4,
      ssl: isLocal ? false : { rejectUnauthorized: false }
    });
    nextPool.on("error", (err) => {
      console.error("[reminders-db] Idle client error:", err.message);
    });
    pool = nextPool;
  }
  return { pool };
}
async function ensureRemindersSchema(dbPool) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS reminder_users (
          user_id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          first_name TEXT NOT NULL DEFAULT 'Friend',
          timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
          reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          unsubscribe_token TEXT NOT NULL UNIQUE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS reminder_opportunities (
          opportunity_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES reminder_users(user_id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          benefits TEXT NOT NULL DEFAULT '',
          requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
          completed_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
          application_url TEXT NOT NULL DEFAULT '',
          deadline_at TIMESTAMPTZ,
          status TEXT NOT NULL DEFAULT 'saved',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS scheduled_reminders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES reminder_users(user_id) ON DELETE CASCADE,
          opportunity_id TEXT NOT NULL REFERENCES reminder_opportunities(opportunity_id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          send_at TIMESTAMPTZ NOT NULL,
          local_send_date TEXT NOT NULL,
          sent_at TIMESTAMPTZ,
          cancelled_at TIMESTAMPTZ,
          failed_at TIMESTAMPTZ,
          last_error TEXT,
          action_token TEXT NOT NULL UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE scheduled_reminders ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ;
        ALTER TABLE scheduled_reminders ADD COLUMN IF NOT EXISTS last_error TEXT;

        CREATE TABLE IF NOT EXISTS reminder_attempts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          recipient_email TEXT NOT NULL DEFAULT '',
          opportunity_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          reminder_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          opportunity_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
          status TEXT NOT NULL,
          error TEXT,
          attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS reminder_daily_sends (
          user_id TEXT NOT NULL REFERENCES reminder_users(user_id) ON DELETE CASCADE,
          local_date TEXT NOT NULL,
          sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, local_date)
        );

        CREATE INDEX IF NOT EXISTS idx_scheduled_reminders_due
          ON scheduled_reminders (send_at)
          WHERE sent_at IS NULL AND cancelled_at IS NULL;

        CREATE INDEX IF NOT EXISTS idx_scheduled_reminders_opp
          ON scheduled_reminders (opportunity_id);

        CREATE INDEX IF NOT EXISTS idx_reminder_attempts_attempted_at
          ON reminder_attempts (attempted_at DESC);
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

// server/adminService.ts
async function requireAdminUser(authHeader, deps) {
  const token = extractBearerToken(authHeader);
  if (!token) {
    const message = "No ID token provided in Authorization header.";
    console.warn("[admin/auth] Refused (no_token):", message);
    return { ok: false, status: 401, reason: "no_token", message };
  }
  const verifyFn = deps?.verifyToken ?? verifyFirebaseUserDetailed;
  const verified = await verifyFn(token);
  if (!verified.ok) {
    console.warn(`[admin/auth] Refused (${verified.reason}):`, verified.message);
    return {
      ok: false,
      status: verified.status,
      reason: verified.reason,
      message: verified.message
    };
  }
  const checkDocFn = deps?.checkAdminDoc ?? checkUserAdminInFirestore;
  const docCheck = await checkDocFn(token, verified.user.uid);
  if (!docCheck.ok) {
    console.warn(
      `[admin/auth] Refused uid=${verified.user.uid} (${docCheck.reason}):`,
      docCheck.message
    );
    return {
      ok: false,
      status: docCheck.status,
      reason: docCheck.reason,
      message: docCheck.message
    };
  }
  return { ok: true, user: verified.user, idToken: token };
}
async function handleCheckAdminAccess(authHeader, deps) {
  const authResult = await requireAdminUser(authHeader, deps);
  if (!authResult.ok) {
    return {
      status: authResult.status,
      payload: {
        ok: false,
        isAdmin: false,
        reason: authResult.reason,
        message: authResult.message
      }
    };
  }
  return {
    status: 200,
    payload: {
      ok: true,
      isAdmin: true,
      uid: authResult.user.uid,
      email: authResult.user.email
    }
  };
}
function validateFeedbackPatchBody(feedbackId, body) {
  const trimmedId = (feedbackId || "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmedId)) {
    return { ok: false, status: 400, message: "Invalid feedback ID." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, status: 400, message: "Invalid request body." };
  }
  const raw = body;
  if (raw.status !== "new" && raw.status !== "in_progress" && raw.status !== "resolved") {
    return {
      ok: false,
      status: 400,
      message: "Status must be new, in_progress, or resolved."
    };
  }
  let adminNote = null;
  if (raw.adminNote !== void 0 && raw.adminNote !== null) {
    if (typeof raw.adminNote !== "string") {
      return { ok: false, status: 400, message: "adminNote must be text." };
    }
    const trimmed = raw.adminNote.trim();
    if (trimmed.length > 2e3) {
      return { ok: false, status: 400, message: "Admin note must be 2000 characters or fewer." };
    }
    adminNote = trimmed || null;
  }
  return {
    ok: true,
    feedbackId: trimmedId,
    status: raw.status,
    adminNote
  };
}
async function fetchLast7DaysReminders() {
  if (!isRemindersDbConfigured()) {
    return {
      dbConfigured: false,
      dbReachable: false,
      counts: { scheduled: 0, sent: 0, failed: 0, cancelled: 0 },
      items: []
    };
  }
  const { pool: pool2 } = getRemindersPoolResult();
  if (!pool2) {
    return {
      dbConfigured: true,
      dbReachable: false,
      counts: { scheduled: 0, sent: 0, failed: 0, cancelled: 0 },
      items: []
    };
  }
  try {
    await ensureRemindersSchema(pool2);
    const [attemptsRes, scheduledRes] = await Promise.all([
      pool2.query(
        `SELECT id, user_id, recipient_email, opportunity_ids, reminder_ids, opportunity_titles, status, error, attempted_at
         FROM reminder_attempts
         WHERE attempted_at >= NOW() - INTERVAL '7 days'
         ORDER BY attempted_at DESC
         LIMIT 250`
      ),
      pool2.query(
        `SELECT
           sr.id,
           sr.user_id,
           u.email AS user_email,
           sr.opportunity_id,
           o.title AS opportunity_title,
           sr.kind,
           sr.send_at,
           sr.sent_at,
           sr.cancelled_at,
           sr.failed_at,
           sr.last_error,
           sr.created_at
         FROM scheduled_reminders sr
         LEFT JOIN reminder_users u ON u.user_id = sr.user_id
         LEFT JOIN reminder_opportunities o ON o.opportunity_id = sr.opportunity_id
         WHERE sr.sent_at >= NOW() - INTERVAL '7 days'
            OR sr.failed_at >= NOW() - INTERVAL '7 days'
            OR sr.cancelled_at >= NOW() - INTERVAL '7 days'
            OR (
              sr.sent_at IS NULL
              AND sr.cancelled_at IS NULL
              AND sr.failed_at IS NULL
              AND (
                sr.created_at >= NOW() - INTERVAL '7 days'
                OR (sr.send_at >= NOW() - INTERVAL '7 days' AND sr.send_at <= NOW() + INTERVAL '7 days')
              )
            )
         ORDER BY COALESCE(sr.failed_at, sr.sent_at, sr.cancelled_at, sr.send_at) DESC
         LIMIT 250`
      )
    ]);
    const items = [];
    const coveredAttemptReminderIds = /* @__PURE__ */ new Set();
    for (const att of attemptsRes.rows) {
      const remIds = Array.isArray(att.reminder_ids) ? att.reminder_ids.map((x) => String(x)) : [];
      for (const rid of remIds) {
        coveredAttemptReminderIds.add(`${att.status}:${rid}`);
      }
      const oppIds = Array.isArray(att.opportunity_ids) ? att.opportunity_ids.map((x) => String(x)) : [];
      const oppTitles = Array.isArray(att.opportunity_titles) ? att.opportunity_titles.map((x) => String(x)) : [];
      const status = att.status === "failed" ? "failed" : "sent";
      const ts = att.attempted_at.toISOString();
      items.push({
        id: att.id,
        userId: att.user_id,
        userEmail: att.recipient_email || "",
        opportunityId: oppIds[0] || "",
        opportunityTitle: oppTitles.length > 0 ? oppTitles.join(", ") : "Opportunity reminder",
        kind: remIds.length > 1 ? `${remIds.length} opportunities` : "email",
        status,
        scheduledAt: ts,
        timestamp: ts,
        error: att.error || null
      });
    }
    for (const row of scheduledRes.rows) {
      const sendAtIso = row.send_at.toISOString();
      if (row.sent_at) {
        if (coveredAttemptReminderIds.has(`sent:${row.id}`)) continue;
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || "",
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: "sent",
          scheduledAt: sendAtIso,
          timestamp: row.sent_at.toISOString(),
          error: null
        });
      } else if (row.failed_at) {
        if (coveredAttemptReminderIds.has(`failed:${row.id}`)) continue;
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || "",
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: "failed",
          scheduledAt: sendAtIso,
          timestamp: row.failed_at.toISOString(),
          error: row.last_error || "Delivery failed"
        });
      } else if (row.cancelled_at) {
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || "",
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: "cancelled",
          scheduledAt: sendAtIso,
          timestamp: row.cancelled_at.toISOString(),
          error: null
        });
      } else {
        items.push({
          id: row.id,
          userId: row.user_id,
          userEmail: row.user_email || "",
          opportunityId: row.opportunity_id,
          opportunityTitle: row.opportunity_title || row.opportunity_id,
          kind: row.kind,
          status: "scheduled",
          scheduledAt: sendAtIso,
          timestamp: sendAtIso,
          error: null
        });
      }
    }
    items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    return {
      dbConfigured: true,
      dbReachable: true,
      counts: filterAndSortReminders(items),
      items: items.slice(0, 250)
    };
  } catch (err) {
    console.warn("[admin/reminders] Query failed:", describeRemindersDbError(err));
    return {
      dbConfigured: true,
      dbReachable: false,
      counts: { scheduled: 0, sent: 0, failed: 0, cancelled: 0 },
      items: []
    };
  }
}
async function listCollectionLabeled(collectionName, idToken) {
  try {
    return await listFirestoreCollection(collectionName, idToken);
  } catch (err) {
    const status = typeof err?.status === "number" ? err.status : 500;
    const baseMsg = err instanceof Error ? err.message : String(err);
    const tagged = new Error(
      status === 403 ? `Admin check passed (is_admin: true), but Firestore denied listing "${collectionName}" (HTTP 403). Check that firestore.rules is deployed. (${baseMsg})` : baseMsg
    );
    tagged.status = status;
    tagged.collectionName = collectionName;
    throw tagged;
  }
}
async function handleGetAdminDashboard(authHeader, timezone, deps) {
  const authResult = await requireAdminUser(authHeader, deps);
  if (!authResult.ok) {
    return {
      status: authResult.status,
      payload: {
        ok: false,
        reason: authResult.reason,
        message: authResult.message
      }
    };
  }
  try {
    const [collections, reminders] = await Promise.all([
      deps?.fetchCollections ? deps.fetchCollections(authResult.idToken) : Promise.all([
        listCollectionLabeled("users", authResult.idToken),
        listCollectionLabeled("opportunities", authResult.idToken),
        listCollectionLabeled("extractionLogs", authResult.idToken),
        listCollectionLabeled("feedback", authResult.idToken)
      ]).then(([users, opportunities, extractionLogs, feedback]) => ({
        users,
        opportunities,
        extractionLogs,
        feedback
      })),
      fetchLast7DaysReminders()
    ]);
    const data = computeAdminDashboardData({
      users: collections.users,
      opportunities: collections.opportunities,
      extractionLogs: collections.extractionLogs,
      feedback: collections.feedback,
      reminders,
      timezone
    });
    return {
      status: 200,
      payload: { ok: true, data }
    };
  } catch (err) {
    const status = typeof err?.status === "number" ? err.status : 500;
    const message = err instanceof Error ? err.message : "Could not load admin dashboard metrics.";
    const reason = status === 403 ? "firestore_collection_forbidden" : "server_error";
    console.warn(`[admin/dashboard] Collection fetch failed (${status}, ${reason}):`, message);
    return {
      status: status === 403 ? 403 : 500,
      payload: { ok: false, reason, message }
    };
  }
}
async function handlePatchAdminFeedback(authHeader, feedbackId, body, deps) {
  const authResult = await requireAdminUser(authHeader, deps);
  if (!authResult.ok) {
    return {
      status: authResult.status,
      payload: {
        ok: false,
        reason: authResult.reason,
        message: authResult.message
      }
    };
  }
  const parsed = validateFeedbackPatchBody(feedbackId, body);
  if (!parsed.ok) {
    return {
      status: parsed.status,
      payload: { ok: false, message: parsed.message }
    };
  }
  const updated = await updateFeedbackDocViaRest({
    idToken: authResult.idToken,
    feedbackId: parsed.feedbackId,
    status: parsed.status,
    adminNote: parsed.adminNote
  });
  if (!updated.ok) {
    return {
      status: updated.status,
      payload: { ok: false, message: updated.message }
    };
  }
  return {
    status: 200,
    payload: {
      ok: true,
      feedbackId: parsed.feedbackId,
      status: parsed.status,
      adminNote: parsed.adminNote
    }
  };
}

// server/extract.ts
import fs2 from "node:fs";
import path2 from "node:path";
import { GoogleGenAI, Type } from "@google/genai";
import { DateTime as DateTime3 } from "luxon";

// server/extractErrors.ts
function classifyExtractionError(err) {
  const rawMessage = err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown extraction error";
  const statusFromErr = typeof err === "object" && err !== null && "status" in err && typeof err.status === "number" ? err.status : null;
  const lower = rawMessage.toLowerCase();
  if (statusFromErr === 413 || lower.includes("too large") || lower.includes("payload size") || lower.includes("request size") || lower.includes("exceeds the limit") || lower.includes("entity.too.large")) {
    return {
      status: 413,
      userMessage: "Your screenshots are too large to process (over 10 MB). Try fewer or smaller images.",
      logError: rawMessage.slice(0, 1900)
    };
  }
  if (statusFromErr === 503 || lower.includes("503") || lower.includes("service unavailable") || lower.includes("unavailable") || lower.includes("overloaded") || lower.includes("high demand")) {
    return {
      status: 503,
      userMessage: "Our reading service is busy, try again in a minute",
      logError: rawMessage.slice(0, 1900)
    };
  }
  if (statusFromErr === 429 || lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("rate limit") || lower.includes("quota") || lower.includes("too many requests")) {
    return {
      status: 429,
      userMessage: "Our reading service is busy, try again in a minute",
      logError: rawMessage.slice(0, 1900)
    };
  }
  if (err instanceof SyntaxError || lower.includes("unexpected token") || lower.includes("json")) {
    return {
      status: 502,
      userMessage: "Could not read the extracted details cleanly. Please try again or paste the text.",
      logError: rawMessage.slice(0, 1900)
    };
  }
  if (statusFromErr === 400 || lower.includes("unable to process input image") || lower.includes("invalid image") || lower.includes("could not decode") || lower.includes("unsupported mime") || lower.includes("invalid_argument") || lower.includes("corrupt")) {
    return {
      status: 400,
      userMessage: "Could not read the image. Try a clearer PNG or JPG screenshot, or paste the text instead.",
      logError: rawMessage.slice(0, 1900)
    };
  }
  if (statusFromErr === 401 || statusFromErr === 403 || lower.includes("api key") || lower.includes("permission_denied")) {
    return {
      status: 500,
      userMessage: "Could not connect to the reading service right now (configuration error).",
      logError: rawMessage.slice(0, 1900)
    };
  }
  const shortReason = rawMessage.replace(/\s+/g, " ").trim().slice(0, 140);
  return {
    status: statusFromErr && statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 500,
    userMessage: shortReason ? `Could not read that opportunity: ${shortReason}` : "Could not read that opportunity right now. Please try again.",
    logError: rawMessage.slice(0, 1900)
  };
}

// server/extractValidation.ts
var GROQ_TEXT_MODEL_DEFAULT = "openai/gpt-oss-120b";
var GROQ_TEXT_MODEL_FALLBACK = "openai/gpt-oss-20b";
var GEMINI_MODEL = "gemini-4-hydrogen";
var VALID_CATEGORIES = [
  "scholarship",
  "internship",
  "job",
  "grant",
  "fellowship",
  "other"
];
var VALID_CONFIDENCES = ["high", "low", "none"];
function resolveAiProvider(raw) {
  const normalized = (raw || "").trim().toLowerCase();
  if (normalized === "gemini") return "gemini";
  return "groq";
}
function resolvePreferredProviderForInput(inputType, rawEnvProvider) {
  if (inputType === "screenshot") return "gemini";
  return resolveAiProvider(rawEnvProvider);
}
function resolveGroqTextModel(raw) {
  const trimmed = (raw || "").trim();
  return trimmed || GROQ_TEXT_MODEL_DEFAULT;
}
function getGroqTextModelFallback(primaryModel) {
  return primaryModel === GROQ_TEXT_MODEL_FALLBACK ? void 0 : GROQ_TEXT_MODEL_FALLBACK;
}
function isModelAccessError(err) {
  const status = typeof err === "object" && err !== null && "status" in err && typeof err.status === "number" ? err.status : null;
  const msg = (err instanceof Error ? err.message : typeof err === "string" ? err : "").toLowerCase();
  if (status === 404) return true;
  if (msg.includes("model_not_found") || msg.includes("does not exist") || msg.includes("do not have access") || msg.includes("not have access") || msg.includes("no access to model") || msg.includes("decommissioned") || msg.includes("model is not supported")) {
    return true;
  }
  if (status === 403 && (msg.includes("model") || msg.includes("access"))) {
    return true;
  }
  return false;
}
function isJsonModeUnsupportedError(err) {
  const msg = (err instanceof Error ? err.message : typeof err === "string" ? err : "").toLowerCase();
  if (msg.includes("response_format") || msg.includes("json_object") || msg.includes("json_validate_failed")) {
    return true;
  }
  if (msg.includes("json mode") && (msg.includes("not supported") || msg.includes("unsupported") || msg.includes("does not support"))) {
    return true;
  }
  return false;
}
function formatExtractionLogModel(provider, model) {
  return `${provider}:${model}`.slice(0, 100);
}
function stripJsonCodeFence(raw) {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}
function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function isNullableString(value) {
  return value === void 0 || value === null || typeof value === "string";
}
function isValidOtherDates(value) {
  return Array.isArray(value) && value.every(
    (item) => typeof item === "object" && item !== null && typeof item.label === "string" && typeof item.date === "string"
  );
}
function parseAndValidateExtractionJson(rawText) {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: "Model returned an empty response." };
  }
  let parsed;
  const unfenced = stripJsonCodeFence(rawText);
  try {
    parsed = JSON.parse(unfenced);
  } catch (err) {
    const firstBrace = unfenced.indexOf("{");
    const lastBrace = unfenced.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1));
      } catch {
        return {
          ok: false,
          error: `Response is not valid JSON: ${err instanceof Error ? err.message : "parse error"}`
        };
      }
    } else {
      return {
        ok: false,
        error: `Response is not valid JSON: ${err instanceof Error ? err.message : "parse error"}`
      };
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "Response must be a JSON object." };
  }
  const obj = parsed;
  if (typeof obj.isOpportunity !== "boolean") {
    return { ok: false, error: 'Field "isOpportunity" must be a boolean.' };
  }
  if (typeof obj.title !== "string") {
    return { ok: false, error: 'Field "title" must be a string.' };
  }
  if (typeof obj.category !== "string" || !VALID_CATEGORIES.includes(obj.category)) {
    return {
      ok: false,
      error: `Field "category" must be one of: ${VALID_CATEGORIES.join(", ")}.`
    };
  }
  if (!isNullableString(obj.organisation)) {
    return { ok: false, error: 'Field "organisation" must be a string or null.' };
  }
  if (typeof obj.deadline !== "object" || obj.deadline === null || Array.isArray(obj.deadline)) {
    return { ok: false, error: 'Field "deadline" must be an object.' };
  }
  const dl = obj.deadline;
  if (typeof dl.confidence !== "string" || !VALID_CONFIDENCES.includes(dl.confidence)) {
    return {
      ok: false,
      error: `Field "deadline.confidence" must be one of: ${VALID_CONFIDENCES.join(", ")}.`
    };
  }
  if (!isNullableString(dl.date)) {
    return { ok: false, error: 'Field "deadline.date" must be a string or null.' };
  }
  if (typeof dl.date === "string" && dl.date.trim() !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(dl.date.trim())) {
    return { ok: false, error: 'Field "deadline.date" must use YYYY-MM-DD format or be null.' };
  }
  if (!isNullableString(dl.time)) {
    return { ok: false, error: 'Field "deadline.time" must be a string or null.' };
  }
  if (typeof dl.time === "string" && dl.time.trim() !== "" && !/^\d{1,2}:\d{2}$/.test(dl.time.trim())) {
    return { ok: false, error: 'Field "deadline.time" must use HH:mm format or be null.' };
  }
  if (!isNullableString(dl.timezone)) {
    return { ok: false, error: 'Field "deadline.timezone" must be a string or null.' };
  }
  if (!isNullableString(dl.sourceText)) {
    return { ok: false, error: 'Field "deadline.sourceText" must be a string or null.' };
  }
  if (!isNullableString(dl.reason)) {
    return { ok: false, error: 'Field "deadline.reason" must be a string or null.' };
  }
  if (!isNullableString(obj.opensOn)) {
    return { ok: false, error: 'Field "opensOn" must be a string or null.' };
  }
  if (!isValidOtherDates(obj.otherDates)) {
    return { ok: false, error: 'Field "otherDates" must be an array of { label, date } strings.' };
  }
  if (!isStringArray(obj.benefits)) {
    return { ok: false, error: 'Field "benefits" must be an array of strings.' };
  }
  if (!isStringArray(obj.eligibility)) {
    return { ok: false, error: 'Field "eligibility" must be an array of strings.' };
  }
  if (obj.skills !== void 0 && !isStringArray(obj.skills)) {
    return { ok: false, error: 'Field "skills" must be an array of strings.' };
  }
  if (!isStringArray(obj.requirements)) {
    return { ok: false, error: 'Field "requirements" must be an array of strings.' };
  }
  if (!isNullableString(obj.applicationUrl)) {
    return { ok: false, error: 'Field "applicationUrl" must be a string or null.' };
  }
  if (!isStringArray(obj.missing)) {
    return { ok: false, error: 'Field "missing" must be an array of strings.' };
  }
  return {
    ok: true,
    value: {
      isOpportunity: obj.isOpportunity,
      title: obj.title,
      category: obj.category,
      organisation: obj.organisation ?? null,
      deadline: {
        date: typeof dl.date === "string" && dl.date.trim() ? dl.date.trim() : null,
        time: typeof dl.time === "string" && dl.time.trim() ? dl.time.trim() : null,
        timezone: typeof dl.timezone === "string" && dl.timezone.trim() ? dl.timezone.trim() : null,
        sourceText: typeof dl.sourceText === "string" && dl.sourceText.trim() ? dl.sourceText.trim() : null,
        confidence: dl.confidence,
        reason: typeof dl.reason === "string" && dl.reason.trim() ? dl.reason.trim() : null
      },
      opensOn: typeof obj.opensOn === "string" && obj.opensOn.trim() ? obj.opensOn.trim() : null,
      otherDates: obj.otherDates,
      benefits: obj.benefits,
      eligibility: obj.eligibility,
      skills: obj.skills ?? [],
      requirements: obj.requirements,
      applicationUrl: typeof obj.applicationUrl === "string" && obj.applicationUrl.trim() ? obj.applicationUrl.trim() : null,
      missing: obj.missing
    }
  };
}
async function executeExtractionWithFallback(params) {
  const {
    preferredProvider,
    hasGroqKey,
    hasGeminiKey,
    groqModel,
    groqFallbackModel,
    geminiModel,
    callProvider,
    onAttempt
  } = params;
  let attempts = 0;
  const attemptProvider = async (provider, model, fallbackUsed) => {
    let lastRaw = "";
    let correctionHint;
    for (let i = 0; i < 2; i += 1) {
      attempts += 1;
      try {
        lastRaw = (await callProvider(provider, model, correctionHint)).trim();
      } catch (err) {
        const status = typeof err === "object" && err !== null && "status" in err && typeof err.status === "number" ? err.status : void 0;
        onAttempt?.({
          provider,
          model,
          attempt: attempts,
          fallbackUsed,
          ok: false,
          kind: "provider_error",
          status
        });
        return {
          ok: false,
          kind: "provider_error",
          provider,
          model,
          rawResponse: lastRaw,
          error: err
        };
      }
      const validated = parseAndValidateExtractionJson(lastRaw);
      if (validated.ok) {
        onAttempt?.({
          provider,
          model,
          attempt: attempts,
          fallbackUsed,
          ok: true
        });
        return {
          ok: true,
          provider,
          model,
          rawResponse: lastRaw,
          value: validated.value,
          attempts,
          fallbackUsed
        };
      }
      onAttempt?.({
        provider,
        model,
        attempt: attempts,
        fallbackUsed,
        ok: false,
        kind: "schema"
      });
      if (i === 0) {
        correctionHint = `Your previous response did not match the required JSON schema (${validated.error}). Return ONLY a valid JSON object matching the exact schema.`;
      } else {
        return {
          ok: false,
          kind: "schema",
          provider,
          model,
          rawResponse: lastRaw,
          error: new Error(`Invalid extraction JSON schema: ${validated.error}`),
          schemaError: validated.error
        };
      }
    }
    return {
      ok: false,
      kind: "schema",
      provider,
      model,
      rawResponse: lastRaw,
      error: new Error("Invalid extraction JSON schema.")
    };
  };
  if (preferredProvider === "groq") {
    if (!hasGroqKey) {
      if (hasGeminiKey) {
        return attemptProvider("gemini", geminiModel, true);
      }
      return {
        ok: false,
        kind: "missing_key",
        provider: "groq",
        model: groqModel,
        rawResponse: "",
        error: new Error("GROQ_API_KEY is not configured on the server.")
      };
    }
    const groqResult = await attemptProvider("groq", groqModel, false);
    if (groqResult.ok) return groqResult;
    let finalGroqResult = groqResult;
    if (groqResult.kind === "provider_error" && groqFallbackModel && groqFallbackModel !== groqModel && isModelAccessError(groqResult.error)) {
      finalGroqResult = await attemptProvider("groq", groqFallbackModel, true);
      if (finalGroqResult.ok) return finalGroqResult;
    }
    if (hasGeminiKey) {
      return attemptProvider("gemini", geminiModel, true);
    }
    return finalGroqResult;
  }
  if (!hasGeminiKey) {
    return {
      ok: false,
      kind: "missing_key",
      provider: "gemini",
      model: geminiModel,
      rawResponse: "",
      error: new Error("GEMINI_API_KEY is not configured on the server.")
    };
  }
  return attemptProvider("gemini", geminiModel, false);
}

// server/extract.ts
var GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
var GROQ_SCHEMA_GUIDE = `Return ONLY a JSON object matching this exact schema (no markdown fences, no extra text):
{
  "isOpportunity": boolean,
  "title": string,
  "category": "scholarship" | "internship" | "job" | "grant" | "fellowship" | "other",
  "organisation": string | null,
  "deadline": {
    "date": string | null,       // YYYY-MM-DD or null if rolling/none/unknown
    "time": string | null,       // 24h HH:mm ONLY if explicitly given, otherwise null
    "timezone": string | null,   // IANA timezone ONLY if explicitly stated, otherwise null
    "sourceText": string | null, // Exact phrase from input where deadline came from
    "confidence": "high" | "low" | "none",
    "reason": string | null
  },
  "opensOn": string | null,
  "otherDates": [{ "label": string, "date": string }],
  "benefits": string[],
  "eligibility": string[],       // MAX 6 true eligibility rules only
  "skills": string[],            // Wanted skills/tools for job/internship ONLY; [] otherwise
  "requirements": string[],      // One separate item per doc/essay/form/fee/interview
  "applicationUrl": string | null,
  "missing": string[]
}`;
var cachedAi = null;
var cachedAiKey = null;
function getAiClient(apiKey) {
  if (!cachedAi || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
  }
  return cachedAi;
}
function logExtractionEvent(info) {
  console.info("[extract]", info);
}
var cachedFbConfig2 = null;
function getFirebaseConfig2() {
  if (cachedFbConfig2) return cachedFbConfig2;
  try {
    const raw = fs2.readFileSync(path2.resolve(process.cwd(), "firebase-applet-config.json"), "utf8");
    cachedFbConfig2 = JSON.parse(raw);
    return cachedFbConfig2;
  } catch {
    return null;
  }
}
function isPrivateOrBlockedHostname(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower === "127.0.0.1" || lower === "0.0.0.0" || lower === "::1" || lower === "[::1]" || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}
function htmlToPlainText(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<svg[\s\S]*?<\/svg>/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
var CHROME_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
function isBotCheckPage(text) {
  const lower = text.toLowerCase();
  return lower.includes("just a moment") || lower.includes("checking your browser") || lower.includes("captcha") || lower.includes("access denied");
}
async function fetchLinkText(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      ok: false,
      error: "Invalid URL format.",
      method: "none",
      status: null,
      textLength: 0,
      directStatus: null,
      directLength: 0,
      readerStatus: null,
      readerLength: 0
    };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Only http and https links are supported.",
      method: "none",
      status: null,
      textLength: 0,
      directStatus: null,
      directLength: 0,
      readerStatus: null,
      readerLength: 0
    };
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      error: "That URL cannot be fetched.",
      method: "none",
      status: null,
      textLength: 0,
      directStatus: null,
      directLength: 0,
      readerStatus: null,
      readerLength: 0
    };
  }
  const targetUrl = parsed.toString();
  let directStatus = null;
  let directLength = 0;
  let directReason = "";
  const directController = new AbortController();
  const directTimeout = setTimeout(() => directController.abort(), 8e3);
  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      redirect: "follow",
      signal: directController.signal,
      headers: {
        "User-Agent": CHROME_USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-NG,en;q=0.9"
      }
    });
    directStatus = res.status;
    if (res.status !== 200) {
      directReason = `Direct fetch returned status ${res.status}.`;
    } else {
      const contentType = res.headers.get("content-type") || "";
      const rawBody = await res.text();
      const cleaned = contentType.includes("text/plain") ? rawBody.trim() : htmlToPlainText(rawBody);
      directLength = cleaned.length;
      if (cleaned.length < 300) {
        directReason = `Direct page text too short (${cleaned.length} chars).`;
      } else if (isBotCheckPage(cleaned)) {
        directReason = "Direct fetch hit a bot-check page.";
      } else {
        return {
          ok: true,
          text: cleaned.slice(0, 14e3),
          method: "direct",
          status: directStatus,
          textLength: directLength,
          directStatus,
          directLength,
          readerStatus: null,
          readerLength: 0
        };
      }
    }
  } catch (err) {
    directReason = err instanceof Error ? err.message : "Direct fetch failed.";
  } finally {
    clearTimeout(directTimeout);
  }
  let readerStatus = null;
  let readerLength = 0;
  let readerReason = "";
  const readerController = new AbortController();
  const readerTimeout = setTimeout(() => readerController.abort(), 15e3);
  try {
    const readerUrl = `https://r.jina.ai/${targetUrl}`;
    const res = await fetch(readerUrl, {
      method: "GET",
      redirect: "follow",
      signal: readerController.signal,
      headers: {
        "User-Agent": CHROME_USER_AGENT,
        Accept: "text/plain, text/markdown;q=0.9, */*;q=0.8",
        "Accept-Language": "en-NG,en;q=0.9"
      }
    });
    readerStatus = res.status;
    if (res.status !== 200) {
      readerReason = `Reader returned status ${res.status}.`;
    } else {
      const readerText = (await res.text()).trim();
      readerLength = readerText.length;
      if (readerText.length < 300) {
        readerReason = `Reader text too short (${readerText.length} chars).`;
      } else if (isBotCheckPage(readerText)) {
        readerReason = "Reader returned a bot-check page.";
      } else {
        return {
          ok: true,
          text: readerText.slice(0, 14e3),
          method: "reader",
          status: readerStatus,
          textLength: readerLength,
          directStatus,
          directLength,
          readerStatus,
          readerLength
        };
      }
    }
  } catch (err) {
    readerReason = err instanceof Error ? err.message : "Reader fetch failed.";
  } finally {
    clearTimeout(readerTimeout);
  }
  return {
    ok: false,
    error: `direct=${directStatus ?? "err"}(${directLength}) ${directReason} | reader=${readerStatus ?? "err"}(${readerLength}) ${readerReason}`,
    method: "none",
    status: readerStatus ?? directStatus,
    textLength: readerLength || directLength,
    directStatus,
    directLength,
    readerStatus,
    readerLength
  };
}
var extractionResponseSchema = {
  type: Type.OBJECT,
  properties: {
    isOpportunity: {
      type: Type.BOOLEAN,
      description: "True only if the input describes a scholarship, internship, job, grant, fellowship, or student/career opportunity."
    },
    title: {
      type: Type.STRING,
      description: "Clear, clean title of the opportunity without asterisks or emojis."
    },
    category: {
      type: Type.STRING,
      enum: ["scholarship", "internship", "job", "grant", "fellowship", "other"]
    },
    organisation: {
      type: Type.STRING,
      nullable: true,
      description: "Organising body or sponsor name if stated, otherwise null."
    },
    deadline: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          nullable: true,
          description: "Deadline date in YYYY-MM-DD copied/resolved from input, or null if rolling/none/unknown."
        },
        time: {
          type: Type.STRING,
          nullable: true,
          description: "Deadline time in 24h HH:mm ONLY if explicitly given in the input, otherwise null."
        },
        timezone: {
          type: Type.STRING,
          nullable: true,
          description: "IANA timezone ONLY if explicitly stated in the input (e.g. Africa/Lagos, UTC), otherwise null."
        },
        sourceText: {
          type: Type.STRING,
          nullable: true,
          description: "Exact phrase or sentence from the input where the deadline came from."
        },
        confidence: {
          type: Type.STRING,
          enum: ["high", "low", "none"]
        },
        reason: {
          type: Type.STRING,
          nullable: true,
          description: "Short plain-English explanation of how the deadline was read or why confidence is low/none."
        }
      },
      required: ["confidence"]
    },
    opensOn: {
      type: Type.STRING,
      nullable: true,
      description: "Opening date if mentioned, otherwise null."
    },
    otherDates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          date: { type: Type.STRING }
        },
        required: ["label", "date"]
      }
    },
    benefits: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Concise list of benefits/awards (tuition, stipend, mentorship, salary)."
    },
    eligibility: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'ONLY true eligibility rules (MAXIMUM 6 items): location/nationality, education level or year, field of study, years of experience, grades/CGPA, age (or gender if explicitly restricted). Merge related location rules into ONE item (e.g. "Location: LATAM, Africa or Eastern Europe"). NEVER put technical skills/tools, working-hours overlap, soft skills, documents, essays, forms, fees, or interviews here.'
    },
    skills: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'For jobs and internships ONLY: short list of wanted technical skills, languages, frameworks, APIs, databases, cloud, or tools (e.g. ["Python", "REST APIs", "PostgreSQL", "Rust"]). Return [] for scholarships, grants, fellowships, or if none are listed.'
    },
    requirements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'ONLY things the applicant must prepare or submit ("What you need"): return ONE separate array item per document, essay, form, fee, or interview (e.g. ["CV", "Academic transcript", "Passport photo", "Recommendation letter (2)", "Essay: 500 words on leadership"]). NEVER combine multiple items into one comma-separated string. NEVER put eligibility rules or skills here. When an item has details (topic, word limit, format, fee amount), format it as "Item: short detail". Return [] if the post lists none.'
    },
    applicationUrl: {
      type: Type.STRING,
      nullable: true,
      description: "Application URL copied from input if present, otherwise null."
    },
    missing: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Names of important missing details (e.g. deadline, deadline_time, applicationUrl, benefits)."
    }
  },
  required: [
    "isOpportunity",
    "title",
    "category",
    "deadline",
    "otherDates",
    "benefits",
    "eligibility",
    "skills",
    "requirements",
    "missing"
  ]
};
async function verifyFirebaseUserId(idToken) {
  const cfg = getFirebaseConfig2();
  if (!cfg || !cfg.apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken })
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data.users?.[0]?.localId ?? null;
  } catch {
    return null;
  }
}
async function writeExtractionLogViaRest(params) {
  const cfg = getFirebaseConfig2();
  if (!cfg) return false;
  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const docPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/extractionLogs/${logId}`;
  const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:commit`;
  const fields = {
    userId: { stringValue: params.userId },
    inputType: { stringValue: params.inputType },
    model: { stringValue: params.model.slice(0, 100) },
    rawResponse: { stringValue: params.rawResponse.slice(0, 19e3) },
    error: params.error ? { stringValue: params.error.slice(0, 1900) } : { nullValue: null }
  };
  if (typeof params.rawInput === "string") {
    fields.rawInput = { stringValue: params.rawInput.slice(0, 14500) };
  }
  if (typeof params.durationMs === "number" && Number.isFinite(params.durationMs) && params.durationMs >= 0) {
    fields.durationMs = { integerValue: String(Math.min(6e5, Math.round(params.durationMs))) };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.idToken}`
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docPath,
              fields
            },
            updateTransforms: [
              {
                fieldPath: "createdAt",
                setToServerValue: "REQUEST_TIME"
              }
            ]
          }
        ]
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}
async function handleExtractRequest(body, authHeader) {
  const startedAt = Date.now();
  const inputType = body.inputType === "link" || body.inputType === "screenshot" ? body.inputType : "text";
  const userTimezone = resolveValidTimezone(body.userTimezone, "Africa/Lagos");
  const todayDate = body.todayDate && /^\d{4}-\d{2}-\d{2}$/.test(body.todayDate) ? body.todayDate : DateTime3.now().setZone(userTimezone).toISODate() || "2026-12-14";
  const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const verifiedUid = bearerToken ? await verifyFirebaseUserId(bearerToken) : null;
  const preferredProvider = resolvePreferredProviderForInput(inputType, process.env.AI_PROVIDER);
  const groqApiKey = (process.env.GROQ_API_KEY || "").trim();
  const geminiApiKey = (process.env.GEMINI_API_KEY || "").trim();
  const groqModel = resolveGroqTextModel(process.env.GROQ_TEXT_MODEL);
  const groqFallbackModel = getGroqTextModelFallback(groqModel);
  const initialProvider = preferredProvider === "groq" && !groqApiKey && geminiApiKey ? "gemini" : preferredProvider;
  const initialModel = initialProvider === "groq" ? groqModel : GEMINI_MODEL;
  const initialLogModel = formatExtractionLogModel(initialProvider, initialModel);
  let textContent = (body.text || "").trim();
  const images = Array.isArray(body.images) ? body.images.slice(0, 3) : [];
  const rawInputSummary = inputType === "link" ? (body.url || "").trim().slice(0, 14500) : inputType === "screenshot" ? `Screenshots (${images.length} image${images.length === 1 ? "" : "s"})` : (body.text || "").trim().slice(0, 14500);
  let linkFetchMeta = null;
  if (inputType === "link") {
    const urlStr = (body.url || "").trim();
    if (!urlStr) {
      return {
        status: 400,
        payload: { ok: false, fallbackToText: true, message: "Please enter a link to read." }
      };
    }
    const fetched = await fetchLinkText(urlStr);
    linkFetchMeta = `${fetched.method}:${fetched.status ?? "err"}:${fetched.textLength}`;
    logExtractionEvent({
      event: fetched.ok ? "link_fetch" : "link_fetch_failed",
      inputType,
      preferredProvider,
      provider: initialProvider,
      model: initialModel,
      ok: fetched.ok,
      status: fetched.status,
      method: fetched.method,
      textLength: fetched.textLength,
      directStatus: fetched.directStatus,
      directLength: fetched.directLength,
      readerStatus: fetched.readerStatus,
      readerLength: fetched.readerLength
    });
    if (!fetched.ok || !fetched.text) {
      const durationMs2 = Math.max(0, Date.now() - startedAt);
      if (bearerToken && verifiedUid) {
        await writeExtractionLogViaRest({
          idToken: bearerToken,
          userId: verifiedUid,
          inputType,
          model: `${initialLogModel}|${linkFetchMeta}`.slice(0, 100),
          rawResponse: "",
          rawInput: rawInputSummary,
          durationMs: durationMs2,
          error: fetched.error || "Link fetch failed or too short."
        });
      }
      return {
        status: 200,
        payload: {
          ok: false,
          fallbackToText: true,
          message: "We couldn't read enough text from that link. Please copy the post and paste it in the Text tab.",
          provider: initialProvider,
          model: initialLogModel,
          rawResponse: "",
          durationMs: durationMs2
        }
      };
    }
    textContent = `Source URL: ${urlStr}

${fetched.text}`;
  }
  if (inputType === "text" && textContent.length < 15) {
    return {
      status: 400,
      payload: {
        ok: false,
        message: "Paste a longer message or post so we can read the details."
      }
    };
  }
  if (inputType === "screenshot") {
    if (images.length === 0) {
      return {
        status: 400,
        payload: {
          ok: false,
          message: "Add at least 1 screenshot image (up to 3) before reading.",
          error: "No screenshot images attached",
          provider: initialProvider,
          model: initialLogModel
        }
      };
    }
    const totalBase64Bytes = images.reduce(
      (sum, img) => sum + (typeof img?.data === "string" ? img.data.length : 0),
      0
    );
    if (totalBase64Bytes > 10 * 1024 * 1024) {
      const errMsg = "Total screenshot payload exceeds 10 MB limit";
      logExtractionEvent({
        event: "payload_too_large",
        inputType,
        preferredProvider,
        provider: initialProvider,
        model: initialModel,
        ok: false,
        status: 413
      });
      const durationMs2 = Math.max(0, Date.now() - startedAt);
      let loggedByServer2 = false;
      if (bearerToken && verifiedUid) {
        loggedByServer2 = await writeExtractionLogViaRest({
          idToken: bearerToken,
          userId: verifiedUid,
          inputType,
          model: initialLogModel,
          rawResponse: "",
          rawInput: rawInputSummary,
          durationMs: durationMs2,
          error: errMsg
        });
      }
      return {
        status: 413,
        payload: {
          ok: false,
          message: "Your screenshots are too large (over 10 MB). Remove one or try smaller images.",
          error: errMsg,
          provider: initialProvider,
          model: initialLogModel,
          durationMs: durationMs2,
          loggedByServer: loggedByServer2
        }
      };
    }
  }
  if (preferredProvider === "groq" && !groqApiKey && !geminiApiKey) {
    const errMsg = "GROQ_API_KEY is not configured on the server.";
    const durationMs2 = Math.max(0, Date.now() - startedAt);
    logExtractionEvent({
      event: "missing_key",
      inputType,
      preferredProvider,
      provider: "groq",
      model: groqModel,
      ok: false,
      status: 500
    });
    let loggedByServer2 = false;
    if (bearerToken && verifiedUid) {
      loggedByServer2 = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: formatExtractionLogModel("groq", groqModel),
        rawResponse: "",
        rawInput: rawInputSummary,
        durationMs: durationMs2,
        error: errMsg
      });
    }
    return {
      status: 500,
      payload: {
        ok: false,
        message: "GROQ_API_KEY is not configured on the server.",
        error: errMsg,
        provider: "groq",
        model: formatExtractionLogModel("groq", groqModel),
        durationMs: durationMs2,
        loggedByServer: loggedByServer2
      }
    };
  }
  if (preferredProvider === "gemini" && !geminiApiKey) {
    const errMsg = inputType === "screenshot" ? "GEMINI_API_KEY is not configured on the server (required for screenshot reading)." : "GEMINI_API_KEY is not configured on the server.";
    const durationMs2 = Math.max(0, Date.now() - startedAt);
    logExtractionEvent({
      event: "missing_key",
      inputType,
      preferredProvider,
      provider: "gemini",
      model: GEMINI_MODEL,
      ok: false,
      status: 500
    });
    let loggedByServer2 = false;
    if (bearerToken && verifiedUid) {
      loggedByServer2 = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: formatExtractionLogModel("gemini", GEMINI_MODEL),
        rawResponse: "",
        rawInput: rawInputSummary,
        durationMs: durationMs2,
        error: errMsg
      });
    }
    return {
      status: 500,
      payload: {
        ok: false,
        message: errMsg,
        error: errMsg,
        provider: "gemini",
        model: formatExtractionLogModel("gemini", GEMINI_MODEL),
        durationMs: durationMs2,
        loggedByServer: loggedByServer2
      }
    };
  }
  const systemInstruction = [
    "You extract structured student opportunity details (scholarships, internships, jobs, grants, fellowships) from WhatsApp posts, web pages, or screenshots.",
    `Today's date is ${todayDate} in user timezone ${userTimezone}.`,
    "CRITICAL RULES:",
    "1. Copy dates ONLY from the input and NEVER invent anything. If a field is not stated in the input, use null and list the missing field name in missing[].",
    "2. The deadline is strictly the LAST day to apply. Opening dates go in opensOn, and interview/results dates go in otherDates[] (do not repeat opensOn inside otherDates[]) \u2014 NEVER put an opening date as the deadline.",
    '3. Set deadline.confidence to "low" if: the deadline is an extension, the year is missing, the time of day is missing, or the date is relative (e.g. "this Friday", "next week"). Put a short, plain-English explanation in deadline.reason (for example: "The post gives a date but no time, so we used the end of the day.").',
    '4. If the opportunity is rolling or has no deadline stated, set deadline.date = null, deadline.time = null, and deadline.confidence = "none".',
    "5. If the input is NOT an opportunity (e.g. random chat, meme, receipt, news unrelated to applying), set isOpportunity = false.",
    "6. Format title in natural Title Case (no ALL CAPS shouting, no markdown asterisks, no emojis). Keep benefits concise and faithful to the input.",
    '7. STRICTLY separate eligibility[] ("Can you apply?"), skills[] ("Skills they want"), and requirements[] ("What you need"):',
    '   - eligibility[] holds ONLY true eligibility rules (MAX 6 items): location/nationality, education level or year, field of study, years of experience, grades/CGPA, age (or gender if restricted). Merge related location rules into ONE item (e.g. "Location: LATAM, Africa or Eastern Europe"). Do NOT include working-hours/timezone overlap, soft skills, or tech skills/tools.',
    '   - skills[] (ONLY for category "job" or "internship") holds concise names of wanted technical skills and tools (e.g. "Python", "APIs", "PostgreSQL", "Rust", "HubSpot", "AWS"). Set skills[] to [] for non-job categories.',
    "   - requirements[] holds ONLY items the applicant must prepare or submit: documents (CV, transcript, ID, passport, admission letter, recommendation letters, photos), essays (include topic, word limit, and format if stated), forms, fees, interviews.",
    '   - Put EACH document, essay, form, fee, or interview as its own separate array item (e.g. "CV", "Academic transcript", "Passport photo", "Recommendation letter (2)") \u2014 NEVER join multiple items with commas inside one string. When an item has extra details (e.g. essay topic, word limit, format), write "Item: short detail" (e.g. "Essay: 500 words on leadership").',
    "   - NEVER put eligibility rules or skills inside requirements[]. If the post does not mention any documents, essays, forms, fees, or interviews to submit, set requirements[] to an empty array []."
  ].join("\n");
  const parts = [];
  for (const img of images) {
    if (img?.data && img?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data
        }
      });
    }
  }
  if (inputType === "screenshot" && parts.length === 0) {
    const errMsg = "Could not read the uploaded image data.";
    let loggedByServer2 = false;
    if (bearerToken && verifiedUid) {
      loggedByServer2 = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: initialLogModel,
        rawResponse: "",
        error: errMsg
      });
    }
    return {
      status: 400,
      payload: {
        ok: false,
        message: "Could not read the image. Try selecting a PNG, JPG, or WebP screenshot again.",
        error: errMsg,
        provider: initialProvider,
        model: initialLogModel,
        loggedByServer: loggedByServer2
      }
    };
  }
  parts.push({
    text: textContent ? `Extract the opportunity details from this input:

${textContent}` : "Extract the opportunity details from the attached screenshot(s)."
  });
  const callGroq = async (model, correctionHint) => {
    const userPrompt = `Extract the opportunity details from this input:

${textContent}`;
    const sendGroqRequest = async (useJsonMode) => {
      const systemContent = useJsonMode ? `${systemInstruction}

${GROQ_SCHEMA_GUIDE}` : `${systemInstruction}

${GROQ_SCHEMA_GUIDE}

IMPORTANT: Return ONLY a raw valid JSON object with no markdown fences, no commentary, and no surrounding text.`;
      const messages = [
        { role: "system", content: systemContent },
        { role: "user", content: userPrompt }
      ];
      if (correctionHint) {
        messages.push({ role: "user", content: correctionHint });
      }
      const requestBody = {
        model,
        temperature: 0,
        messages
      };
      if (useJsonMode) {
        requestBody.response_format = { type: "json_object" };
      }
      const res = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqApiKey}`
        },
        body: JSON.stringify(requestBody)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.error?.message || `Groq API error (HTTP ${res.status})`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return String(data?.choices?.[0]?.message?.content ?? "").trim();
    };
    try {
      return await sendGroqRequest(true);
    } catch (err) {
      if (isJsonModeUnsupportedError(err)) {
        return sendGroqRequest(false);
      }
      throw err;
    }
  };
  const callGemini = async (model, correctionHint) => {
    const ai = getAiClient(geminiApiKey);
    const requestParts = correctionHint ? [...parts, { text: correctionHint }] : parts;
    const response = await ai.models.generateContent({
      model,
      contents: { parts: requestParts },
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: extractionResponseSchema
      }
    });
    return (response.text ?? "").trim();
  };
  const result = await executeExtractionWithFallback({
    preferredProvider,
    hasGroqKey: Boolean(groqApiKey),
    hasGeminiKey: Boolean(geminiApiKey),
    groqModel,
    groqFallbackModel,
    geminiModel: GEMINI_MODEL,
    callProvider: (provider, model, correctionHint) => provider === "groq" ? callGroq(model, correctionHint) : callGemini(model, correctionHint),
    onAttempt: (info) => logExtractionEvent({
      event: "attempt",
      inputType,
      preferredProvider,
      provider: info.provider,
      model: info.model,
      attempt: info.attempt,
      fallbackUsed: info.fallbackUsed,
      ok: info.ok,
      status: info.status,
      kind: info.kind
    })
  });
  const logModel = formatExtractionLogModel(result.provider, result.model);
  if (!result.ok) {
    const classified = result.kind === "schema" ? {
      status: 502,
      userMessage: "We couldn't read the opportunity details in the expected format after retrying. Please try again or paste the text directly.",
      logError: `Schema validation failed: ${result.schemaError || "invalid output"}`.slice(
        0,
        1900
      )
    } : classifyExtractionError(result.error);
    const durationMs2 = Math.max(0, Date.now() - startedAt);
    let loggedByServer2 = false;
    if (bearerToken && verifiedUid) {
      loggedByServer2 = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: linkFetchMeta ? `${logModel}|${linkFetchMeta}`.slice(0, 100) : logModel,
        rawResponse: result.rawResponse,
        rawInput: rawInputSummary,
        durationMs: durationMs2,
        error: classified.logError
      });
    }
    return {
      status: classified.status,
      payload: {
        ok: false,
        message: classified.userMessage,
        error: classified.logError,
        provider: result.provider,
        model: logModel,
        rawResponse: result.rawResponse.slice(0, 19e3),
        durationMs: durationMs2,
        loggedByServer: loggedByServer2
      }
    };
  }
  const parsed = result.value;
  const rawResponse = result.rawResponse;
  const validCategories = [
    "scholarship",
    "internship",
    "job",
    "grant",
    "fellowship",
    "other"
  ];
  const normalizedCategory = validCategories.includes(parsed.category) ? parsed.category : "other";
  const dl = parsed.deadline;
  const built = buildDeadlineUtcIso({
    date: dl.date,
    time: dl.time,
    timezone: dl.timezone,
    userTimezone
  });
  let finalConfidence = dl.confidence || "none";
  let finalReason = dl.reason || null;
  if (!built.deadlineAtIso) {
    finalConfidence = "none";
    if (!finalReason) {
      finalReason = "No closing date was found in the post.";
    }
  } else if (built.defaultedTime && finalConfidence === "high") {
    finalConfidence = "low";
    if (!finalReason) {
      finalReason = "The post gives a date but no time, so we used the end of the day.";
    }
  }
  const separated = normalizeEligibilityAndSkills({
    category: normalizedCategory,
    eligibility: Array.isArray(parsed.eligibility) ? parsed.eligibility.map((e) => String(e)) : [],
    skills: Array.isArray(parsed.skills) ? parsed.skills.map((s) => String(s)) : [],
    requirements: Array.isArray(parsed.requirements) ? parsed.requirements.map((r) => String(r)) : []
  });
  const normalized = {
    isOpportunity: Boolean(parsed.isOpportunity),
    title: (parsed.title || "Untitled opportunity").trim().slice(0, 200),
    category: normalizedCategory,
    organisation: parsed.organisation ? parsed.organisation.trim().slice(0, 200) : null,
    deadline: {
      date: dl.date || null,
      time: dl.time || null,
      timezone: dl.timezone || null,
      sourceText: dl.sourceText ? dl.sourceText.trim().slice(0, 500) : null,
      confidence: finalConfidence,
      reason: finalReason
    },
    opensOn: parsed.opensOn || null,
    otherDates: Array.isArray(parsed.otherDates) ? parsed.otherDates.slice(0, 10) : [],
    benefits: Array.isArray(parsed.benefits) ? parsed.benefits.map((b) => String(b).trim()).filter(Boolean).slice(0, 10) : [],
    eligibility: separated.eligibility,
    skills: separated.skills,
    requirements: separated.requirements.slice(0, 20),
    applicationUrl: parsed.applicationUrl || (inputType === "link" && body.url ? body.url.trim() : null),
    missing: Array.isArray(parsed.missing) ? parsed.missing.map(String) : []
  };
  const durationMs = Math.max(0, Date.now() - startedAt);
  let loggedByServer = false;
  if (bearerToken && verifiedUid) {
    loggedByServer = await writeExtractionLogViaRest({
      idToken: bearerToken,
      userId: verifiedUid,
      inputType,
      model: linkFetchMeta ? `${logModel}|${linkFetchMeta}`.slice(0, 100) : logModel,
      rawResponse,
      rawInput: rawInputSummary,
      durationMs,
      error: null
    });
  }
  return {
    status: 200,
    payload: {
      ok: true,
      extraction: normalized,
      deadlineAtIso: built.deadlineAtIso,
      resolvedTimezone: built.resolvedTimezone,
      defaultedTime: built.defaultedTime,
      provider: result.provider,
      model: logModel,
      rawResponse: rawResponse.slice(0, 19e3),
      durationMs,
      loggedByServer
    }
  };
}

// server/remindersService.ts
import crypto from "node:crypto";
import { DateTime as DateTime4 } from "luxon";

// server/emailTemplate.ts
function escapeHtml(raw) {
  return String(raw).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function sanitizeHttpUrl(raw) {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
function selectRequirementsForEmail(requirements, completedRequirements, isFirstEmail) {
  const cleaned = requirements.map((r) => r.trim()).filter(Boolean);
  if (isFirstEmail) {
    return cleaned;
  }
  const doneSet = new Set(completedRequirements.map((r) => r.trim()));
  return cleaned.filter((r) => !doneSet.has(r));
}
function buildReminderEmail(params) {
  const firstName = (params.firstName || "Friend").trim() || "Friend";
  const tz = resolveValidTimezone(params.timezone, "Africa/Lagos");
  const baseUrl = params.appBaseUrl.replace(/\/+$/, "");
  const soonest = params.items[0];
  const timeLeft = formatTimeLeftForSubject(soonest.deadlineAtIso, tz, params.nowIso);
  const subject = params.items.length === 1 ? `${firstName}, ${soonest.title} closes in ${timeLeft}` : `${firstName}, ${soonest.title} closes in ${timeLeft} (+${params.items.length - 1} more)`;
  const unsubscribeUrl = `${baseUrl}/api/unsubscribe?token=${encodeURIComponent(params.unsubscribeToken)}`;
  const cardsHtml = params.items.map((item) => {
    const closingExact = item.deadlineAtIso ? formatDeadlineFull(item.deadlineAtIso, tz) : "No fixed deadline";
    const benefitLine = item.benefits.trim() || "See the official post for full benefits.";
    const checklist = selectRequirementsForEmail(
      item.requirements,
      item.completedRequirements,
      item.isFirstEmailForOpportunity
    );
    const applyHref = sanitizeHttpUrl(item.applicationUrl) || baseUrl;
    const appliedHref = `${baseUrl}/api/applied?token=${encodeURIComponent(item.actionToken)}`;
    let checklistHtml = "";
    if (item.requirements.length > 0) {
      const heading = item.isFirstEmailForOpportunity ? "What you need" : "Still left on your checklist";
      if (checklist.length > 0) {
        const rows = checklist.map((req) => `<li style="margin:4px 0;color:#4e5a6a;">${escapeHtml(req)}</li>`).join("");
        checklistHtml = `
            <p style="margin:14px 0 6px 0;font-weight:700;color:#17253a;">${escapeHtml(heading)}</p>
            <ul style="margin:0 0 14px 18px;padding:0;">${rows}</ul>
          `;
      } else {
        checklistHtml = `
            <p style="margin:14px 0;color:#2b6e26;font-weight:700;">All checklist items ticked off \u2014 ready to submit!</p>
          `;
      }
    }
    return `
        <div style="background:#eef3f8;border:1px solid #c9d3de;border-radius:16px;padding:18px;margin-bottom:16px;">
          <h2 style="margin:0 0 6px 0;font-size:20px;line-height:1.3;color:#17253a;">${escapeHtml(item.title)}</h2>
          <p style="margin:0 0 10px 0;font-size:15px;font-weight:700;color:#17253a;">Closes: ${escapeHtml(closingExact)}</p>
          <p style="margin:0 0 12px 0;font-size:15px;line-height:1.5;color:#4e5a6a;"><strong style="color:#17253a;">What you get:</strong> ${escapeHtml(benefitLine)}</p>
          ${checklistHtml}
          <div style="margin-top:16px;">
            <a href="${escapeHtml(applyHref)}" style="display:inline-block;background:#246eb9;color:#fdfffc;text-decoration:none;font-weight:700;font-size:16px;padding:12px 20px;border-radius:10px;">Open the application</a>
          </div>
          <p style="margin:14px 0 0 0;font-size:14px;">
            <a href="${escapeHtml(appliedHref)}" style="color:#17253a;text-decoration:underline;">I've already applied, stop reminding me</a>
          </p>
        </div>
      `;
  }).join("");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#fdfffc;color:#17253a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
      <p style="margin:0 0 8px 0;font-size:18px;font-weight:700;color:#17253a;">Hi ${escapeHtml(firstName)},</p>
      <p style="margin:0 0 18px 0;font-size:16px;line-height:1.5;color:#4e5a6a;">Quick nudge from Oya Apply so this deadline does not slip past you.</p>
      ${cardsHtml}
      <hr style="border:none;border-top:1px solid #c9d3de;margin:24px 0 14px 0;" />
      <p style="margin:0;font-size:13px;line-height:1.5;color:#4e5a6a;">
        You're receiving this because email reminders are turned on in Oya Apply.
        <a href="${escapeHtml(unsubscribeUrl)}" style="color:#4e5a6a;text-decoration:underline;">Unsubscribe from reminder emails</a>
      </p>
    </div>
  </body>
</html>`;
  const textParts = params.items.map((item) => {
    const closingExact = item.deadlineAtIso ? formatDeadlineFull(item.deadlineAtIso, tz) : "No fixed deadline";
    const benefitLine = item.benefits.trim() || "See official post for details.";
    const checklist = selectRequirementsForEmail(
      item.requirements,
      item.completedRequirements,
      item.isFirstEmailForOpportunity
    );
    const applyHref = sanitizeHttpUrl(item.applicationUrl) || baseUrl;
    const appliedHref = `${baseUrl}/api/applied?token=${encodeURIComponent(item.actionToken)}`;
    const lines = [
      item.title,
      `Closes: ${closingExact}`,
      `What you get: ${benefitLine}`
    ];
    if (checklist.length > 0) {
      lines.push(item.isFirstEmailForOpportunity ? "What you need:" : "Still unticked:");
      for (const req of checklist) lines.push(`- ${req}`);
    }
    lines.push(`Open the application: ${applyHref}`);
    lines.push(`I've already applied, stop reminding me: ${appliedHref}`);
    return lines.join("\n");
  });
  const text = [
    `Hi ${firstName},`,
    "",
    "Quick nudge from Oya Apply so this deadline does not slip past you.",
    "",
    textParts.join("\n\n---\n\n"),
    "",
    `Unsubscribe: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text };
}
function buildActionPageHtml(params) {
  const safeAppUrl = sanitizeHttpUrl(params.appUrl) || "/";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(params.title)} \u2014 Oya Apply</title>
  </head>
  <body style="margin:0;padding:24px;background:#fdfffc;color:#17253a;font-family:system-ui,-apple-system,sans-serif;">
    <main style="max-width:460px;margin:48px auto;background:#eef3f8;border:1px solid #c9d3de;border-radius:20px;padding:24px;">
      <h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.25;color:#17253a;">${escapeHtml(params.title)}</h1>
      <p style="margin:0 0 22px 0;font-size:16px;line-height:1.5;color:#4e5a6a;">${escapeHtml(params.message)}</p>
      <a href="${escapeHtml(safeAppUrl)}" style="display:inline-block;background:#246eb9;color:#fdfffc;text-decoration:none;font-weight:700;font-size:16px;padding:12px 20px;border-radius:12px;">Back to Oya Apply</a>
    </main>
  </body>
</html>`;
}

// server/mailer.ts
import nodemailer from "nodemailer";
var cachedTransport = null;
var cachedTransportKey = null;
function getGmailSmtpConfig(env = process.env) {
  const user = (env.GMAIL_USER || "").trim();
  const appPassword = (env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  if (!user || !appPassword) return null;
  return {
    user,
    appPassword,
    from: `Oya Apply <${user}>`
  };
}
function getMissingGmailConfigMessage(env = process.env) {
  const missing = [];
  if (!(env.GMAIL_USER || "").trim()) missing.push("GMAIL_USER");
  if (!(env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "")) missing.push("GMAIL_APP_PASSWORD");
  if (missing.length === 0) return "";
  return `Gmail email sending is not set up yet \u2014 add ${missing.join(" and ")} in Secrets.`;
}
function isValidRecipientEmail(email) {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 200) return false;
  if (/[\r\n]/.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}
function describeGmailSmtpError(err) {
  const anyErr = err && typeof err === "object" ? err : {};
  const code = String(anyErr.code || "").toUpperCase();
  const responseCode = Number(anyErr.responseCode || 0);
  const rawText = [anyErr.response, anyErr.message].filter(Boolean).join(" ");
  const lower = rawText.toLowerCase();
  if (code === "EAUTH" || responseCode === 535 || responseCode === 534 || lower.includes("invalid login") || lower.includes("username and password not accepted") || lower.includes("badcredentials") || lower.includes("application-specific password") || lower.includes("authentication failed")) {
    return {
      status: 502,
      isAuthError: true,
      message: "Gmail rejected the login. Check that GMAIL_USER is the full Gmail address and GMAIL_APP_PASSWORD is a 16-character Google App Password (with 2-Step Verification enabled), not your normal Gmail password."
    };
  }
  if (code === "EENVELOPE" || responseCode === 550 || responseCode === 553 || lower.includes("recipient address rejected")) {
    return {
      status: 400,
      isAuthError: false,
      message: "Gmail rejected the recipient email address. Double-check the address and try again."
    };
  }
  if (code === "ETIMEDOUT" || code === "ECONNECTION" || code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ESOCKET" || lower.includes("timed out") || lower.includes("connection closed")) {
    return {
      status: 502,
      isAuthError: false,
      message: "Could not connect to Gmail SMTP (smtp.gmail.com:465). Please try again in a moment."
    };
  }
  return {
    status: 502,
    isAuthError: false,
    message: "Gmail could not send this email right now. Double-check GMAIL_USER and GMAIL_APP_PASSWORD in Secrets."
  };
}
function getGmailTransporter(config) {
  const key = `${config.user}\0${config.appPassword}`;
  if (!cachedTransport || cachedTransportKey !== key) {
    if (cachedTransport) {
      cachedTransport.close();
    }
    cachedTransport = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: config.user,
        pass: config.appPassword
      },
      connectionTimeout: 1e4,
      greetingTimeout: 1e4,
      socketTimeout: 15e3
    });
    cachedTransportKey = key;
  }
  return cachedTransport;
}
async function sendEmailViaGmail(params) {
  const config = getGmailSmtpConfig();
  if (!config) {
    return {
      ok: false,
      status: 503,
      isAuthError: false,
      message: getMissingGmailConfigMessage()
    };
  }
  const recipient = params.to.trim();
  if (!isValidRecipientEmail(recipient)) {
    return {
      ok: false,
      status: 400,
      isAuthError: false,
      message: "Please enter a valid recipient email address."
    };
  }
  const cleanSubject = params.subject.replace(/[\r\n]+/g, " ").trim();
  const transporter = getGmailTransporter(config);
  try {
    const info = await transporter.sendMail({
      from: config.from,
      to: recipient,
      subject: cleanSubject,
      html: params.html,
      text: params.text
    });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    const described = describeGmailSmtpError(err);
    return {
      ok: false,
      status: described.status,
      isAuthError: described.isAuthError,
      message: described.message
    };
  }
}

// server/remindersService.ts
function generateToken() {
  return crypto.randomBytes(16).toString("hex");
}
function isCronSecretMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
function resolveAppBaseUrl(requestOrigin) {
  const configured = (process.env.APP_URL || "").trim();
  if (configured && configured !== "MY_APP_URL") {
    return configured.replace(/\/+$/, "");
  }
  if (requestOrigin && requestOrigin.trim()) {
    return requestOrigin.trim().replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}
var testEmailRateLimits = /* @__PURE__ */ new Map();
function isTestEmailRateLimited(uid) {
  const now = Date.now();
  const windowMs = 6e4;
  const maxPerWindow = 5;
  const recent = (testEmailRateLimits.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxPerWindow) {
    testEmailRateLimits.set(uid, recent);
    return true;
  }
  recent.push(now);
  testEmailRateLimits.set(uid, recent);
  return false;
}
async function upsertUserRow(client, uid, email, firstName, timezone, remindersEnabled) {
  const tz = resolveValidTimezone(timezone, "Africa/Lagos");
  const unsubToken = generateToken();
  const res = await client.query(
    `INSERT INTO reminder_users (user_id, email, first_name, timezone, reminders_enabled, unsubscribe_token, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       email = EXCLUDED.email,
       first_name = EXCLUDED.first_name,
       timezone = EXCLUDED.timezone,
       reminders_enabled = EXCLUDED.reminders_enabled,
       updated_at = NOW()
     RETURNING unsubscribe_token`,
    [
      uid,
      email.slice(0, 200),
      (firstName || "Friend").slice(0, 80),
      tz,
      remindersEnabled,
      unsubToken
    ]
  );
  return res.rows[0].unsubscribe_token;
}
async function handleSyncReminders(user, body) {
  if (!isRemindersDbConfigured()) {
    return { status: 200, payload: { ok: true, dbConfigured: false } };
  }
  const { pool: pool2, error: configError } = getRemindersPoolResult();
  if (!pool2) {
    console.warn("[reminders] Invalid DB config:", configError);
    return {
      status: 200,
      payload: {
        ok: false,
        dbConfigured: true,
        dbReachable: false,
        message: configError || "Invalid REMINDERS_DATABASE_URL."
      }
    };
  }
  let client = null;
  try {
    await ensureRemindersSchema(pool2);
    client = await pool2.connect();
    await client.query("BEGIN");
    const userEmail = (body.user?.email || user.email || `${user.uid}@users.oyaapply.local`).trim();
    const userFirstName = (body.user?.firstName || user.displayName?.split(/\s+/)[0] || userEmail.split("@")[0] || "Friend").trim();
    const userTimezone = resolveValidTimezone(body.user?.timezone, "Africa/Lagos");
    const remindersEnabled = typeof body.user?.remindersEnabled === "boolean" ? body.user.remindersEnabled : true;
    if (body.action === "delete_account") {
      await client.query("DELETE FROM reminder_users WHERE user_id = $1", [user.uid]);
      await client.query("COMMIT");
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }
    await upsertUserRow(client, user.uid, userEmail, userFirstName, userTimezone, remindersEnabled);
    if (body.action === "sync_user") {
      if (!remindersEnabled) {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NOW(), updated_at = NOW()
           WHERE user_id = $1 AND sent_at IS NULL AND cancelled_at IS NULL`,
          [user.uid]
        );
      } else {
        await client.query(
          `UPDATE scheduled_reminders sr
           SET cancelled_at = NULL, updated_at = NOW()
           FROM reminder_opportunities o
           WHERE sr.opportunity_id = o.opportunity_id
             AND sr.user_id = $1
             AND o.status = 'saved'
             AND sr.sent_at IS NULL
             AND sr.send_at > NOW()`,
          [user.uid]
        );
      }
      await client.query("COMMIT");
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }
    if (body.action === "delete_opportunity") {
      const oppId = (body.opportunityId || "").trim();
      if (oppId) {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NOW(), updated_at = NOW()
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL`,
          [oppId, user.uid]
        );
        await client.query(
          "DELETE FROM reminder_opportunities WHERE opportunity_id = $1 AND user_id = $2",
          [oppId, user.uid]
        );
      }
      await client.query("COMMIT");
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }
    if (body.action === "sync_checklist") {
      const oppId = (body.opportunityId || "").trim();
      const completed = Array.isArray(body.completedRequirements) ? body.completedRequirements.map((r) => String(r).trim()).filter(Boolean).slice(0, 25) : [];
      if (oppId) {
        await client.query(
          `UPDATE reminder_opportunities
           SET completed_requirements = $1::jsonb, updated_at = NOW()
           WHERE opportunity_id = $2 AND user_id = $3`,
          [JSON.stringify(completed), oppId, user.uid]
        );
      }
      await client.query("COMMIT");
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }
    if (body.action === "sync_opportunity" && body.opportunity?.id) {
      const opp = body.opportunity;
      const status = opp.status === "applied" || opp.status === "closed" ? opp.status : "saved";
      const deadlineIso = opp.deadlineAt || null;
      const reqs = Array.isArray(opp.requirements) ? opp.requirements.map((r) => String(r).trim()).filter(Boolean).slice(0, 25) : [];
      const completedReqs = Array.isArray(opp.completedRequirements) ? opp.completedRequirements.map((r) => String(r).trim()).filter(Boolean).slice(0, 25) : [];
      const existingOpp = await client.query(
        "SELECT deadline_at FROM reminder_opportunities WHERE opportunity_id = $1 AND user_id = $2",
        [opp.id, user.uid]
      );
      const prevDeadlineIso = existingOpp.rows[0]?.deadline_at ? existingOpp.rows[0].deadline_at.toISOString() : null;
      const deadlineChanged = existingOpp.rows.length === 0 || prevDeadlineIso !== deadlineIso;
      await client.query(
        `INSERT INTO reminder_opportunities
          (opportunity_id, user_id, title, benefits, requirements, completed_requirements, application_url, deadline_at, status, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, NOW())
         ON CONFLICT (opportunity_id) DO UPDATE SET
           title = EXCLUDED.title,
           benefits = EXCLUDED.benefits,
           requirements = EXCLUDED.requirements,
           completed_requirements = EXCLUDED.completed_requirements,
           application_url = EXCLUDED.application_url,
           deadline_at = EXCLUDED.deadline_at,
           status = EXCLUDED.status,
           updated_at = NOW()
         WHERE reminder_opportunities.user_id = EXCLUDED.user_id`,
        [
          opp.id,
          user.uid,
          opp.title.slice(0, 200),
          (opp.benefits || "").slice(0, 2e3),
          JSON.stringify(reqs),
          JSON.stringify(completedReqs),
          (opp.applicationUrl || "").slice(0, 1e3),
          deadlineIso,
          status
        ]
      );
      if (status === "applied") {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NOW(), updated_at = NOW()
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL AND cancelled_at IS NULL`,
          [opp.id, user.uid]
        );
      } else if (deadlineChanged) {
        await client.query(
          `DELETE FROM scheduled_reminders
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL`,
          [opp.id, user.uid]
        );
        if (deadlineIso && status === "saved") {
          const schedule = computeReminderSchedule(deadlineIso, userTimezone);
          for (const slot of schedule.upcoming) {
            const remId = `${opp.id}_${slot.kind}`;
            await client.query(
              `INSERT INTO scheduled_reminders
                (id, user_id, opportunity_id, kind, send_at, local_send_date, sent_at, cancelled_at, action_token)
               VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)
               ON CONFLICT (id) DO UPDATE SET
                 send_at = EXCLUDED.send_at,
                 local_send_date = EXCLUDED.local_send_date,
                 sent_at = NULL,
                 cancelled_at = EXCLUDED.cancelled_at,
                 updated_at = NOW()`,
              [
                remId,
                user.uid,
                opp.id,
                slot.kind,
                slot.sendAtIso,
                slot.localDate,
                remindersEnabled ? null : (/* @__PURE__ */ new Date()).toISOString(),
                generateToken()
              ]
            );
          }
        }
      } else if (status === "saved" && remindersEnabled) {
        await client.query(
          `UPDATE scheduled_reminders
           SET cancelled_at = NULL, updated_at = NOW()
           WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL AND send_at > NOW()`,
          [opp.id, user.uid]
        );
      }
      await client.query("COMMIT");
      return { status: 200, payload: { ok: true, dbConfigured: true } };
    }
    await client.query("COMMIT");
    return { status: 400, payload: { ok: false, message: "Unsupported sync action." } };
  } catch (err) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {
      });
    }
    const msg = describeRemindersDbError(err);
    console.warn("[reminders] Sync skipped due to DB error:", msg);
    return {
      status: 200,
      payload: { ok: false, dbConfigured: true, dbReachable: false, message: msg }
    };
  } finally {
    client?.release();
  }
}
async function handleGetAppliedUpdates(user) {
  if (!isRemindersDbConfigured()) {
    return {
      status: 200,
      payload: { ok: true, dbConfigured: false, appliedOpportunityIds: [] }
    };
  }
  const { pool: pool2, error: configError } = getRemindersPoolResult();
  if (!pool2) {
    return {
      status: 200,
      payload: {
        ok: false,
        dbConfigured: true,
        dbReachable: false,
        appliedOpportunityIds: [],
        message: configError || "Invalid REMINDERS_DATABASE_URL."
      }
    };
  }
  try {
    await ensureRemindersSchema(pool2);
    const oppRes = await pool2.query(
      `SELECT opportunity_id FROM reminder_opportunities WHERE user_id = $1 AND status = 'applied'`,
      [user.uid]
    );
    const userRes = await pool2.query(
      `SELECT reminders_enabled FROM reminder_users WHERE user_id = $1`,
      [user.uid]
    );
    return {
      status: 200,
      payload: {
        ok: true,
        dbConfigured: true,
        dbReachable: true,
        appliedOpportunityIds: oppRes.rows.map((r) => r.opportunity_id),
        remindersEnabled: userRes.rows[0]?.reminders_enabled
      }
    };
  } catch (err) {
    const msg = describeRemindersDbError(err);
    console.warn("[reminders] Applied-updates check skipped due to DB error:", msg);
    return {
      status: 200,
      payload: {
        ok: false,
        dbConfigured: true,
        dbReachable: false,
        appliedOpportunityIds: [],
        message: msg
      }
    };
  }
}
async function handleSendDueReminders(cronSecretHeader, requestOrigin) {
  if (!isCronSecretMatch(cronSecretHeader, process.env.CRON_SECRET)) {
    return { status: 401, payload: { ok: false, message: "Unauthorized cron secret." } };
  }
  if (!getGmailSmtpConfig()) {
    return {
      status: 503,
      payload: { ok: false, message: getMissingGmailConfigMessage() }
    };
  }
  const { pool: pool2, error: configError } = getRemindersPoolResult();
  if (!pool2) {
    return {
      status: 503,
      payload: {
        ok: false,
        message: configError || "REMINDERS_DATABASE_URL is not configured."
      }
    };
  }
  const appBaseUrl = resolveAppBaseUrl(requestOrigin);
  let client = null;
  let emailsSent = 0;
  let remindersMarkedSent = 0;
  const failures = [];
  try {
    await ensureRemindersSchema(pool2);
    client = await pool2.connect();
    await client.query("BEGIN");
    const dueRes = await client.query(
      `SELECT
         sr.id,
         sr.user_id,
         sr.opportunity_id,
         sr.kind,
         sr.send_at,
         sr.action_token,
         u.email,
         u.first_name,
         u.timezone,
         u.unsubscribe_token,
         o.title,
         o.benefits,
         o.requirements,
         o.completed_requirements,
         o.application_url,
         o.deadline_at,
         (
           SELECT COUNT(*)::text
           FROM scheduled_reminders sr_prev
           WHERE sr_prev.opportunity_id = o.opportunity_id
             AND sr_prev.sent_at IS NOT NULL
         ) AS prior_sent_count
       FROM scheduled_reminders sr
       JOIN reminder_users u ON u.user_id = sr.user_id
       JOIN reminder_opportunities o ON o.opportunity_id = sr.opportunity_id
       WHERE sr.send_at <= NOW()
         AND sr.sent_at IS NULL
         AND sr.cancelled_at IS NULL
         AND u.reminders_enabled = TRUE
         AND o.status = 'saved'
         AND (o.deadline_at IS NULL OR o.deadline_at > NOW())
       ORDER BY o.deadline_at ASC NULLS LAST, sr.send_at ASC
       FOR UPDATE OF sr SKIP LOCKED`
    );
    const byUser = /* @__PURE__ */ new Map();
    for (const row of dueRes.rows) {
      const list = byUser.get(row.user_id) || [];
      list.push(row);
      byUser.set(row.user_id, list);
    }
    for (const [userId, userRows] of byUser.entries()) {
      const tz = resolveValidTimezone(userRows[0].timezone, "Africa/Lagos");
      const localToday = DateTime4.now().setZone(tz).toISODate() || DateTime4.utc().toISODate();
      const alreadyToday = await client.query(
        "SELECT 1 FROM reminder_daily_sends WHERE user_id = $1 AND local_date = $2",
        [userId, localToday]
      );
      if (alreadyToday.rows.length > 0) {
        continue;
      }
      const oppMap = /* @__PURE__ */ new Map();
      const allRowIds = userRows.map((r) => r.id);
      for (const r of userRows) {
        if (!oppMap.has(r.opportunity_id)) {
          oppMap.set(r.opportunity_id, r);
        }
      }
      const emailItems = Array.from(oppMap.values()).sort((a, b) => {
        const ta = a.deadline_at ? a.deadline_at.getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.deadline_at ? b.deadline_at.getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      }).map((row) => ({
        opportunityId: row.opportunity_id,
        title: row.title,
        benefits: row.benefits || "",
        requirements: Array.isArray(row.requirements) ? row.requirements : [],
        completedRequirements: Array.isArray(row.completed_requirements) ? row.completed_requirements : [],
        isFirstEmailForOpportunity: Number(row.prior_sent_count || "0") === 0,
        applicationUrl: row.application_url || "",
        deadlineAtIso: row.deadline_at ? row.deadline_at.toISOString() : null,
        actionToken: row.action_token
      }));
      const built = buildReminderEmail({
        firstName: userRows[0].first_name,
        timezone: tz,
        items: emailItems,
        appBaseUrl,
        unsubscribeToken: userRows[0].unsubscribe_token
      });
      const sendResult = await sendEmailViaGmail({
        to: userRows[0].email,
        subject: built.subject,
        html: built.html,
        text: built.text
      });
      const distinctOppIds = Array.from(oppMap.keys());
      const distinctTitles = Array.from(oppMap.values()).map((r) => r.title);
      const attemptId = `att_${Date.now()}_${generateToken().slice(0, 8)}`;
      if (!sendResult.ok) {
        failures.push({ userId, error: sendResult.message });
        await client.query(
          `UPDATE scheduled_reminders
           SET failed_at = NOW(), last_error = $1, updated_at = NOW()
           WHERE id = ANY($2::text[])`,
          [sendResult.message.slice(0, 1e3), allRowIds]
        );
        await client.query(
          `INSERT INTO reminder_attempts
            (id, user_id, recipient_email, opportunity_ids, reminder_ids, opportunity_titles, status, error, attempted_at)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, 'failed', $7, NOW())`,
          [
            attemptId,
            userId,
            userRows[0].email.slice(0, 200),
            JSON.stringify(distinctOppIds),
            JSON.stringify(allRowIds),
            JSON.stringify(distinctTitles),
            sendResult.message.slice(0, 1e3)
          ]
        );
        if (sendResult.isAuthError) {
          await client.query("COMMIT");
          return {
            status: 502,
            payload: {
              ok: false,
              message: sendResult.message,
              emailsSent,
              remindersMarkedSent,
              failures
            }
          };
        }
        continue;
      }
      await client.query(
        `INSERT INTO reminder_daily_sends (user_id, local_date, sent_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (user_id, local_date) DO NOTHING`,
        [userId, localToday]
      );
      await client.query(
        `UPDATE scheduled_reminders
         SET sent_at = NOW(), failed_at = NULL, last_error = NULL, updated_at = NOW()
         WHERE id = ANY($1::text[])`,
        [allRowIds]
      );
      await client.query(
        `INSERT INTO reminder_attempts
          (id, user_id, recipient_email, opportunity_ids, reminder_ids, opportunity_titles, status, error, attempted_at)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, 'sent', NULL, NOW())`,
        [
          attemptId,
          userId,
          userRows[0].email.slice(0, 200),
          JSON.stringify(distinctOppIds),
          JSON.stringify(allRowIds),
          JSON.stringify(distinctTitles)
        ]
      );
      emailsSent += 1;
      remindersMarkedSent += allRowIds.length;
    }
    await client.query("COMMIT");
    return {
      status: 200,
      payload: {
        ok: true,
        emailsSent,
        remindersMarkedSent,
        failures
      }
    };
  } catch (err) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {
      });
    }
    const msg = describeRemindersDbError(err);
    return { status: 503, payload: { ok: false, message: msg } };
  } finally {
    client?.release();
  }
}
async function isUserAdminInFirestore(idToken, uid) {
  const res = await checkUserAdminInFirestore(idToken, uid);
  return res.ok;
}
function validateTestReminderAccess(params) {
  if (!params.isAdmin) {
    return {
      ok: false,
      status: 403,
      message: "Only admin accounts can send test reminders."
    };
  }
  const ownEmail = (params.userEmail || "").trim();
  if (!isValidRecipientEmail(ownEmail)) {
    return {
      ok: false,
      status: 400,
      message: "Your signed-in account does not have a valid email address."
    };
  }
  const requested = (params.requestedToEmail || "").trim();
  if (requested && requested.toLowerCase() !== ownEmail.toLowerCase()) {
    return {
      ok: false,
      status: 403,
      message: "Test reminders can only be sent to your own signed-in email address."
    };
  }
  return { ok: true, recipientEmail: ownEmail };
}
async function handleSendTestReminder(user, body, requestOrigin, idToken) {
  const isAdmin = await isUserAdminInFirestore(idToken, user.uid);
  const access = validateTestReminderAccess({
    isAdmin,
    userEmail: user.email,
    requestedToEmail: body.toEmail
  });
  if (!access.ok) {
    return {
      status: access.status,
      payload: {
        ok: false,
        message: access.message
      }
    };
  }
  if (!getGmailSmtpConfig()) {
    return {
      status: 503,
      payload: {
        ok: false,
        message: getMissingGmailConfigMessage()
      }
    };
  }
  const recipientEmail = access.recipientEmail;
  if (isTestEmailRateLimited(user.uid)) {
    return {
      status: 429,
      payload: {
        ok: false,
        message: "Too many test emails sent. Wait a minute and try again."
      }
    };
  }
  const oppId = (body.opportunityId || body.opportunity?.id || "").trim();
  if (!oppId) {
    return { status: 400, payload: { ok: false, message: "Missing opportunityId." } };
  }
  const appBaseUrl = resolveAppBaseUrl(requestOrigin);
  const sendWithoutDb = async (opportunity) => {
    const tz = resolveValidTimezone(body.user?.timezone, "Africa/Lagos");
    const firstName = (body.user?.firstName || user.displayName?.split(/\s+/)[0] || user.email?.split("@")[0] || "Friend").trim();
    const built = buildReminderEmail({
      firstName,
      timezone: tz,
      items: [
        {
          opportunityId: opportunity.id || oppId,
          title: opportunity.title,
          benefits: opportunity.benefits || "",
          requirements: Array.isArray(opportunity.requirements) ? opportunity.requirements : [],
          completedRequirements: Array.isArray(opportunity.completedRequirements) ? opportunity.completedRequirements : [],
          isFirstEmailForOpportunity: true,
          applicationUrl: opportunity.applicationUrl || "",
          deadlineAtIso: opportunity.deadlineAt || null,
          actionToken: generateToken()
        }
      ],
      appBaseUrl,
      unsubscribeToken: generateToken()
    });
    const sendResult = await sendEmailViaGmail({
      to: recipientEmail,
      subject: built.subject,
      html: built.html,
      text: built.text
    });
    if (!sendResult.ok) {
      return {
        status: sendResult.status,
        payload: {
          ok: false,
          isAuthError: sendResult.isAuthError,
          message: sendResult.message
        }
      };
    }
    return {
      status: 200,
      payload: {
        ok: true,
        sentTo: recipientEmail,
        subject: built.subject
      }
    };
  };
  const { pool: pool2, error: configError } = getRemindersPoolResult();
  if (!pool2) {
    if (body.opportunity) {
      return sendWithoutDb(body.opportunity);
    }
    return {
      status: 503,
      payload: {
        ok: false,
        message: configError || "Reminders database is not connected yet \u2014 add REMINDERS_DATABASE_URL in Secrets."
      }
    };
  }
  let dbReachable = true;
  if (body.opportunity) {
    const syncRes = await handleSyncReminders(user, {
      action: "sync_opportunity",
      user: body.user,
      opportunity: body.opportunity
    });
    if (syncRes.payload.ok === false && syncRes.payload.dbReachable === false) {
      dbReachable = false;
    }
  }
  if (!dbReachable && body.opportunity) {
    return sendWithoutDb(body.opportunity);
  }
  let client = null;
  try {
    await ensureRemindersSchema(pool2);
    client = await pool2.connect();
    await client.query("BEGIN");
    const userRowRes = await client.query(
      "SELECT email, first_name, timezone, unsubscribe_token FROM reminder_users WHERE user_id = $1",
      [user.uid]
    );
    const oppRowRes = await client.query(
      "SELECT opportunity_id, title, benefits, requirements, completed_requirements, application_url, deadline_at FROM reminder_opportunities WHERE opportunity_id = $1 AND user_id = $2",
      [oppId, user.uid]
    );
    if (userRowRes.rows.length === 0 || oppRowRes.rows.length === 0) {
      await client.query("ROLLBACK");
      if (body.opportunity) {
        return sendWithoutDb(body.opportunity);
      }
      return { status: 404, payload: { ok: false, message: "Opportunity not found for reminder." } };
    }
    const userRow = userRowRes.rows[0];
    const oppRow = oppRowRes.rows[0];
    const nextRemRes = await client.query(
      `SELECT id, kind, action_token
       FROM scheduled_reminders
       WHERE opportunity_id = $1
         AND user_id = $2
         AND sent_at IS NULL
         AND cancelled_at IS NULL
       ORDER BY send_at ASC
       LIMIT 1
       FOR UPDATE`,
      [oppId, user.uid]
    );
    const priorRes = await client.query(
      "SELECT COUNT(*)::text AS count FROM scheduled_reminders WHERE opportunity_id = $1 AND sent_at IS NOT NULL",
      [oppId]
    );
    const isFirst = Number(priorRes.rows[0]?.count || "0") === 0;
    let actionToken = nextRemRes.rows[0]?.action_token;
    let targetReminderId = nextRemRes.rows[0]?.id || null;
    if (!actionToken) {
      actionToken = generateToken();
      const adhocId = `${oppId}_test_${Date.now()}`;
      await client.query(
        `INSERT INTO scheduled_reminders
          (id, user_id, opportunity_id, kind, send_at, local_send_date, sent_at, cancelled_at, action_token)
         VALUES ($1, $2, $3, 'day_of', NOW(), $4, NULL, NULL, $5)`,
        [
          adhocId,
          user.uid,
          oppId,
          DateTime4.now().setZone(resolveValidTimezone(userRow.timezone)).toISODate() || "2026-12-16",
          actionToken
        ]
      );
      targetReminderId = adhocId;
    }
    const built = buildReminderEmail({
      firstName: userRow.first_name,
      timezone: userRow.timezone,
      items: [
        {
          opportunityId: oppRow.opportunity_id,
          title: oppRow.title,
          benefits: oppRow.benefits || "",
          requirements: Array.isArray(oppRow.requirements) ? oppRow.requirements : [],
          completedRequirements: Array.isArray(oppRow.completed_requirements) ? oppRow.completed_requirements : [],
          isFirstEmailForOpportunity: isFirst,
          applicationUrl: oppRow.application_url || "",
          deadlineAtIso: oppRow.deadline_at ? oppRow.deadline_at.toISOString() : null,
          actionToken
        }
      ],
      appBaseUrl,
      unsubscribeToken: userRow.unsubscribe_token
    });
    const sendResult = await sendEmailViaGmail({
      to: recipientEmail,
      subject: built.subject,
      html: built.html,
      text: built.text
    });
    if (!sendResult.ok) {
      await client.query("ROLLBACK");
      return {
        status: sendResult.status,
        payload: {
          ok: false,
          isAuthError: sendResult.isAuthError,
          message: sendResult.message
        }
      };
    }
    if (targetReminderId && recipientEmail.toLowerCase() === userRow.email.toLowerCase()) {
      await client.query(
        "UPDATE scheduled_reminders SET sent_at = NOW(), updated_at = NOW() WHERE id = $1",
        [targetReminderId]
      );
    }
    await client.query("COMMIT");
    return {
      status: 200,
      payload: {
        ok: true,
        sentTo: recipientEmail,
        subject: built.subject
      }
    };
  } catch (err) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {
      });
    }
    if (body.opportunity) {
      return sendWithoutDb(body.opportunity);
    }
    const msg = describeRemindersDbError(err);
    return { status: 503, payload: { ok: false, message: msg } };
  } finally {
    client?.release();
  }
}
async function handleAppliedByToken(token, requestOrigin) {
  const appUrl = resolveAppBaseUrl(requestOrigin);
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token)) {
    return {
      status: 400,
      html: buildActionPageHtml({
        title: "Invalid link",
        message: "This reminder link is invalid or incomplete.",
        appUrl
      })
    };
  }
  const { pool: pool2, error: configError } = getRemindersPoolResult();
  if (!pool2) {
    return {
      status: 503,
      html: buildActionPageHtml({
        title: "Reminders unavailable",
        message: configError || "The reminders database is not connected yet.",
        appUrl
      })
    };
  }
  let client = null;
  try {
    await ensureRemindersSchema(pool2);
    client = await pool2.connect();
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT sr.opportunity_id, sr.user_id, o.title
       FROM scheduled_reminders sr
       JOIN reminder_opportunities o ON o.opportunity_id = sr.opportunity_id
       WHERE sr.action_token = $1
       LIMIT 1`,
      [token]
    );
    if (found.rows.length === 0) {
      await client.query("ROLLBACK");
      return {
        status: 404,
        html: buildActionPageHtml({
          title: "Link expired",
          message: "We could not find that reminder anymore \u2014 it may have already been removed.",
          appUrl
        })
      };
    }
    const { opportunity_id, user_id, title } = found.rows[0];
    await client.query(
      `UPDATE reminder_opportunities
       SET status = 'applied', updated_at = NOW()
       WHERE opportunity_id = $1 AND user_id = $2`,
      [opportunity_id, user_id]
    );
    await client.query(
      `UPDATE scheduled_reminders
       SET cancelled_at = NOW(), updated_at = NOW()
       WHERE opportunity_id = $1 AND user_id = $2 AND sent_at IS NULL AND cancelled_at IS NULL`,
      [opportunity_id, user_id]
    );
    await client.query("COMMIT");
    return {
      status: 200,
      html: buildActionPageHtml({
        title: "Marked as applied!",
        message: `Nice work. We stopped all remaining reminders for "${title}".`,
        appUrl
      })
    };
  } catch {
    if (client) {
      await client.query("ROLLBACK").catch(() => {
      });
    }
    return {
      status: 503,
      html: buildActionPageHtml({
        title: "Something went wrong",
        message: "Could not update your reminder right now. Please try again in the app.",
        appUrl
      })
    };
  } finally {
    client?.release();
  }
}
async function handleUnsubscribeByToken(token, requestOrigin) {
  const appUrl = resolveAppBaseUrl(requestOrigin);
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token)) {
    return {
      status: 400,
      html: buildActionPageHtml({
        title: "Invalid unsubscribe link",
        message: "This unsubscribe link is invalid or incomplete.",
        appUrl
      })
    };
  }
  const { pool: pool2, error: configError } = getRemindersPoolResult();
  if (!pool2) {
    return {
      status: 503,
      html: buildActionPageHtml({
        title: "Reminders unavailable",
        message: configError || "The reminders database is not connected yet.",
        appUrl
      })
    };
  }
  let client = null;
  try {
    await ensureRemindersSchema(pool2);
    client = await pool2.connect();
    await client.query("BEGIN");
    const res = await client.query(
      `UPDATE reminder_users
       SET reminders_enabled = FALSE, updated_at = NOW()
       WHERE unsubscribe_token = $1
       RETURNING user_id`,
      [token]
    );
    if (res.rows.length === 0) {
      await client.query("ROLLBACK");
      return {
        status: 404,
        html: buildActionPageHtml({
          title: "Link not found",
          message: "We could not find an account matching this unsubscribe link.",
          appUrl
        })
      };
    }
    await client.query(
      `UPDATE scheduled_reminders
       SET cancelled_at = NOW(), updated_at = NOW()
       WHERE user_id = $1 AND sent_at IS NULL AND cancelled_at IS NULL`,
      [res.rows[0].user_id]
    );
    await client.query("COMMIT");
    return {
      status: 200,
      html: buildActionPageHtml({
        title: "Unsubscribed from reminders",
        message: "We turned off email reminders and cancelled all upcoming ones. You can turn them back on anytime in your Profile.",
        appUrl
      })
    };
  } catch {
    if (client) {
      await client.query("ROLLBACK").catch(() => {
      });
    }
    return {
      status: 503,
      html: buildActionPageHtml({
        title: "Something went wrong",
        message: "Could not update your reminder settings right now. Try again in your Profile.",
        appUrl
      })
    };
  } finally {
    client?.release();
  }
}

// server.ts
function resolveRequestOrigin(req) {
  const host = req.get("host");
  if (!host) return "http://localhost:3000";
  return `${req.protocol}://${host}`;
}
async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3e3;
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: false }));
  app.post("/share", (req, res) => {
    const title = typeof req.body?.title === "string" ? req.body.title : "";
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const url = typeof req.body?.url === "string" ? req.body.url : "";
    const params = new URLSearchParams();
    if (title) params.set("title", title);
    if (text) params.set("text", text);
    if (url) params.set("url", url);
    const qs = params.toString();
    res.redirect(303, qs ? `/tracker?${qs}` : "/tracker");
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.post("/api/extract", async (req, res) => {
    try {
      const body = req.body || {};
      const authHeader = req.headers.authorization;
      const result = await handleExtractRequest(body, authHeader);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[extract] Unhandled route error:", err);
      res.status(500).json({ ok: false, message: "Could not read that post right now." });
    }
  });
  app.post("/api/reminders/sync", async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = token ? await verifyFirebaseUser(token) : null;
      if (!user) {
        res.status(401).json({ ok: false, message: "Sign in required." });
        return;
      }
      const result = await handleSyncReminders(user, req.body || {});
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[reminders/sync] Unhandled route error:", err);
      res.status(200).json({ ok: false, dbConfigured: true, dbReachable: false });
    }
  });
  app.get("/api/reminders/applied-updates", async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = token ? await verifyFirebaseUser(token) : null;
      if (!user) {
        res.status(401).json({ ok: false, message: "Sign in required." });
        return;
      }
      const result = await handleGetAppliedUpdates(user);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[reminders/applied-updates] Unhandled route error:", err);
      res.status(200).json({ ok: false, dbConfigured: true, dbReachable: false, appliedOpportunityIds: [] });
    }
  });
  app.post("/api/reminders/test", async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = token ? await verifyFirebaseUser(token) : null;
      if (!user) {
        res.status(401).json({ ok: false, message: "Sign in required." });
        return;
      }
      const result = await handleSendTestReminder(
        user,
        req.body || {},
        resolveRequestOrigin(req),
        token ?? void 0
      );
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[reminders/test] Unhandled route error:", err);
      res.status(503).json({ ok: false, message: "Could not reach the reminders service right now." });
    }
  });
  app.post("/api/send-reminders", async (req, res) => {
    try {
      const result = await handleSendDueReminders(
        req.header("x-cron-secret"),
        resolveRequestOrigin(req)
      );
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[send-reminders] Unhandled route error:", err);
      res.status(503).json({ ok: false, message: "Could not process due reminders right now." });
    }
  });
  app.get("/api/applied", async (req, res) => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const result = await handleAppliedByToken(token, resolveRequestOrigin(req));
      res.status(result.status).type("html").send(result.html);
    } catch (err) {
      console.error("[applied] Unhandled route error:", err);
      res.status(503).type("text/plain").send("Could not update reminder right now.");
    }
  });
  app.get("/api/unsubscribe", async (req, res) => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const result = await handleUnsubscribeByToken(token, resolveRequestOrigin(req));
      res.status(result.status).type("html").send(result.html);
    } catch (err) {
      console.error("[unsubscribe] Unhandled route error:", err);
      res.status(503).type("text/plain").send("Could not unsubscribe right now.");
    }
  });
  app.get("/api/admin/check", async (req, res) => {
    try {
      const result = await handleCheckAdminAccess(req.headers.authorization);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[admin/check] Unhandled route error:", err);
      res.status(500).json({
        ok: false,
        isAdmin: false,
        reason: "server_error",
        message: "Could not verify admin access right now."
      });
    }
  });
  app.get("/api/admin/dashboard", async (req, res) => {
    try {
      const tz = typeof req.query.tz === "string" ? req.query.tz : void 0;
      const result = await handleGetAdminDashboard(req.headers.authorization, tz);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[admin/dashboard] Unhandled route error:", err);
      res.status(500).json({
        ok: false,
        reason: "server_error",
        message: "Could not load admin dashboard."
      });
    }
  });
  app.patch("/api/admin/feedback/:id", async (req, res) => {
    try {
      const result = await handlePatchAdminFeedback(
        req.headers.authorization,
        req.params.id,
        req.body
      );
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error("[admin/feedback] Unhandled route error:", err);
      res.status(500).json({
        ok: false,
        reason: "server_error",
        message: "Could not update feedback."
      });
    }
  });
  app.use((err, _req, res, next) => {
    if (err?.type === "entity.too.large" || err?.status === 413) {
      res.status(413).json({
        ok: false,
        message: "Your screenshots are too large to upload (over 10 MB total). Remove one or use smaller images.",
        error: err.message || "PayloadTooLargeError: request entity too large",
        model: "gemini-4-hydrogen",
        loggedByServer: false
      });
      return;
    }
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({
        ok: false,
        message: "Could not read the uploaded request.",
        error: err.message || "Invalid JSON body",
        model: "gemini-4-hydrogen",
        loggedByServer: false
      });
      return;
    }
    next(err);
  });
  if (process.env.NODE_ENV === "production") {
    const distDir = path3.resolve(process.cwd(), "dist");
    const indexHtmlPath = path3.join(distDir, "index.html");
    const rawIndexHtml = fs3.existsSync(indexHtmlPath) ? fs3.readFileSync(indexHtmlPath, "utf8") : "";
    app.use(express.static(distDir, { index: false }));
    app.get("*", (req, res) => {
      if (!rawIndexHtml) {
        res.sendFile(indexHtmlPath);
        return;
      }
      const configuredBase = process.env.APP_URL?.trim().replace(/\/+$/, "");
      const origin = configuredBase || resolveRequestOrigin(req);
      const html = rawIndexHtml.replace(
        '<meta property="og:url" content="/" />',
        `<meta property="og:url" content="${origin}/" />`
      ).replace(
        '<meta property="og:image" content="/og-image.png" />',
        `<meta property="og:image" content="${origin}/og-image.png" />`
      ).replace(
        '<meta name="twitter:image" content="/og-image.png" />',
        `<meta name="twitter:image" content="${origin}/og-image.png" />`
      );
      res.type("html").send(html);
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(port, "0.0.0.0", () => {
    console.log(`Oya Apply server listening on http://0.0.0.0:${port}`);
  });
}
startServer();

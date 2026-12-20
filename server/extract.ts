import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { DateTime } from 'luxon';
import {
  buildDeadlineUtcIso,
  normalizeEligibilityAndSkills,
  resolveValidTimezone,
} from '../src/lib/deadline.ts';
import { classifyExtractionError } from './extractErrors.ts';
import {
  executeExtractionWithFallback,
  formatExtractionLogModel,
  GEMINI_MODEL,
  getGroqTextModelFallback,
  isJsonModeUnsupportedError,
  resolveGroqTextModel,
  resolvePreferredProviderForInput,
  type AiProvider,
} from './extractValidation.ts';
import type {
  ExtractApiResponse,
  ExtractionResult,
  OpportunityCategory,
  SourceType,
} from '../src/types.ts';

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

const GROQ_SCHEMA_GUIDE = `Return ONLY a JSON object matching this exact schema (no markdown fences, no extra text):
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

let cachedAi: GoogleGenAI | null = null;
let cachedAiKey: string | null = null;
function getAiClient(apiKey: string): GoogleGenAI {
  if (!cachedAi || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

function logExtractionEvent(info: {
  event: string;
  inputType: SourceType;
  preferredProvider: AiProvider;
  provider: AiProvider;
  model: string;
  fallbackUsed?: boolean;
  ok: boolean;
  status?: number | null;
  attempt?: number;
  kind?: string;
  method?: 'direct' | 'reader' | 'none';
  textLength?: number;
  directStatus?: number | null;
  directLength?: number;
  readerStatus?: number | null;
  readerLength?: number;
}): void {
  console.info('[extract]', info);
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

let cachedFbConfig: FirebaseAppletConfig | null = null;
function getFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedFbConfig) return cachedFbConfig;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    cachedFbConfig = JSON.parse(raw) as FirebaseAppletConfig;
    return cachedFbConfig;
  } catch {
    return null;
  }
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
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

function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

const CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function isBotCheckPage(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('just a moment') ||
    lower.includes('checking your browser') ||
    lower.includes('captcha') ||
    lower.includes('access denied')
  );
}

export interface LinkFetchResult {
  ok: boolean;
  text?: string;
  error?: string;
  method: 'direct' | 'reader' | 'none';
  status: number | null;
  textLength: number;
  directStatus: number | null;
  directLength: number;
  readerStatus: number | null;
  readerLength: number;
}

export async function fetchLinkText(rawUrl: string): Promise<LinkFetchResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      ok: false,
      error: 'Invalid URL format.',
      method: 'none',
      status: null,
      textLength: 0,
      directStatus: null,
      directLength: 0,
      readerStatus: null,
      readerLength: 0,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Only http and https links are supported.',
      method: 'none',
      status: null,
      textLength: 0,
      directStatus: null,
      directLength: 0,
      readerStatus: null,
      readerLength: 0,
    };
  }

  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'That URL cannot be fetched.',
      method: 'none',
      status: null,
      textLength: 0,
      directStatus: null,
      directLength: 0,
      readerStatus: null,
      readerLength: 0,
    };
  }

  const targetUrl = parsed.toString();
  let directStatus: number | null = null;
  let directLength = 0;
  let directReason = '';

  const directController = new AbortController();
  const directTimeout = setTimeout(() => directController.abort(), 8000);
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: directController.signal,
      headers: {
        'User-Agent': CHROME_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-NG,en;q=0.9',
      },
    });
    directStatus = res.status;
    if (res.status !== 200) {
      directReason = `Direct fetch returned status ${res.status}.`;
    } else {
      const contentType = res.headers.get('content-type') || '';
      const rawBody = await res.text();
      const cleaned = contentType.includes('text/plain') ? rawBody.trim() : htmlToPlainText(rawBody);
      directLength = cleaned.length;
      if (cleaned.length < 300) {
        directReason = `Direct page text too short (${cleaned.length} chars).`;
      } else if (isBotCheckPage(cleaned)) {
        directReason = 'Direct fetch hit a bot-check page.';
      } else {
        return {
          ok: true,
          text: cleaned.slice(0, 14000),
          method: 'direct',
          status: directStatus,
          textLength: directLength,
          directStatus,
          directLength,
          readerStatus: null,
          readerLength: 0,
        };
      }
    }
  } catch (err) {
    directReason = err instanceof Error ? err.message : 'Direct fetch failed.';
  } finally {
    clearTimeout(directTimeout);
  }

  // Fallback to reader service for non-200, short, bot-check, or failed direct fetches
  let readerStatus: number | null = null;
  let readerLength = 0;
  let readerReason = '';

  const readerController = new AbortController();
  const readerTimeout = setTimeout(() => readerController.abort(), 15000);
  try {
    const readerUrl = `https://r.jina.ai/${targetUrl}`;
    const res = await fetch(readerUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: readerController.signal,
      headers: {
        'User-Agent': CHROME_USER_AGENT,
        Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.8',
        'Accept-Language': 'en-NG,en;q=0.9',
      },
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
        readerReason = 'Reader returned a bot-check page.';
      } else {
        return {
          ok: true,
          text: readerText.slice(0, 14000),
          method: 'reader',
          status: readerStatus,
          textLength: readerLength,
          directStatus,
          directLength,
          readerStatus,
          readerLength,
        };
      }
    }
  } catch (err) {
    readerReason = err instanceof Error ? err.message : 'Reader fetch failed.';
  } finally {
    clearTimeout(readerTimeout);
  }

  return {
    ok: false,
    error: `direct=${directStatus ?? 'err'}(${directLength}) ${directReason} | reader=${readerStatus ?? 'err'}(${readerLength}) ${readerReason}`,
    method: 'none',
    status: readerStatus ?? directStatus,
    textLength: readerLength || directLength,
    directStatus,
    directLength,
    readerStatus,
    readerLength,
  };
}

const extractionResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isOpportunity: {
      type: Type.BOOLEAN,
      description: 'True only if the input describes a scholarship, internship, job, grant, fellowship, or student/career opportunity.',
    },
    title: {
      type: Type.STRING,
      description: 'Clear, clean title of the opportunity without asterisks or emojis.',
    },
    category: {
      type: Type.STRING,
      enum: ['scholarship', 'internship', 'job', 'grant', 'fellowship', 'other'],
    },
    organisation: {
      type: Type.STRING,
      nullable: true,
      description: 'Organising body or sponsor name if stated, otherwise null.',
    },
    deadline: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          nullable: true,
          description: 'Deadline date in YYYY-MM-DD copied/resolved from input, or null if rolling/none/unknown.',
        },
        time: {
          type: Type.STRING,
          nullable: true,
          description: 'Deadline time in 24h HH:mm ONLY if explicitly given in the input, otherwise null.',
        },
        timezone: {
          type: Type.STRING,
          nullable: true,
          description: 'IANA timezone ONLY if explicitly stated in the input (e.g. Africa/Lagos, UTC), otherwise null.',
        },
        sourceText: {
          type: Type.STRING,
          nullable: true,
          description: 'Exact phrase or sentence from the input where the deadline came from.',
        },
        confidence: {
          type: Type.STRING,
          enum: ['high', 'low', 'none'],
        },
        reason: {
          type: Type.STRING,
          nullable: true,
          description: 'Short plain-English explanation of how the deadline was read or why confidence is low/none.',
        },
      },
      required: ['confidence'],
    },
    opensOn: {
      type: Type.STRING,
      nullable: true,
      description: 'Opening date if mentioned, otherwise null.',
    },
    otherDates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          date: { type: Type.STRING },
        },
        required: ['label', 'date'],
      },
    },
    benefits: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Concise list of benefits/awards (tuition, stipend, mentorship, salary).',
    },
    eligibility: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'ONLY true eligibility rules (MAXIMUM 6 items): location/nationality, education level or year, field of study, years of experience, grades/CGPA, age (or gender if explicitly restricted). Merge related location rules into ONE item (e.g. "Location: LATAM, Africa or Eastern Europe"). NEVER put technical skills/tools, working-hours overlap, soft skills, documents, essays, forms, fees, or interviews here.',
    },
    skills: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'For jobs and internships ONLY: short list of wanted technical skills, languages, frameworks, APIs, databases, cloud, or tools (e.g. ["Python", "REST APIs", "PostgreSQL", "Rust"]). Return [] for scholarships, grants, fellowships, or if none are listed.',
    },
    requirements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'ONLY things the applicant must prepare or submit ("What you need"): return ONE separate array item per document, essay, form, fee, or interview (e.g. ["CV", "Academic transcript", "Passport photo", "Recommendation letter (2)", "Essay: 500 words on leadership"]). NEVER combine multiple items into one comma-separated string. NEVER put eligibility rules or skills here. When an item has details (topic, word limit, format, fee amount), format it as "Item: short detail". Return [] if the post lists none.',
    },
    applicationUrl: {
      type: Type.STRING,
      nullable: true,
      description: 'Application URL copied from input if present, otherwise null.',
    },
    missing: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Names of important missing details (e.g. deadline, deadline_time, applicationUrl, benefits).',
    },
  },
  required: [
    'isOpportunity',
    'title',
    'category',
    'deadline',
    'otherDates',
    'benefits',
    'eligibility',
    'skills',
    'requirements',
    'missing',
  ],
};

async function verifyFirebaseUserId(idToken: string): Promise<string | null> {
  const cfg = getFirebaseConfig();
  if (!cfg || !cfg.apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: Array<{ localId?: string }> };
    return data.users?.[0]?.localId ?? null;
  } catch {
    return null;
  }
}

async function writeExtractionLogViaRest(params: {
  idToken: string;
  userId: string;
  inputType: SourceType;
  model: string;
  rawResponse: string;
  rawInput?: string | null;
  durationMs?: number | null;
  error: string | null;
}): Promise<boolean> {
  const cfg = getFirebaseConfig();
  if (!cfg) return false;
  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const docPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/extractionLogs/${logId}`;
  const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:commit`;

  const fields: Record<string, unknown> = {
    userId: { stringValue: params.userId },
    inputType: { stringValue: params.inputType },
    model: { stringValue: params.model.slice(0, 100) },
    rawResponse: { stringValue: params.rawResponse.slice(0, 19000) },
    error: params.error ? { stringValue: params.error.slice(0, 1900) } : { nullValue: null },
  };
  if (typeof params.rawInput === 'string') {
    fields.rawInput = { stringValue: params.rawInput.slice(0, 14500) };
  }
  if (typeof params.durationMs === 'number' && Number.isFinite(params.durationMs) && params.durationMs >= 0) {
    fields.durationMs = { integerValue: String(Math.min(600000, Math.round(params.durationMs))) };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docPath,
              fields,
            },
            updateTransforms: [
              {
                fieldPath: 'createdAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ExtractRequestBody {
  inputType: SourceType;
  text?: string;
  url?: string;
  images?: Array<{ mimeType: string; data: string }>;
  todayDate?: string;
  userTimezone?: string;
}

export async function handleExtractRequest(
  body: ExtractRequestBody,
  authHeader?: string
): Promise<{ status: number; payload: ExtractApiResponse }> {
  const startedAt = Date.now();
  const inputType: SourceType =
    body.inputType === 'link' || body.inputType === 'screenshot' ? body.inputType : 'text';
  const userTimezone = resolveValidTimezone(body.userTimezone, 'Africa/Lagos');
  const todayDate =
    body.todayDate && /^\d{4}-\d{2}-\d{2}$/.test(body.todayDate)
      ? body.todayDate
      : DateTime.now().setZone(userTimezone).toISODate() || '2026-12-14';

  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const verifiedUid = bearerToken ? await verifyFirebaseUserId(bearerToken) : null;

  const preferredProvider = resolvePreferredProviderForInput(inputType, process.env.AI_PROVIDER);
  const groqApiKey = (process.env.GROQ_API_KEY || '').trim();
  const geminiApiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqModel = resolveGroqTextModel(process.env.GROQ_TEXT_MODEL);
  const groqFallbackModel = getGroqTextModelFallback(groqModel);
  const initialProvider: AiProvider =
    preferredProvider === 'groq' && !groqApiKey && geminiApiKey ? 'gemini' : preferredProvider;
  const initialModel = initialProvider === 'groq' ? groqModel : GEMINI_MODEL;
  const initialLogModel = formatExtractionLogModel(initialProvider, initialModel);

  let textContent = (body.text || '').trim();
  const images = Array.isArray(body.images) ? body.images.slice(0, 3) : [];
  const rawInputSummary =
    inputType === 'link'
      ? (body.url || '').trim().slice(0, 14500)
      : inputType === 'screenshot'
        ? `Screenshots (${images.length} image${images.length === 1 ? '' : 's'})`
        : (body.text || '').trim().slice(0, 14500);

  let linkFetchMeta: string | null = null;
  if (inputType === 'link') {
    const urlStr = (body.url || '').trim();
    if (!urlStr) {
      return {
        status: 400,
        payload: { ok: false, fallbackToText: true, message: 'Please enter a link to read.' },
      };
    }
    const fetched = await fetchLinkText(urlStr);
    linkFetchMeta = `${fetched.method}:${fetched.status ?? 'err'}:${fetched.textLength}`;
    logExtractionEvent({
      event: fetched.ok ? 'link_fetch' : 'link_fetch_failed',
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
      readerLength: fetched.readerLength,
    });
    if (!fetched.ok || !fetched.text) {
      const durationMs = Math.max(0, Date.now() - startedAt);
      if (bearerToken && verifiedUid) {
        await writeExtractionLogViaRest({
          idToken: bearerToken,
          userId: verifiedUid,
          inputType,
          model: `${initialLogModel}|${linkFetchMeta}`.slice(0, 100),
          rawResponse: '',
          rawInput: rawInputSummary,
          durationMs,
          error: fetched.error || 'Link fetch failed or too short.',
        });
      }
      return {
        status: 200,
        payload: {
          ok: false,
          fallbackToText: true,
          message:
            "We couldn't read enough text from that link. Please copy the post and paste it in the Text tab.",
          provider: initialProvider,
          model: initialLogModel,
          rawResponse: '',
          durationMs,
        },
      };
    }
    textContent = `Source URL: ${urlStr}\n\n${fetched.text}`;
  }

  if (inputType === 'text' && textContent.length < 15) {
    return {
      status: 400,
      payload: {
        ok: false,
        message: 'Paste a longer message or post so we can read the details.',
      },
    };
  }

  if (inputType === 'screenshot') {
    if (images.length === 0) {
      return {
        status: 400,
        payload: {
          ok: false,
          message: 'Add at least 1 screenshot image (up to 3) before reading.',
          error: 'No screenshot images attached',
          provider: initialProvider,
          model: initialLogModel,
        },
      };
    }

    const totalBase64Bytes = images.reduce(
      (sum, img) => sum + (typeof img?.data === 'string' ? img.data.length : 0),
      0
    );
    if (totalBase64Bytes > 10 * 1024 * 1024) {
      const errMsg = 'Total screenshot payload exceeds 10 MB limit';
      logExtractionEvent({
        event: 'payload_too_large',
        inputType,
        preferredProvider,
        provider: initialProvider,
        model: initialModel,
        ok: false,
        status: 413,
      });
      const durationMs = Math.max(0, Date.now() - startedAt);
      let loggedByServer = false;
      if (bearerToken && verifiedUid) {
        loggedByServer = await writeExtractionLogViaRest({
          idToken: bearerToken,
          userId: verifiedUid,
          inputType,
          model: initialLogModel,
          rawResponse: '',
          rawInput: rawInputSummary,
          durationMs,
          error: errMsg,
        });
      }
      return {
        status: 413,
        payload: {
          ok: false,
          message: 'Your screenshots are too large (over 10 MB). Remove one or try smaller images.',
          error: errMsg,
          provider: initialProvider,
          model: initialLogModel,
          durationMs,
          loggedByServer,
        },
      };
    }
  }

  if (preferredProvider === 'groq' && !groqApiKey && !geminiApiKey) {
    const errMsg = 'GROQ_API_KEY is not configured on the server.';
    const durationMs = Math.max(0, Date.now() - startedAt);
    logExtractionEvent({
      event: 'missing_key',
      inputType,
      preferredProvider,
      provider: 'groq',
      model: groqModel,
      ok: false,
      status: 500,
    });
    let loggedByServer = false;
    if (bearerToken && verifiedUid) {
      loggedByServer = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: formatExtractionLogModel('groq', groqModel),
        rawResponse: '',
        rawInput: rawInputSummary,
        durationMs,
        error: errMsg,
      });
    }
    return {
      status: 500,
      payload: {
        ok: false,
        message: 'GROQ_API_KEY is not configured on the server.',
        error: errMsg,
        provider: 'groq',
        model: formatExtractionLogModel('groq', groqModel),
        durationMs,
        loggedByServer,
      },
    };
  }

  if (preferredProvider === 'gemini' && !geminiApiKey) {
    const errMsg =
      inputType === 'screenshot'
        ? 'GEMINI_API_KEY is not configured on the server (required for screenshot reading).'
        : 'GEMINI_API_KEY is not configured on the server.';
    const durationMs = Math.max(0, Date.now() - startedAt);
    logExtractionEvent({
      event: 'missing_key',
      inputType,
      preferredProvider,
      provider: 'gemini',
      model: GEMINI_MODEL,
      ok: false,
      status: 500,
    });
    let loggedByServer = false;
    if (bearerToken && verifiedUid) {
      loggedByServer = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: formatExtractionLogModel('gemini', GEMINI_MODEL),
        rawResponse: '',
        rawInput: rawInputSummary,
        durationMs,
        error: errMsg,
      });
    }
    return {
      status: 500,
      payload: {
        ok: false,
        message: errMsg,
        error: errMsg,
        provider: 'gemini',
        model: formatExtractionLogModel('gemini', GEMINI_MODEL),
        durationMs,
        loggedByServer,
      },
    };
  }

  const systemInstruction = [
    'You extract structured student opportunity details (scholarships, internships, jobs, grants, fellowships) from WhatsApp posts, web pages, or screenshots.',
    `Today's date is ${todayDate} in user timezone ${userTimezone}.`,
    'CRITICAL RULES:',
    '1. Copy dates ONLY from the input and NEVER invent anything. If a field is not stated in the input, use null and list the missing field name in missing[].',
    '2. The deadline is strictly the LAST day to apply. Opening dates go in opensOn, and interview/results dates go in otherDates[] (do not repeat opensOn inside otherDates[]) — NEVER put an opening date as the deadline.',
    '3. Set deadline.confidence to "low" if: the deadline is an extension, the year is missing, the time of day is missing, or the date is relative (e.g. "this Friday", "next week"). Put a short, plain-English explanation in deadline.reason (for example: "The post gives a date but no time, so we used the end of the day.").',
    '4. If the opportunity is rolling or has no deadline stated, set deadline.date = null, deadline.time = null, and deadline.confidence = "none".',
    '5. If the input is NOT an opportunity (e.g. random chat, meme, receipt, news unrelated to applying), set isOpportunity = false.',
    '6. Format title in natural Title Case (no ALL CAPS shouting, no markdown asterisks, no emojis). Keep benefits concise and faithful to the input.',
    '7. STRICTLY separate eligibility[] ("Can you apply?"), skills[] ("Skills they want"), and requirements[] ("What you need"):',
    '   - eligibility[] holds ONLY true eligibility rules (MAX 6 items): location/nationality, education level or year, field of study, years of experience, grades/CGPA, age (or gender if restricted). Merge related location rules into ONE item (e.g. "Location: LATAM, Africa or Eastern Europe"). Do NOT include working-hours/timezone overlap, soft skills, or tech skills/tools.',
    '   - skills[] (ONLY for category "job" or "internship") holds concise names of wanted technical skills and tools (e.g. "Python", "APIs", "PostgreSQL", "Rust", "HubSpot", "AWS"). Set skills[] to [] for non-job categories.',
    '   - requirements[] holds ONLY items the applicant must prepare or submit: documents (CV, transcript, ID, passport, admission letter, recommendation letters, photos), essays (include topic, word limit, and format if stated), forms, fees, interviews.',
    '   - Put EACH document, essay, form, fee, or interview as its own separate array item (e.g. "CV", "Academic transcript", "Passport photo", "Recommendation letter (2)") — NEVER join multiple items with commas inside one string. When an item has extra details (e.g. essay topic, word limit, format), write "Item: short detail" (e.g. "Essay: 500 words on leadership").',
    '   - NEVER put eligibility rules or skills inside requirements[]. If the post does not mention any documents, essays, forms, fees, or interviews to submit, set requirements[] to an empty array [].',
  ].join('\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  for (const img of images) {
    if (img?.data && img?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      });
    }
  }
  if (inputType === 'screenshot' && parts.length === 0) {
    const errMsg = 'Could not read the uploaded image data.';
    let loggedByServer = false;
    if (bearerToken && verifiedUid) {
      loggedByServer = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: initialLogModel,
        rawResponse: '',
        error: errMsg,
      });
    }
    return {
      status: 400,
      payload: {
        ok: false,
        message: 'Could not read the image. Try selecting a PNG, JPG, or WebP screenshot again.',
        error: errMsg,
        provider: initialProvider,
        model: initialLogModel,
        loggedByServer,
      },
    };
  }
  parts.push({
    text: textContent
      ? `Extract the opportunity details from this input:\n\n${textContent}`
      : 'Extract the opportunity details from the attached screenshot(s).',
  });

  const callGroq = async (model: string, correctionHint?: string): Promise<string> => {
    const userPrompt = `Extract the opportunity details from this input:\n\n${textContent}`;

    const sendGroqRequest = async (useJsonMode: boolean): Promise<string> => {
      const systemContent = useJsonMode
        ? `${systemInstruction}\n\n${GROQ_SCHEMA_GUIDE}`
        : `${systemInstruction}\n\n${GROQ_SCHEMA_GUIDE}\n\nIMPORTANT: Return ONLY a raw valid JSON object with no markdown fences, no commentary, and no surrounding text.`;

      const messages: Array<{ role: string; content: string }> = [
        { role: 'system', content: systemContent },
        { role: 'user', content: userPrompt },
      ];
      if (correctionHint) {
        messages.push({ role: 'user', content: correctionHint });
      }

      const requestBody: Record<string, unknown> = {
        model,
        temperature: 0,
        messages,
      };
      if (useJsonMode) {
        requestBody.response_format = { type: 'json_object' };
      }

      const res = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqApiKey}`,
        },
        body: JSON.stringify(requestBody),
      });

      const data = (await res.json().catch(() => null)) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        const msg = data?.error?.message || `Groq API error (HTTP ${res.status})`;
        const err = new Error(msg) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      return String(data?.choices?.[0]?.message?.content ?? '').trim();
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

  const callGemini = async (model: string, correctionHint?: string): Promise<string> => {
    const ai = getAiClient(geminiApiKey);
    const requestParts = correctionHint ? [...parts, { text: correctionHint }] : parts;
    const response = await ai.models.generateContent({
      model,
      contents: { parts: requestParts },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: extractionResponseSchema,
      },
    });
    return (response.text ?? '').trim();
  };

  const result = await executeExtractionWithFallback({
    preferredProvider,
    hasGroqKey: Boolean(groqApiKey),
    hasGeminiKey: Boolean(geminiApiKey),
    groqModel,
    groqFallbackModel,
    geminiModel: GEMINI_MODEL,
    callProvider: (provider, model, correctionHint) =>
      provider === 'groq'
        ? callGroq(model, correctionHint)
        : callGemini(model, correctionHint),
    onAttempt: (info) =>
      logExtractionEvent({
        event: 'attempt',
        inputType,
        preferredProvider,
        provider: info.provider,
        model: info.model,
        attempt: info.attempt,
        fallbackUsed: info.fallbackUsed,
        ok: info.ok,
        status: info.status,
        kind: info.kind,
      }),
  });

  const logModel = formatExtractionLogModel(result.provider, result.model);

  if (!result.ok) {
    const classified =
      result.kind === 'schema'
        ? {
            status: 502,
            userMessage:
              "We couldn't read the opportunity details in the expected format after retrying. Please try again or paste the text directly.",
            logError: `Schema validation failed: ${result.schemaError || 'invalid output'}`.slice(
              0,
              1900
            ),
          }
        : classifyExtractionError(result.error);

    const durationMs = Math.max(0, Date.now() - startedAt);
    let loggedByServer = false;
    if (bearerToken && verifiedUid) {
      loggedByServer = await writeExtractionLogViaRest({
        idToken: bearerToken,
        userId: verifiedUid,
        inputType,
        model: linkFetchMeta ? `${logModel}|${linkFetchMeta}`.slice(0, 100) : logModel,
        rawResponse: result.rawResponse,
        rawInput: rawInputSummary,
        durationMs,
        error: classified.logError,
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
        rawResponse: result.rawResponse.slice(0, 19000),
        durationMs,
        loggedByServer,
      },
    };
  }

  const parsed = result.value;
  const rawResponse = result.rawResponse;

  const validCategories: OpportunityCategory[] = [
    'scholarship',
    'internship',
    'job',
    'grant',
    'fellowship',
    'other',
  ];
  const normalizedCategory: OpportunityCategory = validCategories.includes(parsed.category)
    ? parsed.category
    : 'other';

  const dl = parsed.deadline;
  const built = buildDeadlineUtcIso({
    date: dl.date,
    time: dl.time,
    timezone: dl.timezone,
    userTimezone,
  });

  // Enforce confidence rules server-side as a strict safeguard
  let finalConfidence = dl.confidence || 'none';
  let finalReason = dl.reason || null;
  if (!built.deadlineAtIso) {
    finalConfidence = 'none';
    if (!finalReason) {
      finalReason = 'No closing date was found in the post.';
    }
  } else if (built.defaultedTime && finalConfidence === 'high') {
    finalConfidence = 'low';
    if (!finalReason) {
      finalReason = 'The post gives a date but no time, so we used the end of the day.';
    }
  }

  const separated = normalizeEligibilityAndSkills({
    category: normalizedCategory,
    eligibility: Array.isArray(parsed.eligibility) ? parsed.eligibility.map((e) => String(e)) : [],
    skills: Array.isArray(parsed.skills) ? parsed.skills.map((s) => String(s)) : [],
    requirements: Array.isArray(parsed.requirements) ? parsed.requirements.map((r) => String(r)) : [],
  });

  const normalized: ExtractionResult = {
    isOpportunity: Boolean(parsed.isOpportunity),
    title: (parsed.title || 'Untitled opportunity').trim().slice(0, 200),
    category: normalizedCategory,
    organisation: parsed.organisation ? parsed.organisation.trim().slice(0, 200) : null,
    deadline: {
      date: dl.date || null,
      time: dl.time || null,
      timezone: dl.timezone || null,
      sourceText: dl.sourceText ? dl.sourceText.trim().slice(0, 500) : null,
      confidence: finalConfidence,
      reason: finalReason,
    },
    opensOn: parsed.opensOn || null,
    otherDates: Array.isArray(parsed.otherDates) ? parsed.otherDates.slice(0, 10) : [],
    benefits: Array.isArray(parsed.benefits)
      ? parsed.benefits.map((b) => String(b).trim()).filter(Boolean).slice(0, 10)
      : [],
    eligibility: separated.eligibility,
    skills: separated.skills,
    requirements: separated.requirements.slice(0, 20),
    applicationUrl:
      parsed.applicationUrl || (inputType === 'link' && body.url ? body.url.trim() : null),
    missing: Array.isArray(parsed.missing) ? parsed.missing.map(String) : [],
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
      error: null,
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
      rawResponse: rawResponse.slice(0, 19000),
      durationMs,
      loggedByServer,
    },
  };
}

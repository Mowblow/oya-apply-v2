import {
  formatDeadlineFull,
  formatTimeLeftForSubject,
  resolveValidTimezone,
} from '../src/lib/deadline.ts';

export interface EmailOpportunityItem {
  opportunityId: string;
  title: string;
  benefits: string;
  requirements: string[];
  completedRequirements: string[];
  isFirstEmailForOpportunity: boolean;
  applicationUrl: string;
  deadlineAtIso: string | null;
  actionToken: string;
}

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function selectRequirementsForEmail(
  requirements: string[],
  completedRequirements: string[],
  isFirstEmail: boolean
): string[] {
  const cleaned = requirements.map((r) => r.trim()).filter(Boolean);
  if (isFirstEmail) {
    return cleaned;
  }
  const doneSet = new Set(completedRequirements.map((r) => r.trim()));
  return cleaned.filter((r) => !doneSet.has(r));
}

export function buildReminderEmail(params: {
  firstName: string;
  timezone: string;
  items: EmailOpportunityItem[];
  appBaseUrl: string;
  unsubscribeToken: string;
  nowIso?: string;
}): { subject: string; html: string; text: string } {
  const firstName = (params.firstName || 'Friend').trim() || 'Friend';
  const tz = resolveValidTimezone(params.timezone, 'Africa/Lagos');
  const baseUrl = params.appBaseUrl.replace(/\/+$/, '');

  // Items are already sorted soonest deadline first
  const soonest = params.items[0];
  const timeLeft = formatTimeLeftForSubject(soonest.deadlineAtIso, tz, params.nowIso);
  const subject =
    params.items.length === 1
      ? `${firstName}, ${soonest.title} closes in ${timeLeft}`
      : `${firstName}, ${soonest.title} closes in ${timeLeft} (+${params.items.length - 1} more)`;

  const unsubscribeUrl = `${baseUrl}/api/unsubscribe?token=${encodeURIComponent(params.unsubscribeToken)}`;

  const cardsHtml = params.items
    .map((item) => {
      const closingExact = item.deadlineAtIso
        ? formatDeadlineFull(item.deadlineAtIso, tz)
        : 'No fixed deadline';
      const benefitLine = item.benefits.trim() || 'See the official post for full benefits.';
      const checklist = selectRequirementsForEmail(
        item.requirements,
        item.completedRequirements,
        item.isFirstEmailForOpportunity
      );
      const applyHref = sanitizeHttpUrl(item.applicationUrl) || baseUrl;
      const appliedHref = `${baseUrl}/api/applied?token=${encodeURIComponent(item.actionToken)}`;

      let checklistHtml = '';
      if (item.requirements.length > 0) {
        const heading = item.isFirstEmailForOpportunity
          ? 'What you need'
          : 'Still left on your checklist';
        if (checklist.length > 0) {
          const rows = checklist
            .map((req) => `<li style="margin:4px 0;color:#4e5a6a;">${escapeHtml(req)}</li>`)
            .join('');
          checklistHtml = `
            <p style="margin:14px 0 6px 0;font-weight:700;color:#17253a;">${escapeHtml(heading)}</p>
            <ul style="margin:0 0 14px 18px;padding:0;">${rows}</ul>
          `;
        } else {
          checklistHtml = `
            <p style="margin:14px 0;color:#2b6e26;font-weight:700;">All checklist items ticked off — ready to submit!</p>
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
    })
    .join('');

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
    const closingExact = item.deadlineAtIso
      ? formatDeadlineFull(item.deadlineAtIso, tz)
      : 'No fixed deadline';
    const benefitLine = item.benefits.trim() || 'See official post for details.';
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
      `What you get: ${benefitLine}`,
    ];
    if (checklist.length > 0) {
      lines.push(item.isFirstEmailForOpportunity ? 'What you need:' : 'Still unticked:');
      for (const req of checklist) lines.push(`- ${req}`);
    }
    lines.push(`Open the application: ${applyHref}`);
    lines.push(`I've already applied, stop reminding me: ${appliedHref}`);
    return lines.join('\n');
  });

  const text = [
    `Hi ${firstName},`,
    '',
    'Quick nudge from Oya Apply so this deadline does not slip past you.',
    '',
    textParts.join('\n\n---\n\n'),
    '',
    `Unsubscribe: ${unsubscribeUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildActionPageHtml(params: {
  title: string;
  message: string;
  appUrl: string;
}): string {
  const safeAppUrl = sanitizeHttpUrl(params.appUrl) || '/';
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(params.title)} — Oya Apply</title>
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

import nodemailer, { type Transporter } from 'nodemailer';

export interface GmailSmtpConfig {
  user: string;
  appPassword: string;
  from: string;
}

export interface SendMailResult {
  ok: true;
  messageId?: string;
}

export interface SendMailFailure {
  ok: false;
  status: number;
  isAuthError: boolean;
  message: string;
}

let cachedTransport: Transporter | null = null;
let cachedTransportKey: string | null = null;

export function getGmailSmtpConfig(env: NodeJS.ProcessEnv = process.env): GmailSmtpConfig | null {
  const user = (env.GMAIL_USER || '').trim();
  const appPassword = (env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!user || !appPassword) return null;
  return {
    user,
    appPassword,
    from: `Oya Apply <${user}>`,
  };
}

export function getMissingGmailConfigMessage(env: NodeJS.ProcessEnv = process.env): string {
  const missing: string[] = [];
  if (!(env.GMAIL_USER || '').trim()) missing.push('GMAIL_USER');
  if (!(env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '')) missing.push('GMAIL_APP_PASSWORD');
  if (missing.length === 0) return '';
  return `Gmail email sending is not set up yet — add ${missing.join(' and ')} in Secrets.`;
}

export function isValidRecipientEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 200) return false;
  if (/[\r\n]/.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function describeGmailSmtpError(err: unknown): {
  status: number;
  isAuthError: boolean;
  message: string;
} {
  const anyErr = (err && typeof err === 'object' ? err : {}) as {
    code?: string;
    responseCode?: number;
    response?: string;
    message?: string;
  };
  const code = String(anyErr.code || '').toUpperCase();
  const responseCode = Number(anyErr.responseCode || 0);
  const rawText = [anyErr.response, anyErr.message].filter(Boolean).join(' ');
  const lower = rawText.toLowerCase();

  if (
    code === 'EAUTH' ||
    responseCode === 535 ||
    responseCode === 534 ||
    lower.includes('invalid login') ||
    lower.includes('username and password not accepted') ||
    lower.includes('badcredentials') ||
    lower.includes('application-specific password') ||
    lower.includes('authentication failed')
  ) {
    return {
      status: 502,
      isAuthError: true,
      message:
        'Gmail rejected the login. Check that GMAIL_USER is the full Gmail address and GMAIL_APP_PASSWORD is a 16-character Google App Password (with 2-Step Verification enabled), not your normal Gmail password.',
    };
  }

  if (
    code === 'EENVELOPE' ||
    responseCode === 550 ||
    responseCode === 553 ||
    lower.includes('recipient address rejected')
  ) {
    return {
      status: 400,
      isAuthError: false,
      message: 'Gmail rejected the recipient email address. Double-check the address and try again.',
    };
  }

  if (
    code === 'ETIMEDOUT' ||
    code === 'ECONNECTION' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ESOCKET' ||
    lower.includes('timed out') ||
    lower.includes('connection closed')
  ) {
    return {
      status: 502,
      isAuthError: false,
      message: 'Could not connect to Gmail SMTP (smtp.gmail.com:465). Please try again in a moment.',
    };
  }

  return {
    status: 502,
    isAuthError: false,
    message: 'Gmail could not send this email right now. Double-check GMAIL_USER and GMAIL_APP_PASSWORD in Secrets.',
  };
}

function getGmailTransporter(config: GmailSmtpConfig): Transporter {
  const key = `${config.user}\0${config.appPassword}`;
  if (!cachedTransport || cachedTransportKey !== key) {
    if (cachedTransport) {
      cachedTransport.close();
    }
    cachedTransport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: config.user,
        pass: config.appPassword,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    cachedTransportKey = key;
  }
  return cachedTransport;
}

export async function sendEmailViaGmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendMailResult | SendMailFailure> {
  const config = getGmailSmtpConfig();
  if (!config) {
    return {
      ok: false,
      status: 503,
      isAuthError: false,
      message: getMissingGmailConfigMessage(),
    };
  }

  const recipient = params.to.trim();
  if (!isValidRecipientEmail(recipient)) {
    return {
      ok: false,
      status: 400,
      isAuthError: false,
      message: 'Please enter a valid recipient email address.',
    };
  }

  const cleanSubject = params.subject.replace(/[\r\n]+/g, ' ').trim();
  const transporter = getGmailTransporter(config);

  try {
    const info = await transporter.sendMail({
      from: config.from,
      to: recipient,
      subject: cleanSubject,
      html: params.html,
      text: params.text,
    });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    const described = describeGmailSmtpError(err);
    return {
      ok: false,
      status: described.status,
      isAuthError: described.isAuthError,
      message: described.message,
    };
  }
}

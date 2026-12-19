export interface ClassifiedExtractionError {
  status: number;
  userMessage: string;
  logError: string;
}

export function classifyExtractionError(err: unknown): ClassifiedExtractionError {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unknown extraction error';

  const statusFromErr =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : null;

  const lower = rawMessage.toLowerCase();

  if (
    statusFromErr === 413 ||
    lower.includes('too large') ||
    lower.includes('payload size') ||
    lower.includes('request size') ||
    lower.includes('exceeds the limit') ||
    lower.includes('entity.too.large')
  ) {
    return {
      status: 413,
      userMessage: 'Your screenshots are too large to process (over 10 MB). Try fewer or smaller images.',
      logError: rawMessage.slice(0, 1900),
    };
  }

  if (
    statusFromErr === 503 ||
    lower.includes('503') ||
    lower.includes('service unavailable') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('high demand')
  ) {
    return {
      status: 503,
      userMessage: 'Our reading service is busy, try again in a minute',
      logError: rawMessage.slice(0, 1900),
    };
  }

  if (
    statusFromErr === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('too many requests')
  ) {
    return {
      status: 429,
      userMessage: 'Our reading service is busy, try again in a minute',
      logError: rawMessage.slice(0, 1900),
    };
  }

  if (
    err instanceof SyntaxError ||
    lower.includes('unexpected token') ||
    lower.includes('json')
  ) {
    return {
      status: 502,
      userMessage: 'Could not read the extracted details cleanly. Please try again or paste the text.',
      logError: rawMessage.slice(0, 1900),
    };
  }

  if (
    statusFromErr === 400 ||
    lower.includes('unable to process input image') ||
    lower.includes('invalid image') ||
    lower.includes('could not decode') ||
    lower.includes('unsupported mime') ||
    lower.includes('invalid_argument') ||
    lower.includes('corrupt')
  ) {
    return {
      status: 400,
      userMessage: 'Could not read the image. Try a clearer PNG or JPG screenshot, or paste the text instead.',
      logError: rawMessage.slice(0, 1900),
    };
  }

  if (
    statusFromErr === 401 ||
    statusFromErr === 403 ||
    lower.includes('api key') ||
    lower.includes('permission_denied')
  ) {
    return {
      status: 500,
      userMessage: 'Could not connect to the reading service right now (configuration error).',
      logError: rawMessage.slice(0, 1900),
    };
  }

  const shortReason = rawMessage.replace(/\s+/g, ' ').trim().slice(0, 140);
  return {
    status: statusFromErr && statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 500,
    userMessage: shortReason
      ? `Could not read that opportunity: ${shortReason}`
      : 'Could not read that opportunity right now. Please try again.',
    logError: rawMessage.slice(0, 1900),
  };
}

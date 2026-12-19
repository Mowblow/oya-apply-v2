import type {
  DeadlineConfidence,
  ExtractionResult,
  OpportunityCategory,
  OtherDateItem,
  SourceType,
} from '../src/types.ts';

export type AiProvider = 'groq' | 'gemini';

export const GROQ_TEXT_MODEL_DEFAULT = 'openai/gpt-oss-120b';
export const GROQ_TEXT_MODEL_FALLBACK = 'openai/gpt-oss-20b';
export const GROQ_TEXT_MODEL = GROQ_TEXT_MODEL_DEFAULT;
export const GEMINI_MODEL = 'gemini-4-hydrogen';

const VALID_CATEGORIES: readonly OpportunityCategory[] = [
  'scholarship',
  'internship',
  'job',
  'grant',
  'fellowship',
  'other',
];

const VALID_CONFIDENCES: readonly DeadlineConfidence[] = ['high', 'low', 'none'];

export function resolveAiProvider(raw?: string | null): AiProvider {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'gemini') return 'gemini';
  return 'groq';
}

export function resolvePreferredProviderForInput(
  inputType: SourceType,
  rawEnvProvider?: string | null
): AiProvider {
  if (inputType === 'screenshot') return 'gemini';
  return resolveAiProvider(rawEnvProvider);
}

export function resolveGroqTextModel(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  return trimmed || GROQ_TEXT_MODEL_DEFAULT;
}

export function getGroqTextModelFallback(primaryModel: string): string | undefined {
  return primaryModel === GROQ_TEXT_MODEL_FALLBACK ? undefined : GROQ_TEXT_MODEL_FALLBACK;
}

export function getGroqModelForInput(_inputType: SourceType, configuredModel?: string | null): string {
  return resolveGroqTextModel(configuredModel);
}

export function isModelAccessError(err: unknown): boolean {
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : null;
  const msg = (
    err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  ).toLowerCase();

  if (status === 404) return true;
  if (
    msg.includes('model_not_found') ||
    msg.includes('does not exist') ||
    msg.includes('do not have access') ||
    msg.includes('not have access') ||
    msg.includes('no access to model') ||
    msg.includes('decommissioned') ||
    msg.includes('model is not supported')
  ) {
    return true;
  }
  if (status === 403 && (msg.includes('model') || msg.includes('access'))) {
    return true;
  }
  return false;
}

export function isJsonModeUnsupportedError(err: unknown): boolean {
  const msg = (
    err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  ).toLowerCase();
  if (
    msg.includes('response_format') ||
    msg.includes('json_object') ||
    msg.includes('json_validate_failed')
  ) {
    return true;
  }
  if (
    msg.includes('json mode') &&
    (msg.includes('not supported') || msg.includes('unsupported') || msg.includes('does not support'))
  ) {
    return true;
  }
  return false;
}

export function formatExtractionLogModel(provider: AiProvider, model: string): string {
  return `${provider}:${model}`.slice(0, 100);
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNullableString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string';
}

function isValidOtherDates(value: unknown): value is OtherDateItem[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).label === 'string' &&
        typeof (item as Record<string, unknown>).date === 'string'
    )
  );
}

export type ValidationResult =
  | { ok: true; value: ExtractionResult }
  | { ok: false; error: string };

export function parseAndValidateExtractionJson(rawText: string): ValidationResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'Model returned an empty response.' };
  }

  let parsed: unknown;
  const unfenced = stripJsonCodeFence(rawText);
  try {
    parsed = JSON.parse(unfenced);
  } catch (err) {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1));
      } catch {
        return {
          ok: false,
          error: `Response is not valid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
        };
      }
    } else {
      return {
        ok: false,
        error: `Response is not valid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
      };
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Response must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;

  if (typeof obj.isOpportunity !== 'boolean') {
    return { ok: false, error: 'Field "isOpportunity" must be a boolean.' };
  }
  if (typeof obj.title !== 'string') {
    return { ok: false, error: 'Field "title" must be a string.' };
  }
  if (
    typeof obj.category !== 'string' ||
    !VALID_CATEGORIES.includes(obj.category as OpportunityCategory)
  ) {
    return {
      ok: false,
      error: `Field "category" must be one of: ${VALID_CATEGORIES.join(', ')}.`,
    };
  }
  if (!isNullableString(obj.organisation)) {
    return { ok: false, error: 'Field "organisation" must be a string or null.' };
  }

  if (typeof obj.deadline !== 'object' || obj.deadline === null || Array.isArray(obj.deadline)) {
    return { ok: false, error: 'Field "deadline" must be an object.' };
  }
  const dl = obj.deadline as Record<string, unknown>;
  if (
    typeof dl.confidence !== 'string' ||
    !VALID_CONFIDENCES.includes(dl.confidence as DeadlineConfidence)
  ) {
    return {
      ok: false,
      error: `Field "deadline.confidence" must be one of: ${VALID_CONFIDENCES.join(', ')}.`,
    };
  }
  if (!isNullableString(dl.date)) {
    return { ok: false, error: 'Field "deadline.date" must be a string or null.' };
  }
  if (typeof dl.date === 'string' && dl.date.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(dl.date.trim())) {
    return { ok: false, error: 'Field "deadline.date" must use YYYY-MM-DD format or be null.' };
  }
  if (!isNullableString(dl.time)) {
    return { ok: false, error: 'Field "deadline.time" must be a string or null.' };
  }
  if (typeof dl.time === 'string' && dl.time.trim() !== '' && !/^\d{1,2}:\d{2}$/.test(dl.time.trim())) {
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
  if (obj.skills !== undefined && !isStringArray(obj.skills)) {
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
      category: obj.category as OpportunityCategory,
      organisation: (obj.organisation as string | null | undefined) ?? null,
      deadline: {
        date: typeof dl.date === 'string' && dl.date.trim() ? dl.date.trim() : null,
        time: typeof dl.time === 'string' && dl.time.trim() ? dl.time.trim() : null,
        timezone:
          typeof dl.timezone === 'string' && dl.timezone.trim() ? dl.timezone.trim() : null,
        sourceText:
          typeof dl.sourceText === 'string' && dl.sourceText.trim() ? dl.sourceText.trim() : null,
        confidence: dl.confidence as DeadlineConfidence,
        reason: typeof dl.reason === 'string' && dl.reason.trim() ? dl.reason.trim() : null,
      },
      opensOn: typeof obj.opensOn === 'string' && obj.opensOn.trim() ? obj.opensOn.trim() : null,
      otherDates: obj.otherDates,
      benefits: obj.benefits,
      eligibility: obj.eligibility,
      skills: (obj.skills as string[] | undefined) ?? [],
      requirements: obj.requirements,
      applicationUrl:
        typeof obj.applicationUrl === 'string' && obj.applicationUrl.trim()
          ? obj.applicationUrl.trim()
          : null,
      missing: obj.missing,
    },
  };
}

export type OrchestratedExtractionResult =
  | {
      ok: true;
      provider: AiProvider;
      model: string;
      rawResponse: string;
      value: ExtractionResult;
      attempts: number;
      fallbackUsed: boolean;
    }
  | {
      ok: false;
      kind: 'missing_key' | 'schema' | 'provider_error';
      provider: AiProvider;
      model: string;
      rawResponse: string;
      error: unknown;
      schemaError?: string;
    };

export async function executeExtractionWithFallback(params: {
  preferredProvider: AiProvider;
  hasGroqKey: boolean;
  hasGeminiKey: boolean;
  groqModel: string;
  groqFallbackModel?: string;
  geminiModel: string;
  callProvider: (
    provider: AiProvider,
    model: string,
    correctionHint?: string
  ) => Promise<string>;
  onAttempt?: (info: {
    provider: AiProvider;
    model: string;
    attempt: number;
    fallbackUsed: boolean;
    ok: boolean;
    kind?: 'schema' | 'provider_error';
    status?: number;
  }) => void;
}): Promise<OrchestratedExtractionResult> {
  const {
    preferredProvider,
    hasGroqKey,
    hasGeminiKey,
    groqModel,
    groqFallbackModel,
    geminiModel,
    callProvider,
    onAttempt,
  } = params;

  let attempts = 0;

  const attemptProvider = async (
    provider: AiProvider,
    model: string,
    fallbackUsed: boolean
  ): Promise<OrchestratedExtractionResult> => {
    let lastRaw = '';
    let correctionHint: string | undefined;

    for (let i = 0; i < 2; i += 1) {
      attempts += 1;
      try {
        lastRaw = (await callProvider(provider, model, correctionHint)).trim();
      } catch (err) {
        const status =
          typeof err === 'object' &&
          err !== null &&
          'status' in err &&
          typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : undefined;
        onAttempt?.({
          provider,
          model,
          attempt: attempts,
          fallbackUsed,
          ok: false,
          kind: 'provider_error',
          status,
        });
        return {
          ok: false,
          kind: 'provider_error',
          provider,
          model,
          rawResponse: lastRaw,
          error: err,
        };
      }

      const validated = parseAndValidateExtractionJson(lastRaw);
      if (validated.ok) {
        onAttempt?.({
          provider,
          model,
          attempt: attempts,
          fallbackUsed,
          ok: true,
        });
        return {
          ok: true,
          provider,
          model,
          rawResponse: lastRaw,
          value: validated.value,
          attempts,
          fallbackUsed,
        };
      }

      onAttempt?.({
        provider,
        model,
        attempt: attempts,
        fallbackUsed,
        ok: false,
        kind: 'schema',
      });

      if (i === 0) {
        correctionHint = `Your previous response did not match the required JSON schema (${validated.error}). Return ONLY a valid JSON object matching the exact schema.`;
      } else {
        return {
          ok: false,
          kind: 'schema',
          provider,
          model,
          rawResponse: lastRaw,
          error: new Error(`Invalid extraction JSON schema: ${validated.error}`),
          schemaError: validated.error,
        };
      }
    }

    return {
      ok: false,
      kind: 'schema',
      provider,
      model,
      rawResponse: lastRaw,
      error: new Error('Invalid extraction JSON schema.'),
    };
  };

  if (preferredProvider === 'groq') {
    if (!hasGroqKey) {
      if (hasGeminiKey) {
        return attemptProvider('gemini', geminiModel, true);
      }
      return {
        ok: false,
        kind: 'missing_key',
        provider: 'groq',
        model: groqModel,
        rawResponse: '',
        error: new Error('GROQ_API_KEY is not configured on the server.'),
      };
    }

    const groqResult = await attemptProvider('groq', groqModel, false);
    if (groqResult.ok) return groqResult;

    let finalGroqResult: OrchestratedExtractionResult = groqResult;
    if (
      groqResult.kind === 'provider_error' &&
      groqFallbackModel &&
      groqFallbackModel !== groqModel &&
      isModelAccessError(groqResult.error)
    ) {
      finalGroqResult = await attemptProvider('groq', groqFallbackModel, true);
      if (finalGroqResult.ok) return finalGroqResult;
    }

    if (hasGeminiKey) {
      return attemptProvider('gemini', geminiModel, true);
    }

    return finalGroqResult;
  }

  // preferredProvider === 'gemini'
  if (!hasGeminiKey) {
    return {
      ok: false,
      kind: 'missing_key',
      provider: 'gemini',
      model: geminiModel,
      rawResponse: '',
      error: new Error('GEMINI_API_KEY is not configured on the server.'),
    };
  }

  return attemptProvider('gemini', geminiModel, false);
}

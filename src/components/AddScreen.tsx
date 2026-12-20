import { useRef, useState } from 'react';
import { SAMPLE_WHATSAPP_POST } from '../lib/demoData';
import { groupOpportunities } from '../lib/deadline';
import {
  classifyClientHttpFailure,
  compressImageFileToJpeg,
} from '../lib/imageUtils';
import type { EffectiveTheme } from '../lib/theme';
import type {
  ExtractApiResponse,
  Opportunity,
  SourceType,
  UserProfile,
} from '../types';
import { AppShell } from './AppShell';
import {
  Button,
  Card,
  CardTitle,
  CheckIcon,
  ClipboardIcon,
  GuessedHighlight,
  ImageIcon,
  LinkIcon,
  PageHeading,
  XIcon,
} from './ui';

export interface AddDraftState {
  tab: SourceType;
  text: string;
  url: string;
  images: Array<{ name: string; mimeType: string; data: string; previewUrl: string }>;
}

interface AddScreenProps {
  draft: AddDraftState;
  onDraftChange: (draft: AddDraftState) => void;
  userTimezone: string;
  getIdToken: () => Promise<string | null>;
  onBack: () => void;
  onExtracted: (
    result: ExtractApiResponse,
    sourceType: SourceType,
    rawInput: string
  ) => void;
  onLogClientFallback: (
    inputType: SourceType,
    model: string,
    rawResponse: string,
    error: string | null,
    extras?: { rawInput?: string; durationMs?: number }
  ) => Promise<void>;
  profile?: UserProfile | null;
  opportunities?: Opportunity[];
  effectiveTheme?: EffectiveTheme;
  onToggleTheme?: () => void;
  onNavigate?: (nav: 'tracker' | 'applied' | 'profile') => void;
}

const FULL_URL_RE = /^https?:\/\/\S+$/i;
const BARE_DOMAIN_URL_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#]\S*)?$/i;

function detectSingleUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (FULL_URL_RE.test(trimmed)) return trimmed;
  if (BARE_DOMAIN_URL_RE.test(trimmed)) return `https://${trimmed}`;
  return null;
}

const PULL_OUT_ITEMS: Array<{ title: string; rest: string }> = [
  { title: 'The deadline', rest: ', down to the time' },
  { title: 'Can you apply?', rest: ' checked against your profile' },
  { title: 'What you need', rest: ' as a checklist' },
  { title: 'How to apply', rest: ' and the link' },
];

export function AddScreen({
  draft,
  onDraftChange,
  userTimezone,
  getIdToken,
  onBack,
  onExtracted,
  onLogClientFallback,
  profile = null,
  opportunities = [],
  effectiveTheme = 'light',
  onToggleTheme = () => {},
  onNavigate,
}: AddScreenProps) {
  const [submitting, setSubmitting] = useState(false);
  const [preparingImages, setPreparingImages] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFallbackSwitch, setShowFallbackSwitch] = useState(false);
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const inputValue = draft.text || draft.url;

  const grouped = groupOpportunities(opportunities, new Date().toISOString());
  const trackerCount =
    grouped.thisWeek.length + grouped.later.length + grouped.closed.length;
  const appliedCount = opportunities.filter((o) => o.status === 'applied').length;

  const updateInput = (value: string) => {
    const detected = detectSingleUrl(value);
    onDraftChange({
      ...draft,
      tab: detected ? 'link' : 'text',
      text: value,
      url: detected ? value.trim() : '',
    });
  };

  const resetFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePasteClipboard = async () => {
    setClipboardHint(null);
    setErrorMsg(null);
    setShowFallbackSwitch(false);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
        throw new Error('Clipboard unavailable');
      }
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        updateInput(clipText);
        return;
      }
      textareaRef.current?.focus();
      setClipboardHint('Long-press the box and tap Paste');
    } catch {
      textareaRef.current?.focus();
      setClipboardHint('Long-press the box and tap Paste');
    }
  };

  const handleImagePick = async (files: FileList | null) => {
    const selectedFiles = files ? Array.from(files) : [];
    resetFileInput();
    if (selectedFiles.length === 0) return;

    setErrorMsg(null);
    setShowFallbackSwitch(false);
    const remaining = Math.max(0, 3 - draft.images.length);
    const selected = selectedFiles.slice(0, remaining);
    if (selected.length === 0) return;

    setPreparingImages(true);
    try {
      const loaded: AddDraftState['images'] = [];
      for (const file of selected) {
        const looksLikeImage =
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.name);
        if (!looksLikeImage) {
          throw new Error(
            'Could not read that file. Please choose a PNG, JPG, or WebP screenshot.'
          );
        }
        const compressed = await compressImageFileToJpeg(file, {
          maxLongSide: 1600,
          quality: 0.8,
        });
        loaded.push(compressed);
      }

      if (loaded.length > 0) {
        onDraftChange({
          ...draft,
          images: [...draft.images, ...loaded].slice(0, 3),
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not read that image. Try another screenshot or paste the text instead.';
      setErrorMsg(msg);
    } finally {
      setPreparingImages(false);
      resetFileInput();
    }
  };

  const removeImage = (idx: number) => {
    resetFileInput();
    onDraftChange({
      ...draft,
      images: draft.images.filter((_, i) => i !== idx),
    });
  };

  const safeLogFallback = async (
    inputType: SourceType,
    model: string,
    rawResponse: string,
    error: string | null,
    extras?: { rawInput?: string; durationMs?: number }
  ) => {
    try {
      await onLogClientFallback(
        inputType,
        model || 'gemini-4-hydrogen',
        rawResponse,
        error,
        extras
      );
    } catch {
      // Never hide extraction UI feedback if client fallback logging fails
    }
  };

  const handleSubmit = async () => {
    if (submitting || preparingImages) return;
    setErrorMsg(null);
    setShowFallbackSwitch(false);
    setClipboardHint(null);

    const trimmed = inputValue.trim();
    const detectedUrl = detectSingleUrl(trimmed);

    let sourceType: SourceType;
    if (draft.images.length > 0 && !trimmed) {
      sourceType = 'screenshot';
    } else if (detectedUrl) {
      sourceType = 'link';
    } else if (trimmed.length >= 15) {
      sourceType = 'text';
    } else if (draft.images.length > 0) {
      sourceType = 'screenshot';
    } else if (trimmed.length > 0) {
      setErrorMsg('Paste the WhatsApp message or post first (at least a few words).');
      return;
    } else {
      setErrorMsg('Paste a message or link, or add 1 to 3 screenshots first.');
      return;
    }

    setSubmitting(true);
    const requestStartedAt = Date.now();
    const fallbackRawInput =
      sourceType === 'text'
        ? inputValue.slice(0, 15000)
        : sourceType === 'link'
          ? (detectedUrl || '').slice(0, 2000)
          : `Screenshots (${draft.images.map((i) => i.name).join(', ')})`;

    try {
      const token = await getIdToken();
      const todayDate = new Date().toLocaleDateString('en-CA', {
        timeZone: userTimezone,
      });

      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          inputType: sourceType,
          text: sourceType === 'text' ? inputValue : undefined,
          url: sourceType === 'link' ? detectedUrl! : undefined,
          images:
            sourceType === 'screenshot'
              ? draft.images.map((i) => ({ mimeType: i.mimeType, data: i.data }))
              : undefined,
          todayDate,
          userTimezone,
        }),
      });

      const rawText = await response.text();
      let data: ExtractApiResponse | null = null;
      try {
        data = JSON.parse(rawText) as ExtractApiResponse;
      } catch {
        data = null;
      }

      if (!response.ok || !data || !data.ok || !data.extraction) {
        const failureReason =
          data?.message || classifyClientHttpFailure(response.status, rawText);
        const logDetail =
          data?.error ||
          (data?.message
            ? `${failureReason}`
            : `HTTP ${response.status}: ${rawText.slice(0, 300)}`);

        setErrorMsg(failureReason);
        if (data?.fallbackToText) {
          setShowFallbackSwitch(true);
        }

        if (!data?.loggedByServer) {
          await safeLogFallback(
            sourceType,
            data?.model || 'gemini-4-hydrogen',
            data?.rawResponse || '',
            logDetail,
            {
              rawInput: fallbackRawInput,
              durationMs: data?.durationMs ?? (Date.now() - requestStartedAt),
            }
          );
        }
        return;
      }

      if (!data.loggedByServer && data.model) {
        await safeLogFallback(sourceType, data.model, data.rawResponse || '', null, {
          rawInput: fallbackRawInput,
          durationMs: data.durationMs ?? (Date.now() - requestStartedAt),
        });
      }

      if (!data.extraction.isOpportunity) {
        const notOppMsg =
          'This does not look like a scholarship, internship, job, or grant. Try pasting the full opportunity post.';
        setErrorMsg(notOppMsg);
        return;
      }

      const rawInput =
        sourceType === 'text'
          ? inputValue
          : sourceType === 'link'
            ? detectedUrl!
            : `Screenshots (${draft.images.map((i) => i.name).join(', ')})`;

      onExtracted(data, sourceType, rawInput);
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : 'Network error';
      const msg = `Could not upload or read that post (${detail}). Check your connection and try again.`;
      setErrorMsg(msg);
      await safeLogFallback(sourceType, 'gemini-4-hydrogen', '', detail, {
        rawInput: fallbackRawInput,
        durationMs: Date.now() - requestStartedAt,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const atImageLimit = draft.images.length >= 3;

  return (
    <AppShell
      activeNav="add"
      onNavigate={(nav) => {
        if (onNavigate) {
          onNavigate(nav);
        } else {
          onBack();
        }
      }}
      onOpenAdd={() => {
        textareaRef.current?.focus();
      }}
      trackerCount={trackerCount}
      appliedCount={appliedCount}
      profile={profile}
      effectiveTheme={effectiveTheme}
      onToggleTheme={onToggleTheme}
    >
      <section className="max-w-[1080px]">
        <PageHeading before="Add an " accentWord="opportunity" />
        <p className="m-0 mt-2 text-[18px] leading-[1.45] text-[var(--muted)]">
          Drop in whatever you have. We&apos;ll find the deadline and the details.
        </p>

        <div className="mt-7 flex flex-wrap items-start gap-8">
          {/* Form column */}
          <div className="flex min-w-0 flex-[1_1_560px] flex-col gap-5">
            <Card className="gap-4 rounded-[24px] p-5 sm:p-7">
              {/* 1. Label row */}
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="opp-input"
                  className="text-[17px] font-bold leading-[1.2] text-[var(--text)]"
                >
                  Message or link
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setClipboardHint(null);
                    setErrorMsg(null);
                    setShowFallbackSwitch(false);
                    updateInput(SAMPLE_WHATSAPP_POST);
                  }}
                  className="inline-flex min-h-[44px] items-center px-1 text-[16px] font-bold text-[var(--link)] underline underline-offset-4 transition-opacity hover:opacity-80"
                >
                  Use sample post
                </button>
              </div>

              {/* 2. Unified textarea */}
              <div className="flex flex-col gap-2">
                <textarea
                  ref={textareaRef}
                  id="opp-input"
                  value={inputValue}
                  onChange={(e) => {
                    if (clipboardHint) setClipboardHint(null);
                    if (errorMsg) setErrorMsg(null);
                    if (showFallbackSwitch) setShowFallbackSwitch(false);
                    updateInput(e.target.value);
                  }}
                  placeholder="Paste a WhatsApp message, or a link to the post"
                  className="min-h-[200px] w-full resize-y rounded-[16px] border-[1.5px] border-[var(--borderStrong)] bg-[var(--bg)] p-4 text-[17px] leading-[1.5] text-[var(--text)] placeholder:text-[var(--muted)]"
                />

                {clipboardHint && (
                  <p
                    role="status"
                    className="m-0 text-[15px] font-bold text-[var(--text)]"
                  >
                    {clipboardHint}
                  </p>
                )}
              </div>

              {/* 3. Hint line */}
              <p className="m-0 flex items-start gap-2 text-[15px] leading-[1.45] text-[var(--muted)]">
                <LinkIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" />
                <span>
                  Message or link, it works either way. We&apos;ll tell which one it is.
                </span>
              </p>

              {/* 4. Paste copied message button */}
              <Button
                variant="secondary"
                fullWidth
                onClick={handlePasteClipboard}
                className="!min-h-[64px] !rounded-[16px] !text-[18px]"
              >
                <ClipboardIcon className="h-5 w-5 shrink-0" />
                <span>Paste copied message</span>
              </Button>

              {/* 5. Divider with "or" */}
              <div className="my-1 flex items-center gap-4" aria-hidden="true">
                <span className="h-px flex-1 bg-[var(--border)]" />
                <span className="text-[15px] leading-none text-[var(--muted)]">or</span>
                <span className="h-px flex-1 bg-[var(--border)]" />
              </div>

              {/* 6. Screenshot drop zone */}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={atImageLimit || preparingImages}
                  onClick={() => resetFileInput()}
                  onChange={(e) => handleImagePick(e.target.files)}
                  className="sr-only"
                  id="screenshot-upload"
                />
                <label
                  htmlFor="screenshot-upload"
                  aria-disabled={atImageLimit || preparingImages}
                  className={`flex min-h-[140px] w-full flex-col items-center justify-center gap-1.5 rounded-[16px] border-2 border-dashed border-[var(--borderStrong)] p-5 text-center transition-colors ${
                    atImageLimit || preparingImages
                      ? 'cursor-default opacity-70'
                      : 'cursor-pointer hover:border-[var(--text)]'
                  }`}
                >
                  <ImageIcon className="mb-1 h-7 w-7 text-[var(--text)]" />
                  <span className="text-[17px] font-bold leading-[1.25] text-[var(--text)]">
                    {preparingImages
                      ? 'Preparing screenshots...'
                      : atImageLimit
                        ? '3 of 3 screenshots added'
                        : 'Upload screenshots'}
                  </span>
                  <span className="text-[15px] leading-[1.35] text-[var(--muted)]">
                    {atImageLimit
                      ? 'Remove one below to pick another image'
                      : 'Up to 3 images of a flyer or post'}
                  </span>
                </label>

                {draft.images.length > 0 && (
                  <ul className="m-0 mt-4 flex list-none flex-col gap-2.5 p-0">
                    {draft.images.map((img, idx) => (
                      <li
                        key={`${img.name}-${idx}`}
                        className="flex min-h-[56px] items-center gap-3 rounded-[12px] bg-[var(--surface)] pl-4 pr-1.5"
                      >
                        <ImageIcon className="h-5 w-5 shrink-0 text-[var(--muted)]" />
                        <span className="min-w-0 flex-1 truncate text-[16px] text-[var(--text)]">
                          {img.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          aria-label={`Remove ${img.name}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--text)] transition-colors hover:bg-[var(--card)]"
                        >
                          <XIcon className="h-5 w-5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>

            {/* Android tip */}
            <p className="m-0 text-[16px] leading-[1.5] text-[var(--muted)]">
              On Android it&apos;s quicker from WhatsApp: hold the message, tap Share, then pick Oya Apply.
            </p>

            {/* Error state (restyled with tokens, no blue spinner) */}
            {errorMsg && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-[16px] border border-[var(--borderStrong)] bg-[var(--surface)] p-4 text-[16px] leading-[1.5] text-[var(--text)]"
              >
                <p className="m-0 text-[var(--text)]">{errorMsg}</p>
                {showFallbackSwitch && (
                  <div>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setErrorMsg(null);
                        setShowFallbackSwitch(false);
                        textareaRef.current?.focus();
                      }}
                      className="!min-h-[44px] !px-4 !text-[15px]"
                    >
                      Paste the text instead
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Primary submit button */}
            <Button
              variant="primary"
              fullWidth
              onClick={handleSubmit}
              disabled={submitting || preparingImages}
              className="!min-h-[60px] !rounded-[16px] !text-[18px]"
            >
              {submitting
                ? 'Reading it for me...'
                : preparingImages
                  ? 'Preparing screenshots...'
                  : 'Read it for me'}
            </Button>
          </div>

          {/* Desktop-only right-hand aside */}
          <aside
            aria-label="What we will pull out"
            className="hidden min-[900px]:flex min-[900px]:flex-[0_1_340px] min-[900px]:flex-col min-[900px]:gap-4 min-[900px]:rounded-[24px] min-[900px]:border min-[900px]:border-[var(--border)] min-[900px]:bg-[var(--surface)] min-[900px]:p-6"
          >
            <CardTitle as="h2">What we&apos;ll pull out</CardTitle>

            <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
              {PULL_OUT_ITEMS.map((item) => (
                <li
                  key={item.title}
                  className="flex items-start gap-2.5 text-[16px] leading-[1.45] text-[var(--text)]"
                >
                  <CheckIcon
                    className="mt-[3px] h-[18px] w-[18px] shrink-0 text-[#4cb944]"
                    strokeWidth={2.75}
                  />
                  <span>
                    <strong className="font-bold">{item.title}</strong>
                    {item.rest}
                  </span>
                </li>
              ))}
            </ul>

            <p className="m-0 pt-1 text-[15px] leading-[1.5] text-[var(--muted)]">
              You check everything before it&apos;s saved. Anything we guessed is{' '}
              <GuessedHighlight>marked like this</GuessedHighlight>.
            </p>
          </aside>
        </div>
      </section>
    </AppShell>
  );
}

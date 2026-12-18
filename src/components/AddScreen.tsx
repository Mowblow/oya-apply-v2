import { useRef, useState } from 'react';
import { ChevronLeft, ImagePlus, X } from 'lucide-react';
import { SAMPLE_WHATSAPP_POST } from '../lib/demoData';
import {
  classifyClientHttpFailure,
  compressImageFileToJpeg,
} from '../lib/imageUtils';
import type { ExtractApiResponse, SourceType } from '../types';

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
    error: string | null
  ) => Promise<void>;
}

export function AddScreen({
  draft,
  onDraftChange,
  userTimezone,
  getIdToken,
  onBack,
  onExtracted,
  onLogClientFallback,
}: AddScreenProps) {
  const [submitting, setSubmitting] = useState(false);
  const [preparingImages, setPreparingImages] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFallbackSwitch, setShowFallbackSwitch] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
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
          throw new Error('Could not read that file. Please choose a PNG, JPG, or WebP screenshot.');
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
    error: string | null
  ) => {
    try {
      await onLogClientFallback(inputType, model || 'gemini-4-hydrogen', rawResponse, error);
    } catch {
      // Never hide extraction UI feedback if client fallback logging fails
    }
  };

  const handleSubmit = async () => {
    if (submitting || preparingImages) return;
    setErrorMsg(null);
    setShowFallbackSwitch(false);

    if (draft.tab === 'text' && draft.text.trim().length < 15) {
      setErrorMsg('Paste the WhatsApp message or post first (at least a few words).');
      return;
    }
    if (draft.tab === 'link' && !draft.url.trim()) {
      setErrorMsg('Paste a link to the opportunity page first.');
      return;
    }
    if (draft.tab === 'screenshot' && draft.images.length === 0) {
      setErrorMsg('Add 1 to 3 screenshots of the post first.');
      return;
    }

    setSubmitting(true);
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
          inputType: draft.tab,
          text: draft.tab === 'text' ? draft.text : undefined,
          url: draft.tab === 'link' ? draft.url.trim() : undefined,
          images:
            draft.tab === 'screenshot'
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
          (data?.message ? `${failureReason}` : `HTTP ${response.status}: ${rawText.slice(0, 300)}`);

        setErrorMsg(failureReason);
        if (data?.fallbackToText) {
          setShowFallbackSwitch(true);
        }

        if (!data?.loggedByServer) {
          await safeLogFallback(
            draft.tab,
            data?.model || 'gemini-4-hydrogen',
            data?.rawResponse || '',
            logDetail
          );
        }
        return;
      }

      if (!data.loggedByServer && data.model) {
        await safeLogFallback(draft.tab, data.model, data.rawResponse || '', null);
      }

      if (!data.extraction.isOpportunity) {
        const notOppMsg =
          'This does not look like a scholarship, internship, job, or grant. Try pasting the full opportunity post.';
        setErrorMsg(notOppMsg);
        return;
      }

      const rawInput =
        draft.tab === 'text'
          ? draft.text
          : draft.tab === 'link'
            ? draft.url.trim()
            : `Screenshots (${draft.images.map((i) => i.name).join(', ')})`;

      onExtracted(data, draft.tab, rawInput);
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : 'Network error';
      const msg = `Could not upload or read that post (${detail}). Check your connection and try again.`;
      setErrorMsg(msg);
      await safeLogFallback(draft.tab, 'gemini-4-hydrogen', '', detail);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-10">
      <div className="w-full max-w-[430px] lg:max-w-2xl mx-auto px-5 pt-5">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1 text-[var(--oya-text)] font-heading text-[16px] -ml-1 pr-3 mb-4"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          <span>Tracker</span>
        </button>

        <h1 className="font-heading text-[30px] leading-tight text-[var(--oya-text)] mb-2">
          Add an opportunity
        </h1>
        <p className="text-[16px] text-[var(--oya-muted)] mb-6">
          Drop in whatever you have. We&apos;ll find the deadline and the details.
        </p>

        {/* Segmented tabs: Text | Link | Screenshot */}
        <div
          role="tablist"
          aria-label="Input method"
          className="bg-[var(--oya-surface)] rounded-[12px] p-1 grid grid-cols-3 gap-1 mb-6"
        >
          {(
            [
              { id: 'text', label: 'Text' },
              { id: 'link', label: 'Link' },
              { id: 'screenshot', label: 'Screenshot' },
            ] as Array<{ id: SourceType; label: string }>
          ).map((t) => {
            const active = draft.tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setErrorMsg(null);
                  setShowFallbackSwitch(false);
                  onDraftChange({ ...draft, tab: t.id });
                }}
                className={`min-h-[44px] rounded-[8px] font-heading text-[16px] transition-colors ${
                  active
                    ? 'bg-[var(--oya-bg)] text-[var(--oya-text)] border border-[var(--oya-border)]'
                    : 'text-[var(--oya-muted)] hover:text-[var(--oya-text)]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab content */}
        {draft.tab === 'text' && (
          <div className="mb-6">
            <div className="flex items-center justify-between gap-2 mb-2">
              <label htmlFor="opp-message" className="font-heading text-[16px] text-[var(--oya-text)]">
                Message
              </label>
              {!draft.text.trim() && (
                <button
                  type="button"
                  onClick={() =>
                    onDraftChange({ ...draft, text: SAMPLE_WHATSAPP_POST })
                  }
                  className="min-h-[44px] text-[16px] text-[#246eb9] dark:text-[#68aef5] underline underline-offset-4 px-1"
                >
                  Use sample post
                </button>
              )}
            </div>
            <textarea
              id="opp-message"
              value={draft.text}
              onChange={(e) => onDraftChange({ ...draft, text: e.target.value })}
              placeholder="Paste the scholarship, internship, job or grant message from WhatsApp..."
              rows={9}
              className="w-full rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] p-4 text-[16px] leading-relaxed text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]"
            />
            <p className="text-[16px] text-[var(--oya-muted)] mt-3">
              On Android it&apos;s quicker from WhatsApp: hold the message, tap Share, then pick Oya Apply.
            </p>
          </div>
        )}

        {draft.tab === 'link' && (
          <div className="mb-6">
            <label htmlFor="opp-link" className="block font-heading text-[16px] text-[var(--oya-text)] mb-2">
              Opportunity link
            </label>
            <input
              id="opp-link"
              type="url"
              value={draft.url}
              onChange={(e) => onDraftChange({ ...draft, url: e.target.value })}
              placeholder="https://example.com/scholarship"
              className="w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-4 py-3 text-[16px] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]"
            />
            <p className="text-[16px] text-[var(--oya-muted)] mt-3">
              We&apos;ll read the page for you. Some sites block automated reading — if that happens, just paste the text instead.
            </p>
          </div>
        )}

        {draft.tab === 'screenshot' && (
          <div className="mb-6">
            <p className="font-heading text-[16px] text-[var(--oya-text)] mb-2">
              Screenshots (up to 3 images)
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onClick={() => resetFileInput()}
              onChange={(e) => handleImagePick(e.target.files)}
              className="sr-only"
              id="screenshot-upload"
            />
            {draft.images.length < 3 && (
              <label
                htmlFor="screenshot-upload"
                className="w-full min-h-[120px] rounded-[12px] border-2 border-dashed border-[var(--oya-border)] bg-[var(--oya-surface)] flex flex-col items-center justify-center gap-2 p-5 cursor-pointer hover:border-[var(--oya-text)] transition-colors"
              >
                <ImagePlus className="w-6 h-6 text-[var(--oya-text)]" aria-hidden="true" />
                <span className="font-heading text-[16px] text-[var(--oya-text)]">
                  {preparingImages
                    ? 'Preparing screenshots...'
                    : `Choose screenshots (${draft.images.length}/3)`}
                </span>
                <span className="text-[16px] text-[var(--oya-muted)]">
                  PNG, JPG or WebP from WhatsApp or Instagram
                </span>
              </label>
            )}

            {draft.images.length > 0 && (
              <div className="grid grid-cols-3 gap-3 mt-4">
                {draft.images.map((img, idx) => (
                  <div
                    key={`${img.name}-${idx}`}
                    className="relative rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-surface)] overflow-hidden"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Screenshot ${idx + 1}`}
                      className="w-full h-28 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(idx)}
                      aria-label={`Remove screenshot ${idx + 1}`}
                      className="absolute top-1 right-1 w-9 h-9 rounded-full bg-[var(--oya-text)] text-[var(--oya-bg)] flex items-center justify-center"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mb-5 rounded-[12px] bg-[var(--oya-surface)] border border-[#f06543] p-4 text-[16px] text-[var(--oya-text)]"
          >
            <p>{errorMsg}</p>
            {showFallbackSwitch && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setShowFallbackSwitch(false);
                  onDraftChange({ ...draft, tab: 'text' });
                }}
                className="mt-3 min-h-[44px] px-4 rounded-[8px] bg-[var(--oya-bg)] border border-[var(--oya-border)] font-heading text-[16px] text-[var(--oya-text)]"
              >
                Switch to Text tab
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || preparingImages}
          className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 flex items-center justify-center hover:opacity-95 disabled:opacity-60"
        >
          {submitting
            ? 'Reading it for me...'
            : preparingImages
              ? 'Preparing screenshots...'
              : 'Read it for me'}
        </button>
      </div>
    </div>
  );
}

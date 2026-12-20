import { useEffect, useRef, useState } from 'react';
import {
  buildFeedbackMetadata,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  FEEDBACK_TYPE_OPTIONS,
  validateFeedbackInput,
} from '../lib/feedbackUtils';
import { compressImageFileToJpeg } from '../lib/imageUtils';
import type { FeedbackType } from '../types';
import { Button, CheckIcon, ImageIcon, XIcon } from './ui';

export interface FeedbackSubmitPayload {
  userId: string;
  email: string;
  type: FeedbackType;
  message: string;
  screenshotDataUrl: string | null;
  canContact: boolean;
  page: string;
  device: string;
  appVersion: string;
}

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  userEmail: string;
  currentPage: string;
  onSubmitFeedback: (payload: FeedbackSubmitPayload) => Promise<void>;
}

export function FeedbackModal({
  open,
  onClose,
  userId,
  userEmail,
  currentPage,
  onSubmitFeedback,
}: FeedbackModalProps) {
  const [type, setType] = useState<FeedbackType>('bug');
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState<{
    name: string;
    dataUrl: string;
  } | null>(null);
  const [canContact, setCanContact] = useState(true);
  const [preparingImage, setPreparingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const resetForm = () => {
    setType('bug');
    setMessage('');
    setScreenshot(null);
    setCanContact(true);
    setError(null);
    setSubmitted(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (submitting) return;
    resetForm();
    onClose();
  };

  const handlePickScreenshot = async (files: FileList | null) => {
    const file = files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;

    const looksLikeImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.name);
    if (!looksLikeImage) {
      setError('Please pick a PNG, JPG, or WebP screenshot.');
      return;
    }

    setError(null);
    setPreparingImage(true);
    try {
      let compressed = await compressImageFileToJpeg(file, {
        maxLongSide: 1200,
        quality: 0.72,
      });
      if (compressed.previewUrl.length > FEEDBACK_SCREENSHOT_MAX_BYTES) {
        compressed = await compressImageFileToJpeg(file, {
          maxLongSide: 850,
          quality: 0.52,
        });
      }
      if (compressed.previewUrl.length > FEEDBACK_SCREENSHOT_MAX_BYTES) {
        setError('That image is still too large after compression. Please pick a smaller screenshot.');
        return;
      }
      setScreenshot({
        name: compressed.name,
        dataUrl: compressed.previewUrl,
      });
    } catch {
      setError('Could not read that image. Try another screenshot.');
    } finally {
      setPreparingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || preparingImage) return;

    const validated = validateFeedbackInput({
      type,
      message,
      screenshotDataUrl: screenshot?.dataUrl || null,
    });
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const meta = buildFeedbackMetadata({
        userId,
        email: userEmail,
        page: currentPage,
      });
      await onSubmitFeedback({
        ...meta,
        type: validated.type,
        message: validated.message,
        screenshotDataUrl: validated.screenshotDataUrl,
        canContact,
      });
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not send feedback right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1621]/70 p-4 sm:p-6"
    >
      <div className="max-h-[92dvh] w-full max-w-[520px] overflow-y-auto rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="feedback-modal-title"
              className="m-0 font-heading text-[24px] leading-[1.2] text-[var(--text)]"
            >
              Send feedback
            </h2>
            <p className="m-0 mt-1 text-[15px] leading-[1.4] text-[var(--muted)]">
              Spot a bug, have an idea, or stuck on something? Tell us.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close feedback form"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)]"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        {submitted ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-start gap-3 rounded-[16px] border border-[#4cb944] bg-[var(--surface)] p-4">
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#4cb944] text-white"
              >
                <CheckIcon className="h-4 w-4" strokeWidth={2.75} />
              </span>
              <div>
                <p className="m-0 text-[18px] font-bold leading-[1.3] text-[var(--text)]">
                  Thanks! We read every message.
                </p>
                <p className="m-0 mt-1 text-[15px] leading-[1.45] text-[var(--muted)]">
                  Your note has been saved for the team.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                onClick={resetForm}
                className="!min-h-[48px]"
              >
                Send another
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={handleClose}
                className="!min-h-[48px] sm:min-w-[140px]"
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            <div>
              <span
                id="feedback-type-label"
                className="mb-2 block text-[15px] font-bold leading-[1.3] text-[var(--text)]"
              >
                What is this about?
              </span>
              <div
                role="group"
                aria-labelledby="feedback-type-label"
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              >
                {FEEDBACK_TYPE_OPTIONS.map((opt) => {
                  const selected = type === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setType(opt.value)}
                      className={`min-h-[44px] rounded-[12px] border-[1.5px] px-3 text-[15px] font-bold transition-colors duration-150 ${
                        selected
                          ? 'border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
                          : 'border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--surface)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label
                  htmlFor="feedback-message"
                  className="text-[15px] font-bold leading-[1.3] text-[var(--text)]"
                >
                  Message
                </label>
                <span className="text-[13px] text-[var(--muted)] tabular-nums">
                  {message.length} / {FEEDBACK_MESSAGE_MAX}
                </span>
              </div>
              <textarea
                id="feedback-message"
                required
                maxLength={FEEDBACK_MESSAGE_MAX}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Tell us what happened or what would make Oya Apply better..."
                className="min-h-[130px] w-full resize-y rounded-[14px] border-[1.5px] border-[var(--borderStrong)] bg-[var(--bg)] p-3.5 text-[16px] leading-[1.5] text-[var(--text)] placeholder:text-[var(--muted)]"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-[15px] font-bold leading-[1.3] text-[var(--text)]">
                Screenshot <span className="font-normal text-[var(--muted)]">(optional)</span>
              </span>
              <input
                ref={fileInputRef}
                id="feedback-screenshot-input"
                type="file"
                accept="image/*"
                onClick={() => {
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                onChange={(e) => void handlePickScreenshot(e.target.files)}
                className="sr-only"
              />

              {screenshot ? (
                <div className="flex items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
                  <img
                    src={screenshot.dataUrl}
                    alt="Attached screenshot preview"
                    className="h-14 w-14 shrink-0 rounded-[10px] border border-[var(--border)] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[15px] font-bold text-[var(--text)]">
                      {screenshot.name}
                    </p>
                    <p className="m-0 text-[13px] text-[var(--muted)]">
                      Compressed and ready to attach
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScreenshot(null)}
                    aria-label="Remove screenshot"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                  >
                    <XIcon className="h-5 w-5" />
                  </button>
                </div>
              ) : (
                <label
                  htmlFor="feedback-screenshot-input"
                  className="flex min-h-[56px] cursor-pointer items-center justify-center gap-2.5 rounded-[14px] border border-dashed border-[var(--borderStrong)] bg-[var(--bg)] px-4 py-3 text-[15px] font-bold text-[var(--text)] transition-colors hover:border-[var(--text)]"
                >
                  <ImageIcon className="h-5 w-5 shrink-0 text-[var(--muted)]" />
                  <span>{preparingImage ? 'Compressing image…' : 'Attach 1 screenshot'}</span>
                </label>
              )}
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[12px] px-1 py-1 text-[15px] text-[var(--text)] select-none">
              <input
                type="checkbox"
                checked={canContact}
                onChange={(e) => setCanContact(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#246eb9]"
              />
              <span>You can contact me about this</span>
            </label>

            {error && (
              <div
                role="alert"
                className="rounded-[12px] border border-[#f06543] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] text-[var(--text)]"
              >
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={handleClose}
                className="!min-h-[50px]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting || preparingImage}
                className="!min-h-[50px] sm:min-w-[170px]"
              >
                {submitting ? 'Sending…' : 'Send feedback'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

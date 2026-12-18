import { useMemo, useState } from 'react';
import { ArrowUpRight, ChevronLeft } from 'lucide-react';
import {
  computeReminderSchedule,
  formatCategoryLabel,
  formatDeadlineShort,
  getCountdownDisplay,
} from '../lib/deadline';
import type { Opportunity, Reminder, UserProfile } from '../types';

interface DetailScreenProps {
  opportunity: Opportunity;
  reminders: Reminder[];
  profile: UserProfile | null;
  onBack: () => void;
  onEdit: (opp: Opportunity) => void;
  onToggleApplied: (opp: Opportunity, nextApplied: boolean) => Promise<void>;
  onDelete: (opp: Opportunity) => Promise<void>;
  onToggleRequirement: (opp: Opportunity, requirement: string) => Promise<void>;
  onSendTestReminder: (
    opp: Opportunity
  ) => Promise<{ ok: boolean; sentTo?: string; subject?: string; message?: string }>;
}

export function DetailScreen({
  opportunity,
  reminders,
  profile,
  onBack,
  onEdit,
  onToggleApplied,
  onDelete,
  onToggleRequirement,
  onSendTestReminder,
}: DetailScreenProps) {
  const tz = profile?.timezone || 'Africa/Lagos';
  const [toggling, setToggling] = useState(false);
  const [showUndoBanner, setShowUndoBanner] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const countdown = useMemo(
    () => getCountdownDisplay(opportunity.deadlineAt, tz),
    [opportunity.deadlineAt, tz]
  );

  const isApplied = opportunity.status === 'applied';

  const completedSet = useMemo(
    () => new Set(opportunity.completedRequirements || []),
    [opportunity.completedRequirements]
  );

  const sourceLabel =
    opportunity.sourceType === 'text'
      ? 'WhatsApp'
      : opportunity.sourceType === 'link'
        ? 'a link'
        : 'a screenshot';

  const savedOnLabel = useMemo(() => {
    try {
      return new Date(opportunity.createdAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: tz,
      });
    } catch {
      return 'recently';
    }
  }, [opportunity.createdAt, tz]);

  const nextReminderText = useMemo(() => {
    if (isApplied) return 'Reminders paused because you already applied.';
    if (!opportunity.deadlineAt) return 'No reminders yet — add a deadline to get reminded.';

    const activeStored = reminders
      .filter((r) => r.opportunityId === opportunity.id && !r.cancelledAt && !r.sentAt)
      .filter((r) => new Date(r.sendAt).getTime() > Date.now())
      .sort((a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime());

    if (activeStored.length > 0) {
      return `${formatDeadlineShort(activeStored[0].sendAt, tz)}, by email`;
    }

    const computed = computeReminderSchedule(opportunity.deadlineAt, tz);
    if (computed.upcoming.length > 0) {
      return `${formatDeadlineShort(computed.upcoming[0].sendAtIso, tz)}, by email`;
    }
    return 'No upcoming reminders remaining.';
  }, [isApplied, opportunity.deadlineAt, opportunity.id, reminders, tz]);

  const handleToggle = async (nextState: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      await onToggleApplied(opportunity, nextState);
      setShowUndoBanner(nextState);
    } finally {
      setToggling(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(opportunity);
    } finally {
      setDeleting(false);
    }
  };

  const handleSendTest = async () => {
    if (sendingTest) return;
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await onSendTestReminder(opportunity);
      if (res.ok) {
        setTestResult({
          ok: true,
          text: res.sentTo
            ? `Reminder email sent to ${res.sentTo}.`
            : 'Reminder email sent.',
        });
      } else {
        setTestResult({
          ok: false,
          text: res.message || 'Could not send test reminder right now.',
        });
      }
    } finally {
      setSendingTest(false);
    }
  };

  let bannerClasses = 'bg-[var(--oya-surface)] text-[var(--oya-text)]';
  if (isApplied) {
    bannerClasses = 'bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)]';
  } else if (countdown.isUrgent) {
    bannerClasses = 'bg-[#f06543] text-[#17253a]';
  } else if (countdown.kind === 'none') {
    bannerClasses = 'bg-[#f5ee9e] text-[#17253a]';
  }

  return (
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-12">
      <div className="w-full max-w-[430px] lg:max-w-2xl mx-auto px-5 pt-5">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 mb-5">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-1 text-[var(--oya-text)] font-heading text-[16px] -ml-1 pr-3"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            <span>Tracker</span>
          </button>

          <button
            type="button"
            onClick={() => onEdit(opportunity)}
            className="min-h-[44px] px-3 font-heading text-[16px] text-[var(--oya-text)] underline underline-offset-4"
          >
            Edit
          </button>
        </div>

        {/* Title & source */}
        <h1 className="font-heading text-[30px] leading-tight text-[var(--oya-text)] mb-2">
          {opportunity.title}
        </h1>
        <p className="text-[16px] text-[var(--oya-muted)] mb-6">
          {formatCategoryLabel(opportunity.category)}
          {opportunity.organisation ? ` · ${opportunity.organisation}` : ''}, saved from {sourceLabel} on {savedOnLabel}
        </p>

        {/* Big countdown card */}
        <div className={`rounded-[20px] p-5 mb-7 flex items-center gap-5 ${bannerClasses}`}>
          {isApplied ? (
            <div>
              <p className="font-heading text-[24px] leading-tight">
                Applied
              </p>
              <p className="text-[16px] mt-1">
                {opportunity.deadlineAt
                  ? `Closes ${formatDeadlineShort(opportunity.deadlineAt, tz)}`
                  : 'Application marked as submitted'}
              </p>
            </div>
          ) : (
            <>
              <span className="font-heading text-[48px] leading-none tabular-nums shrink-0">
                {countdown.value}
              </span>
              <div className="min-w-0">
                <p className="font-heading text-[20px] leading-tight">
                  {countdown.unit}
                </p>
                <p className="text-[16px] mt-0.5">
                  {opportunity.deadlineAt
                    ? `Closes ${formatDeadlineShort(opportunity.deadlineAt, tz)}`
                    : 'Tap Edit to add a closing date'}
                </p>
              </div>
            </>
          )}
        </div>

        {showUndoBanner && isApplied && (
          <div
            role="status"
            className="mb-6 rounded-[12px] bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)] px-4 py-3 flex items-center justify-between gap-3"
          >
            <span className="font-heading text-[16px]">Marked as applied.</span>
            <button
              type="button"
              onClick={() => handleToggle(false)}
              disabled={toggling}
              className="min-h-[44px] px-3 rounded-[8px] bg-[var(--oya-bg)] border border-[var(--oya-border)] font-heading text-[16px] text-[var(--oya-applied-text)]"
            >
              Undo
            </button>
          </div>
        )}

        {/* Details */}
        <div className="space-y-6 mb-9">
          <section>
            <h2 className="font-heading text-[18px] text-[var(--oya-text)] mb-1.5">
              What you get
            </h2>
            <p className="text-[16px] text-[var(--oya-muted)] leading-relaxed">
              {opportunity.benefits || 'No benefits summary added yet.'}
            </p>
          </section>

          <section>
            <h2 className="font-heading text-[18px] text-[var(--oya-text)] mb-1.5">
              Next reminder
            </h2>
            <p className="text-[16px] text-[var(--oya-muted)] leading-relaxed mb-3">
              {nextReminderText}
            </p>
            <button
              type="button"
              onClick={handleSendTest}
              disabled={sendingTest}
              className="min-h-[44px] rounded-[12px] bg-[var(--oya-surface)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-4 py-2 hover:border-[var(--oya-text)] disabled:opacity-60"
            >
              {sendingTest ? 'Sending reminder...' : 'Send next reminder now'}
            </button>
            {testResult && (
              <div
                role={testResult.ok ? 'status' : 'alert'}
                className={`mt-3 rounded-[12px] px-4 py-3 text-[16px] ${
                  testResult.ok
                    ? 'bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)]'
                    : 'bg-[var(--oya-surface)] border border-[#f06543] text-[var(--oya-text)]'
                }`}
              >
                {testResult.text}
              </div>
            )}
          </section>

          {opportunity.requirements.length > 0 && (
            <section>
              <h2 className="font-heading text-[18px] text-[var(--oya-text)] mb-2">
                What you need
              </h2>
              <p className="text-[15px] text-[var(--oya-muted)] mb-2.5">
                Tick off items as you get them ready — follow-up reminder emails only list what is left.
              </p>
              <ul className="space-y-2">
                {opportunity.requirements.map((req, idx) => {
                  const checked = completedSet.has(req);
                  return (
                    <li key={`${req}-${idx}`}>
                      <label className="min-h-[44px] rounded-[12px] bg-[var(--oya-surface)] border border-[var(--oya-border)] px-3.5 py-2.5 flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleRequirement(opportunity, req)}
                          className="w-5 h-5 accent-[#246eb9] shrink-0"
                        />
                        <span
                          className={`text-[16px] leading-snug ${
                            checked
                              ? 'line-through text-[var(--oya-muted)]'
                              : 'text-[var(--oya-text)]'
                          }`}
                        >
                          {req}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {opportunity.deadlineSourceText && (
            <section className="bg-[var(--oya-surface)] rounded-[12px] p-4">
              <p className="text-[16px] text-[var(--oya-muted)]">
                Deadline source: &ldquo;{opportunity.deadlineSourceText}&rdquo;
              </p>
            </section>
          )}
        </div>

        {/* Bottom actions */}
        <div className="space-y-3">
          {opportunity.applicationUrl ? (
            <a
              href={opportunity.applicationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 flex items-center justify-center gap-2 hover:opacity-95"
            >
              <span>Open the application</span>
              <ArrowUpRight className="w-5 h-5" aria-hidden="true" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onEdit(opportunity)}
              className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 flex items-center justify-center"
            >
              Add application link
            </button>
          )}

          <button
            type="button"
            onClick={() => handleToggle(!isApplied)}
            disabled={toggling}
            className={`w-full min-h-[52px] rounded-[12px] font-heading text-[16px] px-5 py-3 flex items-center justify-center border transition-colors ${
              isApplied
                ? 'bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)] border-[var(--oya-applied-text)]'
                : 'bg-[var(--oya-bg)] text-[var(--oya-applied-text)] border-[var(--oya-border)] hover:bg-[var(--oya-applied-bg)]'
            }`}
          >
            {toggling
              ? 'Updating...'
              : isApplied
                ? "Applied — Undo and move back"
                : "I've applied"}
          </button>

          {!confirmingDelete ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="w-full min-h-[44px] text-[16px] text-[var(--oya-muted)] hover:text-[var(--oya-text)] pt-2"
            >
              Remove from tracker
            </button>
          ) : (
            <div className="bg-[var(--oya-surface)] rounded-[12px] border border-[var(--oya-border)] p-4 space-y-3">
              <p className="text-[16px] text-[var(--oya-text)]">
                Delete this opportunity and cancel its reminders?
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="min-h-[44px] rounded-[8px] bg-[var(--oya-bg)] border border-[var(--oya-border)] font-heading text-[16px] text-[var(--oya-text)]"
                >
                  Keep it
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="min-h-[44px] rounded-[8px] bg-[#f06543] text-[#17253a] font-heading text-[16px]"
                >
                  {deleting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

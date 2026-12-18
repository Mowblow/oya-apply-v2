import { useMemo, useState } from 'react';
import { Check, ChevronLeft, HelpCircle, Plus, X } from 'lucide-react';
import { DateTime } from 'luxon';
import {
  buildDeadlineUtcIso,
  checkProfileEligibility,
  computeReminderSchedule,
  getCountdownDisplay,
} from '../lib/deadline';
import type {
  DeadlineConfidence,
  ExtractionResult,
  Opportunity,
  OpportunityCategory,
  OtherDateItem,
  SourceType,
  UserProfile,
} from '../types';

export interface ConfirmDraft {
  mode: 'create' | 'edit';
  existingId?: string;
  title: string;
  category: OpportunityCategory;
  organisation: string;
  date: string; // YYYY-MM-DD or ''
  time: string; // HH:mm or ''
  timezone: string;
  defaultedTime: boolean;
  deadlineSourceText: string;
  deadlineConfidence: DeadlineConfidence;
  deadlineReason: string | null;
  opensAt: string | null;
  otherDates: OtherDateItem[];
  benefits: string;
  requirements: string[];
  applicationUrl: string;
  sourceType: SourceType;
  rawInput: string;
  missing: string[];
}

export function extractionToConfirmDraft(params: {
  extraction: ExtractionResult;
  deadlineAtIso: string | null;
  resolvedTimezone: string;
  defaultedTime: boolean;
  sourceType: SourceType;
  rawInput: string;
}): ConfirmDraft {
  const { extraction, deadlineAtIso, resolvedTimezone, defaultedTime } = params;
  let localDate = extraction.deadline.date || '';
  let localTime = extraction.deadline.time || '23:59';

  if (deadlineAtIso) {
    const dt = DateTime.fromISO(deadlineAtIso, { zone: 'utc' }).setZone(resolvedTimezone);
    if (dt.isValid) {
      localDate = dt.toFormat('yyyy-MM-dd');
      localTime = dt.toFormat('HH:mm');
    }
  } else if (!localDate) {
    localTime = '';
  }

  return {
    mode: 'create',
    title: extraction.title || '',
    category: extraction.category || 'other',
    organisation: extraction.organisation || '',
    date: localDate,
    time: localTime,
    timezone: resolvedTimezone,
    defaultedTime,
    deadlineSourceText: extraction.deadline.sourceText || '',
    deadlineConfidence: extraction.deadline.confidence,
    deadlineReason: extraction.deadline.reason,
    opensAt: extraction.opensOn,
    otherDates: extraction.otherDates || [],
    benefits: (extraction.benefits || []).join('; '),
    requirements: extraction.requirements || [],
    applicationUrl: extraction.applicationUrl || '',
    sourceType: params.sourceType,
    rawInput: params.rawInput,
    missing: extraction.missing || [],
  };
}

export function opportunityToConfirmDraft(opp: Opportunity, userTimezone: string): ConfirmDraft {
  let localDate = '';
  let localTime = '';
  if (opp.deadlineAt) {
    const dt = DateTime.fromISO(opp.deadlineAt, { zone: 'utc' }).setZone(userTimezone);
    if (dt.isValid) {
      localDate = dt.toFormat('yyyy-MM-dd');
      localTime = dt.toFormat('HH:mm');
    }
  }

  return {
    mode: 'edit',
    existingId: opp.id,
    title: opp.title,
    category: opp.category,
    organisation: opp.organisation,
    date: localDate,
    time: localTime,
    timezone: userTimezone,
    defaultedTime: false,
    deadlineSourceText: opp.deadlineSourceText,
    deadlineConfidence: opp.deadlineConfidence,
    deadlineReason: null,
    opensAt: opp.opensAt,
    otherDates: [],
    benefits: opp.benefits,
    requirements: opp.requirements,
    applicationUrl: opp.applicationUrl,
    sourceType: opp.sourceType,
    rawInput: opp.rawInput,
    missing: [],
  };
}

interface ConfirmScreenProps {
  initialDraft: ConfirmDraft;
  profile: UserProfile | null;
  onBack: () => void;
  onCancel: () => void;
  onOpenProfileField: (field?: keyof UserProfile) => void;
  onSave: (payload: {
    mode: 'create' | 'edit';
    existingId?: string;
    title: string;
    category: OpportunityCategory;
    organisation: string;
    deadlineAt: string | null;
    deadlineSourceText: string;
    deadlineConfidence: DeadlineConfidence;
    opensAt: string | null;
    benefits: string;
    requirements: string[];
    applicationUrl: string;
    sourceType: SourceType;
    rawInput: string;
  }) => Promise<void>;
}

export function ConfirmScreen({
  initialDraft,
  profile,
  onBack,
  onCancel,
  onOpenProfileField,
  onSave,
}: ConfirmScreenProps) {
  const userTimezone = profile?.timezone || initialDraft.timezone || 'Africa/Lagos';

  const [title, setTitle] = useState(initialDraft.title);
  const [category, setCategory] = useState<OpportunityCategory>(initialDraft.category);
  const [organisation, setOrganisation] = useState(initialDraft.organisation);
  const [date, setDate] = useState(initialDraft.date);
  const [time, setTime] = useState(initialDraft.time || '23:59');
  const [hasNoDeadline, setHasNoDeadline] = useState(!initialDraft.date);
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [deadlineConfirmed, setDeadlineConfirmed] = useState(
    initialDraft.mode === 'edit' || initialDraft.deadlineConfidence !== 'low'
  );
  const [userEditedDeadline, setUserEditedDeadline] = useState(false);
  const [benefits, setBenefits] = useState(initialDraft.benefits);
  const [requirements, setRequirements] = useState<string[]>(initialDraft.requirements);
  const [newReq, setNewReq] = useState('');
  const [applicationUrl, setApplicationUrl] = useState(initialDraft.applicationUrl);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const builtDeadline = useMemo(() => {
    if (hasNoDeadline || !date) {
      return { deadlineAtIso: null, resolvedTimezone: userTimezone, defaultedTime: false };
    }
    return buildDeadlineUtcIso({
      date,
      time: time || '23:59',
      timezone: userTimezone,
      userTimezone,
    });
  }, [date, time, hasNoDeadline, userTimezone]);

  const countdown = useMemo(
    () => getCountdownDisplay(builtDeadline.deadlineAtIso, userTimezone),
    [builtDeadline.deadlineAtIso, userTimezone]
  );

  const reminderSchedule = useMemo(
    () => computeReminderSchedule(builtDeadline.deadlineAtIso, userTimezone),
    [builtDeadline.deadlineAtIso, userTimezone]
  );

  const eligibility = useMemo(
    () => checkProfileEligibility(requirements, profile),
    [requirements, profile]
  );

  const isLowConfidence =
    initialDraft.deadlineConfidence === 'low' && !userEditedDeadline;
  const isMissingDate = hasNoDeadline;
  const canSave = title.trim().length > 0 && deadlineConfirmed;

  const formattedDatePart = useMemo(() => {
    if (!builtDeadline.deadlineAtIso) return null;
    const dt = DateTime.fromISO(builtDeadline.deadlineAtIso, { zone: 'utc' }).setZone(userTimezone);
    if (!dt.isValid) return null;
    const city = userTimezone.includes('/')
      ? userTimezone.split('/').pop()?.replace(/_/g, ' ')
      : userTimezone;
    return {
      dateLabel: dt.toFormat('ccc d MMM yyyy'),
      timeLabel: `${dt.toFormat('h:mma').toLowerCase()} ${city} time`,
    };
  }, [builtDeadline.deadlineAtIso, userTimezone]);

  const ignoredNote = useMemo(() => {
    const ignored: string[] = [];
    if (initialDraft.opensAt) ignored.push(`"opens ${initialDraft.opensAt}"`);
    for (const od of initialDraft.otherDates.slice(0, 2)) {
      if (!od.label || !od.date) continue;
      if (
        initialDraft.opensAt &&
        od.date === initialDraft.opensAt &&
        od.label.toLowerCase().includes('open')
      ) {
        continue;
      }
      ignored.push(`"${od.label}: ${od.date}"`);
    }
    return ignored.length > 0 ? ` and ignored ${ignored.join(', ')}` : '';
  }, [initialDraft.opensAt, initialDraft.otherDates]);

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      const nextConfidence: DeadlineConfidence = hasNoDeadline
        ? 'none'
        : userEditedDeadline || deadlineConfirmed
          ? 'high'
          : initialDraft.deadlineConfidence;

      await onSave({
        mode: initialDraft.mode,
        existingId: initialDraft.existingId,
        title: title.trim() || 'Untitled opportunity',
        category,
        organisation: organisation.trim(),
        deadlineAt: builtDeadline.deadlineAtIso,
        deadlineSourceText: initialDraft.deadlineSourceText,
        deadlineConfidence: nextConfidence,
        opensAt: initialDraft.opensAt,
        benefits: benefits.trim(),
        requirements: requirements.map((r) => r.trim()).filter(Boolean),
        applicationUrl: applicationUrl.trim(),
        sourceType: initialDraft.sourceType,
        rawInput: initialDraft.rawInput,
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save opportunity.');
      setSaving(false);
    }
  };

  const handleAddRequirement = () => {
    const trimmed = newReq.trim();
    if (!trimmed) return;
    setRequirements((prev) => [...prev, trimmed].slice(0, 25));
    setNewReq('');
  };

  const firstMissingProfileField = eligibility.find((e) => e.missingProfileField)?.missingProfileField;

  return (
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-12">
      <div className="w-full max-w-[430px] lg:max-w-2xl mx-auto px-5 pt-5">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1 text-[var(--oya-text)] font-heading text-[16px] -ml-1 pr-3 mb-4"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          <span>{initialDraft.mode === 'edit' ? 'Back' : 'Edit the post'}</span>
        </button>

        <h1 className="font-heading text-[32px] leading-tight text-[var(--oya-text)] mb-2">
          {initialDraft.mode === 'edit' ? 'Edit details' : 'Is this right?'}
        </h1>
        <p className="text-[16px] text-[var(--oya-muted)] mb-6">
          Fix anything we got wrong. Parts we guessed are{' '}
          <mark className="bg-[#f5ee9e] text-[#17253a] px-1.5 py-0.5 rounded-[8px]">
            marked like this
          </mark>
          .
        </p>

        <div className="space-y-4">
          {/* Name, Type & Organisation card */}
          <section className="bg-[var(--oya-surface)] rounded-[20px] p-4 space-y-4">
            <div>
              <label htmlFor="confirm-title" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Name
              </label>
              <input
                id="confirm-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] px-3.5 py-2.5 text-[16px] focus:outline-none focus:border-[#246eb9] ${
                  !title.trim()
                    ? 'bg-[#f5ee9e] text-[#17253a] placeholder:text-[#4e5a6a]'
                    : 'bg-[var(--oya-bg)] text-[var(--oya-text)]'
                }`}
              />
            </div>

            <div>
              <label htmlFor="confirm-type" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Type
              </label>
              <select
                id="confirm-type"
                value={category}
                onChange={(e) => setCategory(e.target.value as OpportunityCategory)}
                className="w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] focus:outline-none focus:border-[#246eb9]"
              >
                <option value="scholarship">Scholarship</option>
                <option value="internship">Internship</option>
                <option value="job">Job</option>
                <option value="grant">Grant</option>
                <option value="fellowship">Fellowship</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label htmlFor="confirm-org" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Organisation
              </label>
              <input
                id="confirm-org"
                type="text"
                value={organisation}
                onChange={(e) => setOrganisation(e.target.value)}
                placeholder="Sponsor or company name"
                className="w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]"
              />
            </div>
          </section>

          {/* Deadline confirmation card */}
          <section className="bg-[var(--oya-surface)] rounded-[20px] p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="font-heading text-[16px] text-[var(--oya-text)]">Deadline</h2>
              <span className="font-heading text-[16px] text-[var(--oya-text)] tabular-nums">
                {countdown.kind === 'none'
                  ? 'No date'
                  : countdown.isClosed
                    ? 'Closed'
                    : `${countdown.value} ${countdown.unit}`}
              </span>
            </div>

            {formattedDatePart ? (
              <div className="font-heading text-[24px] leading-snug text-[var(--oya-text)] mb-2">
                <span
                  className={
                    isLowConfidence && !initialDraft.defaultedTime
                      ? 'bg-[#f5ee9e] text-[#17253a] px-1 rounded-[8px]'
                      : ''
                  }
                >
                  {formattedDatePart.dateLabel},
                </span>{' '}
                <span
                  className={
                    isLowConfidence && (initialDraft.defaultedTime || !userEditedDeadline)
                      ? 'bg-[#f5ee9e] text-[#17253a] px-1 rounded-[8px] inline-block'
                      : 'inline-block'
                  }
                >
                  {formattedDatePart.timeLabel}
                </span>
              </div>
            ) : (
              <div className="mb-2">
                <span className="inline-block font-heading text-[22px] bg-[#f5ee9e] text-[#17253a] px-2 py-0.5 rounded-[8px]">
                  No closing date found
                </span>
              </div>
            )}

            <p className="text-[16px] text-[var(--oya-muted)] leading-relaxed mb-4">
              {initialDraft.deadlineReason ? `${initialDraft.deadlineReason} ` : ''}
              {initialDraft.deadlineSourceText
                ? `We read it from "${initialDraft.deadlineSourceText}"${ignoredNote}.`
                : isMissingDate
                  ? 'Add a closing date if you know when it closes.'
                  : ''}
            </p>

            {editingDeadline && (
              <div className="bg-[var(--oya-bg)] rounded-[12px] border border-[var(--oya-border)] p-3.5 mb-4 space-y-3">
                <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasNoDeadline}
                    onChange={(e) => {
                      setHasNoDeadline(e.target.checked);
                      setUserEditedDeadline(true);
                      setDeadlineConfirmed(true);
                    }}
                    className="w-5 h-5 accent-[#246eb9]"
                  />
                  <span className="text-[16px] text-[var(--oya-text)]">
                    Rolling or no fixed deadline
                  </span>
                </label>

                {!hasNoDeadline && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="dl-date" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1">
                        Date
                      </label>
                      <input
                        id="dl-date"
                        type="date"
                        value={date}
                        onChange={(e) => {
                          setDate(e.target.value);
                          setUserEditedDeadline(true);
                          setDeadlineConfirmed(true);
                        }}
                        className="w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3 text-[16px] text-[var(--oya-text)]"
                      />
                    </div>
                    <div>
                      <label htmlFor="dl-time" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1">
                        Time
                      </label>
                      <input
                        id="dl-time"
                        type="time"
                        value={time}
                        onChange={(e) => {
                          setTime(e.target.value);
                          setUserEditedDeadline(true);
                          setDeadlineConfirmed(true);
                        }}
                        className="w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3 text-[16px] text-[var(--oya-text)]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setEditingDeadline((prev) => !prev)}
                className="min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-4 py-2 hover:border-[var(--oya-text)]"
              >
                {editingDeadline ? 'Done editing' : 'Change it'}
              </button>

              <button
                type="button"
                onClick={() => setDeadlineConfirmed(true)}
                className={`min-h-[48px] rounded-[12px] font-heading text-[16px] px-4 py-2 transition-colors ${
                  deadlineConfirmed
                    ? 'bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)] border border-[var(--oya-applied-text)]'
                    : 'bg-[var(--oya-text)] text-[var(--oya-bg)]'
                }`}
              >
                {deadlineConfirmed ? 'Confirmed' : "That's right"}
              </button>
            </div>
          </section>

          {/* Reminders preview */}
          <section
            className={`rounded-[20px] p-4 ${
              reminderSchedule.closesToday
                ? 'bg-[var(--oya-surface)] border border-[#f06543]'
                : 'bg-[var(--oya-surface)]'
            }`}
          >
            <h2 className="font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
              Your reminders
            </h2>
            {reminderSchedule.closesToday ? (
              <p role="alert" className="text-[16px] text-[#d94826] dark:text-[#ff8f73] leading-relaxed font-heading">
                {reminderSchedule.summaryText}
              </p>
            ) : (
              <p className="text-[16px] text-[var(--oya-muted)] leading-relaxed">
                {reminderSchedule.summaryText}
              </p>
            )}
          </section>

          {/* What you get */}
          <section className="bg-[var(--oya-surface)] rounded-[20px] p-4">
            <label htmlFor="confirm-benefits" className="block font-heading text-[16px] text-[var(--oya-text)] mb-2">
              What you get
            </label>
            <textarea
              id="confirm-benefits"
              rows={3}
              value={benefits}
              onChange={(e) => setBenefits(e.target.value)}
              placeholder="Tuition support, monthly stipend, mentorship..."
              className="w-full rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] p-3.5 text-[16px] leading-relaxed text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]"
            />
          </section>

          {/* Can you apply? */}
          <section className="bg-[var(--oya-surface)] rounded-[20px] p-4 space-y-3">
            <h2 className="font-heading text-[16px] text-[var(--oya-text)]">
              Can you apply?
            </h2>

            {eligibility.length > 0 ? (
              <ul className="space-y-3">
                {eligibility.map((item, idx) => (
                  <li key={`${item.requirement}-${idx}`} className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center mt-0.5 ${
                          item.status === 'match'
                            ? 'bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)]'
                            : item.status === 'mismatch'
                              ? 'bg-[#f06543] text-[#17253a]'
                              : 'bg-[#f5ee9e] text-[#17253a]'
                        }`}
                      >
                        {item.status === 'match' ? (
                          <Check className="w-4 h-4" />
                        ) : (
                          <HelpCircle className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="font-heading text-[16px] text-[var(--oya-text)] leading-snug">
                          {item.requirement}
                        </p>
                        <p className="text-[16px] text-[var(--oya-muted)]">{item.note}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRequirements((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove requirement ${item.requirement}`}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[var(--oya-muted)] hover:text-[var(--oya-text)] shrink-0"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[16px] text-[var(--oya-muted)]">
                No specific requirements listed yet.
              </p>
            )}

            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={newReq}
                onChange={(e) => setNewReq(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddRequirement();
                  }
                }}
                placeholder="Add a requirement"
                aria-label="Add a requirement"
                className="flex-1 min-h-[44px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 text-[16px] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)]"
              />
              <button
                type="button"
                onClick={handleAddRequirement}
                aria-label="Add requirement"
                className="min-w-[44px] min-h-[44px] px-3.5 rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] flex items-center justify-center"
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {firstMissingProfileField && (
              <button
                type="button"
                onClick={() => onOpenProfileField(firstMissingProfileField)}
                className="min-h-[44px] text-[16px] font-heading text-[var(--oya-text)] underline underline-offset-4 text-left"
              >
                Add your {firstMissingProfileField === 'cgpa' ? 'CGPA' : firstMissingProfileField} to your profile
              </button>
            )}
          </section>

          {/* Application link */}
          <section className="bg-[var(--oya-surface)] rounded-[20px] p-4">
            <label htmlFor="confirm-url" className="block font-heading text-[16px] text-[var(--oya-text)] mb-2">
              Application link
            </label>
            <input
              id="confirm-url"
              type="url"
              value={applicationUrl}
              onChange={(e) => setApplicationUrl(e.target.value)}
              placeholder="https://..."
              className={`w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] px-3.5 py-2.5 text-[16px] focus:outline-none focus:border-[#246eb9] ${
                !applicationUrl.trim() && initialDraft.missing.includes('applicationUrl')
                  ? 'bg-[#f5ee9e] text-[#17253a] placeholder:text-[#4e5a6a]'
                  : 'bg-[var(--oya-bg)] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)]'
              }`}
            />
          </section>
        </div>

        {saveError && (
          <div
            role="alert"
            className="mt-4 rounded-[12px] bg-[var(--oya-surface)] border border-[#f06543] p-4 text-[16px] text-[var(--oya-text)]"
          >
            {saveError}
          </div>
        )}

        {!deadlineConfirmed && (
          <p className="mt-5 text-[16px] text-[var(--oya-muted)] text-center">
            Tap &ldquo;That&apos;s right&rdquo; or &ldquo;Change it&rdquo; above to confirm the deadline before saving.
          </p>
        )}

        <div className="mt-4 space-y-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave || saving}
            className={`w-full min-h-[52px] rounded-[12px] font-heading text-[16px] px-5 py-3 flex items-center justify-center transition-colors ${
              canSave
                ? 'bg-[#246eb9] text-[#fdfffc] hover:opacity-95 disabled:opacity-60'
                : 'bg-[var(--oya-border)] text-[var(--oya-muted)] cursor-not-allowed'
            }`}
          >
            {saving
              ? 'Saving...'
              : initialDraft.mode === 'edit'
                ? 'Save changes'
                : 'Save and remind me'}
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="w-full min-h-[48px] rounded-[12px] text-[var(--oya-muted)] font-heading text-[16px] px-5 py-2.5 hover:text-[var(--oya-text)]"
          >
            {initialDraft.mode === 'edit' ? 'Cancel' : "Don't save"}
          </button>
        </div>
      </div>
    </div>
  );
}

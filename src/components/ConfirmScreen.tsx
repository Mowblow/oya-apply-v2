import { useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import {
  buildDeadlineUtcIso,
  checkProfileEligibility,
  computeReminderSchedule,
  getCountdownDisplay,
  groupOpportunities,
  MAX_ELIGIBILITY_RULES,
  normalizeEligibilityAndSkills,
  parseChecklistItem,
  separateLegacyEligibilityAndDocs,
} from '../lib/deadline';
import { useLiveNow } from '../lib/useLiveNow';
import type { EffectiveTheme } from '../lib/theme';
import type {
  DeadlineConfidence,
  EligibilityOverrideValue,
  ExtractionResult,
  Opportunity,
  OpportunityCategory,
  OtherDateItem,
  SourceType,
  UserProfile,
} from '../types';
import { AppShell } from './AppShell';
import {
  AddRow,
  Button,
  Card,
  CardTitle,
  CheckIcon,
  ChevronLeftIcon,
  FieldGroup,
  FieldLabel,
  GuessedHighlight,
  HelpCircleIcon,
  Input,
  MailIcon,
  PageHeading,
  Select,
  StatusIcon,
  TagChip,
  XIcon,
} from './ui';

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
  eligibility: string[];
  eligibilityOverrides?: Record<string, EligibilityOverrideValue>;
  skills: string[];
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

  const normalized = normalizeEligibilityAndSkills({
    category: extraction.category || 'other',
    eligibility: extraction.eligibility || [],
    skills: extraction.skills || [],
    requirements: extraction.requirements || [],
  });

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
    eligibility: normalized.eligibility,
    eligibilityOverrides: {},
    skills: normalized.skills,
    requirements: normalized.requirements,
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

  const separated = separateLegacyEligibilityAndDocs(opp);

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
    eligibility: separated.eligibility,
    eligibilityOverrides: opp.eligibilityOverrides ? { ...opp.eligibilityOverrides } : {},
    skills: separated.skills,
    requirements: separated.requirements,
    applicationUrl: opp.applicationUrl,
    sourceType: opp.sourceType,
    rawInput: opp.rawInput,
    missing: [],
  };
}

interface ConfirmScreenProps {
  initialDraft: ConfirmDraft;
  profile: UserProfile | null;
  opportunities?: Opportunity[];
  effectiveTheme?: EffectiveTheme;
  onToggleTheme?: () => void;
  onNavigate?: (nav: 'tracker' | 'applied' | 'profile') => void;
  onOpenAdd?: () => void;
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
    eligibility: string[];
    eligibilityOverrides: Record<string, EligibilityOverrideValue>;
    skills: string[];
    requirements: string[];
    applicationUrl: string;
    sourceType: SourceType;
    rawInput: string;
  }) => Promise<void>;
}

function formatReminderList(dates: string[]): string {
  if (dates.length === 0) return '';
  if (dates.length === 1) return dates[0];
  if (dates.length === 2) return `${dates[0]} and ${dates[1]}`;
  return `${dates.slice(0, -1).join(', ')} and ${dates[dates.length - 1]}`;
}

export function ConfirmScreen({
  initialDraft,
  profile,
  opportunities = [],
  effectiveTheme = 'light',
  onToggleTheme = () => {},
  onNavigate,
  onOpenAdd,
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
  const [benefits] = useState(initialDraft.benefits);
  const [eligibilityItems, setEligibilityItems] = useState<string[]>(initialDraft.eligibility);
  const [eligibilityOverrides, setEligibilityOverrides] = useState<
    Record<string, EligibilityOverrideValue>
  >(initialDraft.eligibilityOverrides || {});
  const [newEligibility, setNewEligibility] = useState('');
  const [skills, setSkills] = useState<string[]>(initialDraft.skills || []);
  const [newSkill, setNewSkill] = useState('');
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

  const nowIso = useLiveNow([builtDeadline.deadlineAtIso]);

  const countdown = useMemo(
    () => getCountdownDisplay(builtDeadline.deadlineAtIso, userTimezone, nowIso),
    [builtDeadline.deadlineAtIso, userTimezone, nowIso]
  );

  const reminderSchedule = useMemo(
    () => computeReminderSchedule(builtDeadline.deadlineAtIso, userTimezone),
    [builtDeadline.deadlineAtIso, userTimezone]
  );

  const eligibilityChecks = useMemo(
    () => checkProfileEligibility(eligibilityItems, profile, eligibilityOverrides),
    [eligibilityItems, profile, eligibilityOverrides]
  );

  const totalRules = eligibilityChecks.length;
  const metCount = eligibilityChecks.filter((c) => c.status === 'meets').length;
  const unsureCount = eligibilityChecks.filter((c) => c.status === 'unsure').length;
  const failCount = eligibilityChecks.filter((c) => c.status === 'does_not_meet').length;

  const overallState: 'meets' | 'does_not_meet' | 'unsure' | 'none' =
    totalRules === 0
      ? 'none'
      : failCount > 0
        ? 'does_not_meet'
        : unsureCount > 0
          ? 'unsure'
          : 'meets';

  const isLowConfidence =
    initialDraft.deadlineConfidence === 'low' && !userEditedDeadline;
  const isTimeGuessed =
    (initialDraft.defaultedTime || isLowConfidence) && !userEditedDeadline && !hasNoDeadline;
  const isDateGuessed =
    isLowConfidence && !initialDraft.defaultedTime && !userEditedDeadline && !hasNoDeadline;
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
      timeLabel: dt.toFormat('h:mma').toLowerCase(),
      zoneLabel: `${city} time`,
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

  const reminderDatesText = useMemo(() => {
    if (!builtDeadline.deadlineAtIso || reminderSchedule.upcoming.length === 0) return null;
    const formatted = reminderSchedule.upcoming.map((slot) =>
      DateTime.fromISO(slot.sendAtIso, { zone: 'utc' })
        .setZone(userTimezone)
        .toFormat('ccc d MMM')
    );
    return formatReminderList(formatted);
  }, [builtDeadline.deadlineAtIso, reminderSchedule.upcoming, userTimezone]);

  const handleToggleRuleAnswer = (ruleKey: string, choice: EligibilityOverrideValue) => {
    setEligibilityOverrides((prev) => {
      const next = { ...prev };
      if (next[ruleKey] === choice) {
        delete next[ruleKey];
      } else {
        next[ruleKey] = choice;
      }
      return next;
    });
  };

  const handleAddEligibility = () => {
    const trimmed = newEligibility.trim();
    if (!trimmed) return;
    setEligibilityItems((prev) => [...prev, trimmed].slice(0, MAX_ELIGIBILITY_RULES));
    setNewEligibility('');
  };

  const handleAddSkill = () => {
    const trimmed = newSkill.trim();
    if (!trimmed) return;
    if (!skills.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setSkills((prev) => [...prev, trimmed].slice(0, 25));
    }
    setNewSkill('');
  };

  const handleAddRequirement = () => {
    const trimmed = newReq.trim();
    if (!trimmed) return;
    setRequirements((prev) => [...prev, trimmed].slice(0, 25));
    setNewReq('');
  };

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
        eligibility: eligibilityItems
          .map((e) => e.trim())
          .filter(Boolean)
          .slice(0, MAX_ELIGIBILITY_RULES),
        eligibilityOverrides,
        skills:
          category === 'job'
            ? skills.map((s) => s.trim()).filter(Boolean)
            : category === 'internship'
              ? initialDraft.skills
              : [],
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

  const firstMissingProfileField = eligibilityChecks.find(
    (e) => e.missingProfileField
  )?.missingProfileField;

  const groupedOpps = groupOpportunities(opportunities, nowIso);
  const trackerCount =
    groupedOpps.thisWeek.length + groupedOpps.later.length + groupedOpps.closed.length;
  const appliedCount = opportunities.filter((o) => o.status === 'applied').length;

  const showSkillsSection = category === 'job';
  const showHowToApply =
    Boolean(applicationUrl.trim()) || initialDraft.missing.includes('applicationUrl');

  // Ready-to-save summary bullets (using only existing state/data)
  const readyItems: Array<{ kind: 'vanilla' | 'ring'; text: string }> = [];
  if (hasNoDeadline) {
    readyItems.push({ kind: 'vanilla', text: 'No closing date added' });
  } else if (isTimeGuessed && !deadlineConfirmed) {
    readyItems.push({ kind: 'vanilla', text: 'Deadline time was guessed' });
  } else if (isDateGuessed && !deadlineConfirmed) {
    readyItems.push({ kind: 'vanilla', text: 'Deadline date needs checking' });
  } else if (initialDraft.defaultedTime && !userEditedDeadline) {
    readyItems.push({ kind: 'vanilla', text: 'Deadline time was guessed' });
  } else if (!deadlineConfirmed) {
    readyItems.push({ kind: 'vanilla', text: 'Confirm the deadline' });
  }
  if (unsureCount > 0) {
    readyItems.push({
      kind: 'vanilla',
      text: `${unsureCount} ${unsureCount === 1 ? 'rule' : 'rules'} to check`,
    });
  }
  if (requirements.length > 0) {
    readyItems.push({
      kind: 'ring',
      text: `${requirements.length} ${requirements.length === 1 ? 'thing' : 'things'} to prepare`,
    });
  }

  return (
    <AppShell
      activeNav="add"
      onNavigate={(nav) => {
        if (onNavigate) {
          onNavigate(nav);
        } else {
          onCancel();
        }
      }}
      onOpenAdd={() => {
        if (onOpenAdd) {
          onOpenAdd();
        } else {
          onBack();
        }
      }}
      trackerCount={trackerCount}
      appliedCount={appliedCount}
      profile={profile}
      effectiveTheme={effectiveTheme}
      onToggleTheme={onToggleTheme}
      hideMobileBottomNav
    >
      <div className="max-w-[1040px] pb-[136px] min-[900px]:pb-4">
        {/* Back link */}
        <button
          type="button"
          onClick={onBack}
          className="-ml-1.5 mb-3 inline-flex min-h-[44px] items-center gap-1 pr-3 text-[16px] font-bold text-[var(--text)] transition-opacity hover:opacity-80"
        >
          <ChevronLeftIcon className="h-5 w-5" strokeWidth={2.25} />
          <span>Back</span>
        </button>

        {/* Heading & subline */}
        <PageHeading before="Check and " accentWord="save" />
        <p className="m-0 mt-2 text-[18px] leading-[1.45] text-[var(--muted)]">
          Fix anything we got wrong. Parts we guessed are{' '}
          <GuessedHighlight>marked like this</GuessedHighlight>.
        </p>

        {/* Two-column wrap layout */}
        <div className="mt-7 flex flex-wrap items-start gap-6">
          {/* Main column */}
          <div className="flex min-w-0 flex-[1_1_560px] flex-col gap-4">
            {/* 1. The opportunity */}
            <Card animate delayMs={0}>
              <CardTitle as="h2">The opportunity</CardTitle>

              <FieldGroup>
                <FieldLabel htmlFor="confirm-title">Name</FieldLabel>
                <Input
                  id="confirm-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className={
                    !title.trim()
                      ? '!bg-[#f5ee9e] !text-[#17253a] placeholder:!text-[#4e5a6a]'
                      : ''
                  }
                />
              </FieldGroup>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
                <FieldGroup>
                  <FieldLabel htmlFor="confirm-type">Type</FieldLabel>
                  <Select
                    id="confirm-type"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as OpportunityCategory)}
                  >
                    <option value="scholarship">Scholarship</option>
                    <option value="internship">Internship</option>
                    <option value="job">Job</option>
                    <option value="grant">Grant</option>
                    <option value="fellowship">Fellowship</option>
                    <option value="other">Other</option>
                  </Select>
                </FieldGroup>

                <FieldGroup>
                  <FieldLabel htmlFor="confirm-org">Organisation</FieldLabel>
                  <Input
                    id="confirm-org"
                    type="text"
                    value={organisation}
                    onChange={(e) => setOrganisation(e.target.value)}
                    placeholder="Sponsor or company name"
                  />
                </FieldGroup>
              </div>
            </Card>

            {/* 2. Deadline */}
            <Card animate delayMs={60}>
              <div className="flex items-baseline justify-between gap-3">
                <CardTitle as="h2">Deadline</CardTitle>
                <span className="whitespace-nowrap text-[15px] font-bold text-[var(--text)] tabular-nums">
                  {countdown.liveText}
                </span>
              </div>

              {formattedDatePart ? (
                <div className="font-heading text-[clamp(24px,2.4vw,32px)] font-extrabold leading-[1.2] text-[var(--text)] tabular-nums">
                  {isDateGuessed ? (
                    <GuessedHighlight>{formattedDatePart.dateLabel}</GuessedHighlight>
                  ) : (
                    <span>{formattedDatePart.dateLabel}</span>
                  )}
                  <span>, </span>
                  {isTimeGuessed ? (
                    <GuessedHighlight className="inline-block">
                      {formattedDatePart.timeLabel}
                    </GuessedHighlight>
                  ) : (
                    <span>{formattedDatePart.timeLabel}</span>
                  )}{' '}
                  <span>{formattedDatePart.zoneLabel}</span>
                </div>
              ) : (
                <div>
                  <GuessedHighlight className="inline-block font-heading text-[clamp(22px,2.2vw,28px)] font-extrabold">
                    No closing date found
                  </GuessedHighlight>
                </div>
              )}

              {(initialDraft.deadlineReason ||
                initialDraft.deadlineSourceText ||
                isMissingDate ||
                (initialDraft.defaultedTime && !userEditedDeadline)) && (
                <p className="m-0 text-[15px] leading-[1.5] text-[var(--muted)]">
                  {initialDraft.deadlineSourceText
                    ? `We read it from "${initialDraft.deadlineSourceText}"${ignoredNote}.`
                    : isMissingDate
                      ? 'Add a closing date if you know when it closes.'
                      : ''}
                  {initialDraft.deadlineReason
                    ? ` ${initialDraft.deadlineReason}`
                    : initialDraft.defaultedTime && !userEditedDeadline && !hasNoDeadline
                      ? ' No time was given, so we picked 11:59pm.'
                      : ''}
                </p>
              )}

              {editingDeadline && (
                <div className="flex flex-col gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={hasNoDeadline}
                      onChange={(e) => {
                        setHasNoDeadline(e.target.checked);
                        setUserEditedDeadline(true);
                        setDeadlineConfirmed(true);
                      }}
                      className="h-5 w-5 accent-[#246eb9]"
                    />
                    <span className="text-[16px] text-[var(--text)]">
                      Rolling or no fixed deadline
                    </span>
                  </label>

                  {!hasNoDeadline && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FieldGroup>
                        <FieldLabel htmlFor="dl-date">Date</FieldLabel>
                        <Input
                          id="dl-date"
                          type="date"
                          value={date}
                          onChange={(e) => {
                            setDate(e.target.value);
                            setUserEditedDeadline(true);
                            setDeadlineConfirmed(true);
                          }}
                        />
                      </FieldGroup>
                      <FieldGroup>
                        <FieldLabel htmlFor="dl-time">Time</FieldLabel>
                        <Input
                          id="dl-time"
                          type="time"
                          value={time}
                          onChange={(e) => {
                            setTime(e.target.value);
                            setUserEditedDeadline(true);
                            setDeadlineConfirmed(true);
                          }}
                        />
                      </FieldGroup>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                <Button
                  variant="secondary"
                  onClick={() => setEditingDeadline((prev) => !prev)}
                  className="flex-1 min-w-[140px]"
                >
                  {editingDeadline ? 'Done editing' : 'Change it'}
                </Button>

                <button
                  type="button"
                  aria-pressed={deadlineConfirmed}
                  onClick={() => setDeadlineConfirmed(true)}
                  className={`inline-flex min-h-[52px] min-w-[140px] flex-1 items-center justify-center gap-2 rounded-[14px] border-[1.5px] px-5 text-[17px] font-bold leading-none transition-colors duration-150 ${
                    deadlineConfirmed
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
                      : 'border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--surface)]'
                  }`}
                >
                  <CheckIcon className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} />
                  <span>Looks right</span>
                </button>
              </div>

              <p className="m-0 flex items-start gap-2.5 text-[15px] leading-[1.45] text-[var(--muted)]">
                <MailIcon className="mt-[2px] h-[18px] w-[18px] shrink-0 text-[var(--muted)]" />
                <span>
                  <strong className="font-bold text-[var(--text)]">Reminders:</strong>{' '}
                  {reminderDatesText
                    ? `by email on ${reminderDatesText}, at 9am.`
                    : reminderSchedule.summaryText}
                </span>
              </p>
            </Card>

            {/* 3. Can you apply? */}
            <Card animate delayMs={120}>
              <CardTitle as="h2">Can you apply?</CardTitle>

              {/* Overall result panel */}
              {overallState === 'unsure' && (
                <div className="flex items-start gap-3 rounded-[16px] bg-[#f5ee9e] p-4 text-[#17253a]">
                  <HelpCircleIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#17253a]" />
                  <div className="min-w-0">
                    <p className="m-0 font-heading text-[20px] font-extrabold leading-[1.2]">
                      Check {unsureCount} {unsureCount === 1 ? 'rule' : 'rules'}
                    </p>
                    <p className="m-0 mt-1 text-[16px] leading-[1.4] text-[#17253a]/90">
                      You meet {metCount} of {totalRules} {totalRules === 1 ? 'rule' : 'rules'}. Tell us about{' '}
                      {unsureCount === 1 ? 'the last one' : 'the rest'}.
                    </p>
                  </div>
                </div>
              )}

              {overallState === 'meets' && (
                <div className="flex items-start gap-3 rounded-[16px] border-2 border-[#4cb944] bg-[var(--card)] p-4 text-[var(--text)]">
                  <StatusIcon status="meets" className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="m-0 font-heading text-[20px] font-extrabold leading-[1.2]">
                      You qualify
                    </p>
                    <p className="m-0 mt-1 text-[16px] leading-[1.4] text-[var(--muted)]">
                      You meet all {totalRules} {totalRules === 1 ? 'rule' : 'rules'}.
                    </p>
                  </div>
                </div>
              )}

              {overallState === 'does_not_meet' && (
                <div className="flex items-start gap-3 rounded-[16px] border-[1.5px] border-[var(--borderStrong)] bg-[var(--card)] p-4 text-[var(--text)]">
                  <StatusIcon status="does_not_meet" className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="m-0 font-heading text-[20px] font-extrabold leading-[1.2]">
                      You don&apos;t qualify
                    </p>
                    <p className="m-0 mt-1 text-[16px] leading-[1.4] text-[var(--muted)]">
                      {failCount === 1
                        ? "1 rule doesn't match your profile."
                        : `${failCount} rules don't match your profile.`}
                    </p>
                  </div>
                </div>
              )}

              {overallState === 'none' && (
                <div className="rounded-[16px] bg-[var(--surface)] p-4 text-[16px] text-[var(--muted)]">
                  No eligibility rules listed yet.
                </div>
              )}

              {/* Per-rule rows */}
              {eligibilityChecks.length > 0 && (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {eligibilityChecks.map((item) => {
                    const origIdx = eligibilityItems.indexOf(item.requirement);
                    const explicitOverride = eligibilityOverrides[item.key];
                    const meetsSelected =
                      explicitOverride === 'meets' ||
                      (!explicitOverride && item.status === 'meets');
                    const doesntSelected =
                      explicitOverride === 'does_not_meet' ||
                      (!explicitOverride && item.status === 'does_not_meet');

                    return (
                      <li
                        key={item.key}
                        className="flex flex-col gap-3 rounded-[16px] border border-[var(--border)] bg-[var(--card)] p-[14px]"
                      >
                        <div className="flex items-start gap-3">
                          <StatusIcon status={item.status} />
                          <div className="min-w-0 flex-1 pt-0.5">
                            <p className="m-0 text-[16px] font-bold leading-[1.35] text-[var(--text)]">
                              {item.requirement}
                            </p>
                            {item.note && (
                              <p className="m-0 mt-1 text-[15px] leading-[1.35] text-[var(--muted)]">
                                {item.note}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEligibilityItems((prev) =>
                                prev.filter((_, i) => i !== origIdx)
                              );
                              setEligibilityOverrides((prev) => {
                                const next = { ...prev };
                                delete next[item.key];
                                return next;
                              });
                            }}
                            aria-label={`Remove eligibility rule ${item.requirement}`}
                            className="-mr-1.5 -mt-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)]"
                          >
                            <XIcon className="h-[18px] w-[18px]" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-2 pl-[44px]">
                          <button
                            type="button"
                            aria-pressed={meetsSelected}
                            onClick={() => handleToggleRuleAnswer(item.key, 'meets')}
                            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] px-4 text-[15px] font-bold leading-none transition-colors duration-150 ${
                              meetsSelected
                                ? 'border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
                                : 'border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--surface)]'
                            }`}
                          >
                            {meetsSelected && (
                              <CheckIcon className="h-4 w-4 shrink-0" strokeWidth={2.75} />
                            )}
                            <span>I meet this</span>
                          </button>

                          <button
                            type="button"
                            aria-pressed={doesntSelected}
                            onClick={() =>
                              handleToggleRuleAnswer(item.key, 'does_not_meet')
                            }
                            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] px-4 text-[15px] font-bold leading-none transition-colors duration-150 ${
                              doesntSelected
                                ? 'border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
                                : 'border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--surface)]'
                            }`}
                          >
                            {doesntSelected && (
                              <CheckIcon className="h-4 w-4 shrink-0" strokeWidth={2.75} />
                            )}
                            <span>I don&apos;t</span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {eligibilityItems.length < MAX_ELIGIBILITY_RULES && (
                <AddRow
                  value={newEligibility}
                  onChange={setNewEligibility}
                  onAdd={handleAddEligibility}
                  placeholder="Add an eligibility rule"
                  inputAriaLabel="Add an eligibility rule"
                  addAriaLabel="Add eligibility rule"
                />
              )}

              {firstMissingProfileField && (
                <div>
                  <button
                    type="button"
                    onClick={() => onOpenProfileField(firstMissingProfileField)}
                    className="inline-flex min-h-[44px] items-center text-left text-[15px] font-bold text-[var(--link)] underline underline-offset-4"
                  >
                    Add your{' '}
                    {firstMissingProfileField === 'cgpa'
                      ? 'CGPA'
                      : firstMissingProfileField === 'educationLevel'
                        ? 'education level'
                        : firstMissingProfileField}{' '}
                    to your profile
                  </button>
                </div>
              )}
            </Card>

            {/* 4. Skills they want (Job only) */}
            {showSkillsSection && (
              <Card animate delayMs={180}>
                <CardTitle as="h2">Skills they want</CardTitle>

                {skills.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {skills.map((skill, idx) => (
                      <TagChip
                        key={`${skill}-${idx}`}
                        onRemove={() =>
                          setSkills((prev) => prev.filter((_, i) => i !== idx))
                        }
                        removeLabel={`Remove skill ${skill}`}
                      >
                        {skill}
                      </TagChip>
                    ))}
                  </div>
                )}

                <AddRow
                  value={newSkill}
                  onChange={setNewSkill}
                  onAdd={handleAddSkill}
                  placeholder="Add a skill"
                  inputAriaLabel="Add a skill"
                  addAriaLabel="Add skill"
                />

                <p className="m-0 text-[14px] text-[var(--muted)]">Shown for jobs only.</p>
              </Card>
            )}

            {/* 5. What you need */}
            <Card animate delayMs={240}>
              <CardTitle as="h2">What you need</CardTitle>

              {requirements.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {requirements.map((req, idx) => {
                    const parsed = parseChecklistItem(req);
                    return (
                      <li
                        key={`${req}-${idx}`}
                        className="flex min-h-[56px] items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--card)] pl-[14px] pr-1.5 py-2.5"
                      >
                        <span
                          aria-hidden="true"
                          className="h-[26px] w-[26px] shrink-0 rounded-[8px] border-2 border-[var(--borderStrong)] bg-transparent"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[17px] leading-[1.35] text-[var(--text)]">
                            {parsed.label}
                          </p>
                          {parsed.detail && (
                            <p className="m-0 mt-0.5 text-[14px] leading-[1.35] text-[var(--muted)]">
                              {parsed.detail}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setRequirements((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Remove item ${parsed.label}`}
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)]"
                        >
                          <XIcon className="h-[18px] w-[18px]" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="flex flex-col gap-1 text-[16px] leading-[1.5] text-[var(--muted)]">
                  <p className="m-0">
                    The post doesn&apos;t list required documents. Check the official page.
                  </p>
                  {applicationUrl.trim() && (
                    <a
                      href={applicationUrl.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all font-bold text-[var(--link)] underline underline-offset-4"
                    >
                      {applicationUrl.trim()}
                    </a>
                  )}
                </div>
              )}

              <AddRow
                value={newReq}
                onChange={setNewReq}
                onAdd={handleAddRequirement}
                placeholder="Add something you need"
                inputAriaLabel="Add something you need"
                addAriaLabel="Add document or submission item"
              />
            </Card>

            {/* 6. How to apply (only shown when link exists or flagged missing) */}
            {showHowToApply && (
              <Card animate delayMs={300}>
                <CardTitle as="h2">How to apply</CardTitle>

                <FieldGroup>
                  <FieldLabel htmlFor="confirm-url">Application link</FieldLabel>
                  <Input
                    id="confirm-url"
                    type="url"
                    value={applicationUrl}
                    onChange={(e) => setApplicationUrl(e.target.value)}
                    placeholder="https://..."
                    className={
                      !applicationUrl.trim() &&
                      initialDraft.missing.includes('applicationUrl')
                        ? '!bg-[#f5ee9e] !text-[#17253a] placeholder:!text-[#4e5a6a]'
                        : ''
                    }
                  />
                </FieldGroup>
              </Card>
            )}

            {saveError && (
              <div
                role="alert"
                className="rounded-[16px] border border-[var(--borderStrong)] bg-[var(--surface)] p-4 text-[16px] text-[var(--text)]"
              >
                {saveError}
              </div>
            )}
          </div>

          {/* Desktop sticky right column */}
          <aside
            aria-label="Ready to save"
            className="hidden min-[900px]:sticky min-[900px]:top-6 min-[900px]:flex min-[900px]:flex-[0_1_320px] min-[900px]:flex-col min-[900px]:gap-4 min-[900px]:rounded-[24px] min-[900px]:border min-[900px]:border-[var(--border)] min-[900px]:bg-[var(--card)] min-[900px]:p-6"
          >
            <CardTitle as="h2">Ready to save?</CardTitle>

            {readyItems.length > 0 ? (
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {readyItems.map((item) => (
                  <li
                    key={item.text}
                    className="flex items-center gap-2.5 text-[15px] leading-[1.35] text-[var(--text)]"
                  >
                    {item.kind === 'vanilla' ? (
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#f5ee9e] border border-[#17253a]/20"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px] border-[var(--borderStrong)]"
                      />
                    )}
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-[15px] leading-[1.45] text-[var(--muted)]">
                Everything looks checked and ready.
              </p>
            )}

            {!deadlineConfirmed && (
              <p className="m-0 text-[14px] leading-[1.4] text-[var(--muted)]">
                Tap &ldquo;Looks right&rdquo; or &ldquo;Change it&rdquo; to confirm the deadline before saving.
              </p>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <Button
                variant="primary"
                fullWidth
                disabled={!canSave || saving}
                onClick={handleSave}
              >
                {saving ? 'Saving...' : 'Save to tracker'}
              </Button>
              <Button variant="text" fullWidth onClick={onCancel} className="!text-[var(--text)]">
                Discard
              </Button>
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile fixed bottom action bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 border-t border-[var(--border)] bg-[var(--bg)] px-5 pt-3 pb-[calc(16px+env(safe-area-inset-bottom,0px))] min-[900px]:hidden">
        {!deadlineConfirmed && (
          <p className="m-0 text-center text-[13px] leading-[1.3] text-[var(--muted)]">
            Confirm the deadline above before saving.
          </p>
        )}
        <Button
          variant="primary"
          fullWidth
          disabled={!canSave || saving}
          onClick={handleSave}
        >
          {saving ? 'Saving...' : 'Save to tracker'}
        </Button>
        <Button variant="text" onClick={onCancel} className="!min-h-[40px] !text-[var(--text)]">
          Discard
        </Button>
      </div>
    </AppShell>
  );
}

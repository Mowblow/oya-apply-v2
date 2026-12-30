import { useContext, useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import {
  checkProfileEligibility,
  computeReminderSchedule,
  formatCategoryLabel,
  formatDeadlineShort,
  getCountdownDisplay,
  groupOpportunities,
  parseChecklistItem,
  separateLegacyEligibilityAndDocs,
  type CountdownDisplay,
} from '../lib/deadline';
import { useLiveNow } from '../lib/useLiveNow';
import type { EffectiveTheme } from '../lib/theme';
import type {
  EligibilityOverrideValue,
  Opportunity,
  Reminder,
  ReminderKind,
  UserProfile,
} from '../types';
import { AppShell, AppShellExtrasContext } from './AppShell';
import {
  Button,
  Card,
  CardTitle,
  CheckIcon,
  ChecklistRow,
  ChevronLeftIcon,
  ExternalLinkIcon,
  HelpCircleIcon,
  MailIcon,
  ProgressBar,
  StatusIcon,
  TagChip,
  getButtonClasses,
} from './ui';

interface DetailScreenProps {
  opportunity: Opportunity;
  reminders: Reminder[];
  opportunities?: Opportunity[];
  profile: UserProfile | null;
  effectiveTheme?: EffectiveTheme;
  onToggleTheme?: () => void;
  onNavigate?: (nav: 'tracker' | 'applied' | 'profile') => void;
  onOpenAdd?: () => void;
  onBack: () => void;
  onEdit: (opp: Opportunity) => void;
  onToggleApplied: (opp: Opportunity, nextApplied: boolean) => Promise<void>;
  onDelete: (opp: Opportunity) => Promise<void>;
  onToggleRequirement: (opp: Opportunity, requirement: string) => Promise<void>;
  onSetEligibilityOverride?: (
    opp: Opportunity,
    ruleKey: string,
    choice: EligibilityOverrideValue | null
  ) => Promise<void>;
  onSendTestReminder: (
    opp: Opportunity
  ) => Promise<{ ok: boolean; sentTo?: string; subject?: string; message?: string }>;
}

function buildHeroAriaLabel(countdown: CountdownDisplay, closedDateLabel: string): string {
  if (countdown.kind === 'closed') {
    return closedDateLabel ? `Closed ${closedDateLabel}` : 'Closed';
  }
  if (countdown.kind === 'none') {
    return 'No deadline set';
  }
  if (countdown.kind === 'days') {
    return countdown.liveText;
  }
  if (countdown.kind === 'soon' && countdown.parts && countdown.parts.length >= 4) {
    const d = Number(countdown.parts[0].num);
    const h = Number(countdown.parts[1].num);
    const m = Number(countdown.parts[2].num);
    const s = Number(countdown.parts[3].num);
    return `${d} ${d === 1 ? 'day' : 'days'} ${h} ${h === 1 ? 'hour' : 'hours'} ${m} ${m === 1 ? 'minute' : 'minutes'} ${s} ${s === 1 ? 'second' : 'seconds'} left`;
  }
  return countdown.liveText;
}

export function DetailScreen({
  opportunity,
  reminders,
  opportunities = [],
  profile,
  effectiveTheme = 'light',
  onToggleTheme = () => {},
  onNavigate,
  onOpenAdd,
  onBack,
  onEdit,
  onToggleApplied,
  onDelete,
  onToggleRequirement,
  onSendTestReminder,
}: DetailScreenProps) {
  const tz = profile?.timezone || 'Africa/Lagos';
  const [toggling, setToggling] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showAllEligibility, setShowAllEligibility] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const extras = useContext(AppShellExtrasContext);
  const isAdmin = extras.isAdmin === true;
  const isApplied = opportunity.status === 'applied';
  const nowIso = useLiveNow(isApplied ? [] : [opportunity.deadlineAt]);

  const countdown = useMemo(
    () => getCountdownDisplay(opportunity.deadlineAt, tz, nowIso),
    [opportunity.deadlineAt, tz, nowIso]
  );

  const separated = useMemo(
    () => separateLegacyEligibilityAndDocs(opportunity),
    [opportunity]
  );

  const eligibilityChecks = useMemo(
    () =>
      checkProfileEligibility(
        separated.eligibility,
        profile,
        opportunity.eligibilityOverrides
      ),
    [separated.eligibility, profile, opportunity.eligibilityOverrides]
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

  const visibleEligibilityChecks = showAllEligibility
    ? eligibilityChecks
    : eligibilityChecks.slice(0, 3);

  const completedSet = useMemo(
    () => new Set(opportunity.completedRequirements || []),
    [opportunity.completedRequirements]
  );

  const checklistItems = useMemo(
    () =>
      separated.requirements.map((raw) => ({
        raw,
        ...parseChecklistItem(raw),
      })),
    [separated.requirements]
  );

  const readyCount = useMemo(
    () => checklistItems.filter((item) => completedSet.has(item.raw)).length,
    [checklistItems, completedSet]
  );

  const sourceLabel =
    opportunity.sourceType === 'text'
      ? 'a WhatsApp message'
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

  const appliedDateLabel = useMemo(() => {
    if (!opportunity.appliedAt) return '';
    try {
      return new Date(opportunity.appliedAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: tz,
      });
    } catch {
      return '';
    }
  }, [opportunity.appliedAt, tz]);

  const deadlineHeaderLabel = useMemo(() => {
    if (!opportunity.deadlineAt) return '';
    const dt = DateTime.fromISO(opportunity.deadlineAt, { zone: 'utc' }).setZone(tz);
    if (!dt.isValid) return '';
    const city = tz.includes('/') ? tz.split('/').pop()?.replace(/_/g, ' ') : tz;
    return `Closes ${dt.toFormat('ccc d MMM')}, ${dt.toFormat('h:mma').toLowerCase()} ${city} time`;
  }, [opportunity.deadlineAt, tz]);

  const closedDateLabel = useMemo(() => {
    if (!opportunity.deadlineAt) return '';
    const dt = DateTime.fromISO(opportunity.deadlineAt, { zone: 'utc' }).setZone(tz);
    if (!dt.isValid) return '';
    return dt.toFormat('d MMM');
  }, [opportunity.deadlineAt, tz]);

  const elapsedStats = useMemo(() => {
    if (!opportunity.deadlineAt) return null;
    const deadlineMs = Date.parse(opportunity.deadlineAt);
    const createdMs = Date.parse(opportunity.createdAt);
    const nowMs = Date.parse(nowIso);
    if (Number.isNaN(deadlineMs)) return null;
    if (Number.isNaN(createdMs) || deadlineMs <= createdMs) {
      return { pct: 50, mostGone: true };
    }
    const total = deadlineMs - createdMs;
    const elapsed = Math.max(0, Math.min(total, nowMs - createdMs));
    const rawPct = (elapsed / total) * 100;
    const visualPct = elapsed > 0 ? Math.max(4, Math.min(100, rawPct)) : 0;
    return {
      pct: visualPct,
      mostGone: rawPct >= 50,
    };
  }, [opportunity.createdAt, opportunity.deadlineAt, nowIso]);

  const nextReminderInfo = useMemo(():
    | { kind: 'message'; text: string }
    | {
        kind: 'scheduled';
        firstText: string;
        followText: string | null;
      } => {
    if (isApplied) {
      return { kind: 'message', text: 'Reminders paused because you already applied.' };
    }
    if (!opportunity.deadlineAt) {
      return { kind: 'message', text: 'No reminders yet — add a deadline to get reminded.' };
    }

    const activeStored = reminders
      .filter((r) => r.opportunityId === opportunity.id && !r.cancelledAt && !r.sentAt)
      .filter((r) => new Date(r.sendAt).getTime() > Date.now())
      .sort((a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime());

    const slots: Array<{ sendAt: string; kind: ReminderKind }> =
      activeStored.length > 0
        ? activeStored.map((r) => ({ sendAt: r.sendAt, kind: r.kind }))
        : computeReminderSchedule(opportunity.deadlineAt, tz).upcoming.map((s) => ({
            sendAt: s.sendAtIso,
            kind: s.kind,
          }));

    if (slots.length === 0) {
      return { kind: 'message', text: 'No upcoming reminders remaining.' };
    }

    const first = slots[0];
    const second = slots[1];
    const followText = second
      ? second.kind === 'day_of'
        ? 'Then on the morning it closes.'
        : `Then ${formatDeadlineShort(second.sendAt, tz)}.`
      : null;

    return {
      kind: 'scheduled',
      firstText: formatDeadlineShort(first.sendAt, tz),
      followText,
    };
  }, [isApplied, opportunity.deadlineAt, opportunity.id, reminders, tz]);

  const handleToggle = async (nextState: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      await onToggleApplied(opportunity, nextState);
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
    if (sendingTest || !isAdmin) return;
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

  const isClosedHero = !isApplied && (countdown.isClosed || opportunity.status === 'closed');
  const isTomatoHero =
    !isApplied && !isClosedHero && countdown.kind !== 'none' && countdown.isWithinThreeDays;

  const groupedOpps = groupOpportunities(opportunities, nowIso);
  const trackerCount =
    groupedOpps.thisWeek.length + groupedOpps.later.length + groupedOpps.closed.length;
  const appliedCount = opportunities.filter((o) => o.status === 'applied').length;

  const typeAndOrg = opportunity.organisation
    ? `${formatCategoryLabel(opportunity.category)} at ${opportunity.organisation}`
    : formatCategoryLabel(opportunity.category);

  const deleteConfirmPanel = (
    <div className="flex flex-col gap-3 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="m-0 text-[15px] leading-[1.4] text-[var(--text)]">
        Delete this opportunity and cancel its reminders?
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <Button
          variant="secondary"
          onClick={() => setConfirmingDelete(false)}
          className="!min-h-[44px] !px-3 !text-[15px]"
        >
          Keep it
        </Button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#f06543] px-3 text-[15px] font-bold text-[#17253a] disabled:opacity-60"
        >
          {deleting ? 'Deleting...' : 'Delete'}
        </button>
      </div>
    </div>
  );

  return (
    <AppShell
      activeNav={isApplied ? 'applied' : 'tracker'}
      onNavigate={(nav) => {
        if (onNavigate) {
          onNavigate(nav);
        } else {
          onBack();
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
      <div className="max-w-[1040px] pb-[100px] min-[900px]:pb-4">
        {/* Back link */}
        <button
          type="button"
          onClick={onBack}
          className="-ml-1.5 mb-3 inline-flex min-h-[44px] items-center gap-1 pr-3 text-[16px] font-bold text-[var(--text)] transition-opacity hover:opacity-80"
        >
          <ChevronLeftIcon className="h-5 w-5" strokeWidth={2.25} />
          <span>Tracker</span>
        </button>

        {/* Title row with Edit button & subline */}
        <div className="flex items-start justify-between gap-4">
          <h1 className="m-0 font-heading text-[clamp(30px,3.6vw,44px)] font-extrabold leading-[1.1] tracking-tight text-[var(--text)]">
            {opportunity.title}
          </h1>
          <Button
            variant="secondary"
            onClick={() => onEdit(opportunity)}
            className="!min-h-[44px] shrink-0 !px-4 !text-[15px]"
          >
            Edit
          </Button>
        </div>
        <p className="m-0 mt-2 text-[17px] leading-[1.45] text-[var(--muted)]">
          {typeAndOrg}, saved from {sourceLabel} on {savedOnLabel}
        </p>

        {/* Two-column wrap layout */}
        <div className="mt-6 flex flex-wrap items-start gap-6">
          {/* Main column */}
          <div className="flex min-w-0 flex-[1_1_560px] flex-col gap-4">
            {/* 1. Hero countdown card */}
            <section
              aria-label="Deadline countdown"
              className={`oa-rise overflow-hidden rounded-[28px] p-[clamp(24px,3vw,40px)] ${
                isTomatoHero
                  ? 'bg-[#f06543] text-[#17253a]'
                  : 'border border-[var(--border)] bg-[var(--card)] text-[var(--text)]'
              }`}
            >
              {isApplied ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-3.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-[#4cb944] text-[#4cb944]"
                    >
                      <CheckIcon className="h-6 w-6" strokeWidth={2.75} />
                    </span>
                    <p className="m-0 font-heading text-[clamp(32px,5vw,52px)] font-extrabold leading-[1.05] tracking-tight text-[var(--text)]">
                      {appliedDateLabel ? `Applied ${appliedDateLabel}` : 'Applied'}
                    </p>
                  </div>
                  {deadlineHeaderLabel && (
                    <p className="m-0 text-[16px] font-bold text-[var(--muted)]">
                      {deadlineHeaderLabel}
                    </p>
                  )}
                </div>
              ) : isClosedHero ? (
                <div className="flex flex-col gap-2">
                  <p className="m-0 font-heading text-[clamp(44px,7vw,96px)] font-extrabold leading-[0.95] tracking-[-2px] text-[var(--text)] tabular-nums">
                    {closedDateLabel ? `Closed ${closedDateLabel}` : 'Closed'}
                  </p>
                  <p className="m-0 mt-1 text-[16px] font-bold text-[var(--muted)]">
                    Deadline has passed.
                  </p>
                </div>
              ) : countdown.kind === 'none' ? (
                <div className="flex flex-col gap-2">
                  <p className="m-0 font-heading text-[clamp(40px,6vw,72px)] font-extrabold leading-[1.02] tracking-[-1px] text-[var(--text)]">
                    No deadline
                  </p>
                  <p className="m-0 text-[16px] font-bold text-[var(--muted)]">
                    Tap Edit to add a closing date
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {deadlineHeaderLabel && (
                    <p
                      className={`m-0 text-[16px] font-bold leading-[1.35] ${
                        isTomatoHero ? 'text-[#17253a]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {deadlineHeaderLabel}
                    </p>
                  )}

                  <div
                    aria-live="off"
                    aria-label={buildHeroAriaLabel(countdown, closedDateLabel)}
                    className={`flex items-baseline font-heading font-extrabold leading-[0.95] tabular-nums ${
                      countdown.kind === 'soon'
                        ? 'flex-nowrap whitespace-nowrap gap-x-[0.2em] tracking-[-0.03em] text-[clamp(28px,7.8vw,96px)]'
                        : countdown.kind === 'hours'
                          ? 'flex-wrap gap-x-[0.22em] gap-y-1 tracking-[-2px] text-[clamp(36px,7.2vw,108px)]'
                          : 'flex-wrap gap-x-[0.22em] gap-y-1 tracking-[-2px] text-[clamp(56px,8vw,120px)]'
                    }`}
                  >
                    {(countdown.parts || [{ num: countdown.value, unit: countdown.unit }]).map(
                      (part, idx) => (
                        <span
                          key={`${part.unit}-${idx}`}
                          className="inline-flex items-baseline whitespace-nowrap"
                        >
                          <span>{part.num}</span>
                          {part.unit && (
                            <span
                              className={`text-[0.45em] font-extrabold tracking-normal ${
                                countdown.kind === 'soon' ? 'ml-[0.02em]' : 'ml-[0.18em]'
                              }`}
                            >
                              {part.unit}
                            </span>
                          )}
                        </span>
                      )
                    )}
                  </div>

                  {elapsedStats && (
                    <div className="flex flex-col gap-2.5 pt-1">
                      <ProgressBar
                        value={elapsedStats.pct}
                        max={100}
                        tone={isTomatoHero ? 'tomato' : 'neutral'}
                        label="Time elapsed since saved"
                        className="!h-[10px]"
                      />
                      <p
                        className={`m-0 text-[15px] font-bold leading-[1.4] ${
                          isTomatoHero ? 'text-[#17253a]' : 'text-[var(--text)]'
                        }`}
                      >
                        Saved {savedOnLabel}.{' '}
                        {elapsedStats.mostGone
                          ? 'Most of the time has gone, so apply today.'
                          : 'Plenty of time left.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 2. What you get */}
            <Card animate delayMs={60}>
              <CardTitle as="h2">What you get</CardTitle>
              <p className="m-0 text-[17px] leading-[1.55] text-[var(--text)]">
                {opportunity.benefits || 'No benefits summary added yet.'}
              </p>
            </Card>

            {/* 3. Next reminder */}
            <Card animate delayMs={120}>
              <CardTitle as="h2">Next reminder</CardTitle>
              <div className="flex items-start gap-2.5 text-[16px] leading-[1.45] text-[var(--text)]">
                <MailIcon className="mt-[3px] h-[18px] w-[18px] shrink-0 text-[var(--text)]" />
                {nextReminderInfo.kind === 'scheduled' ? (
                  <p className="m-0">
                    <strong className="font-bold">{nextReminderInfo.firstText}</strong>, by
                    email.
                    {nextReminderInfo.followText ? ` ${nextReminderInfo.followText}` : ''}
                  </p>
                ) : (
                  <p className="m-0 text-[var(--muted)]">{nextReminderInfo.text}</p>
                )}
              </div>

              {isAdmin && (
                <div className="mt-1 flex flex-col gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div>
                    <p className="m-0 text-[16px] font-bold text-[var(--text)]">
                      Send test reminder
                    </p>
                    <p className="m-0 mt-0.5 break-all text-[15px] text-[var(--muted)]">
                      Sends only to your account email: {profile?.email || 'Not available'}
                    </p>
                  </div>
                  <div>
                    <Button
                      variant="secondary"
                      onClick={handleSendTest}
                      disabled={sendingTest}
                      className="!min-h-[44px] !px-4 !text-[15px]"
                    >
                      {sendingTest ? 'Sending reminder...' : 'Send next reminder now'}
                    </Button>
                  </div>
                  {testResult && (
                    <div
                      role={testResult.ok ? 'status' : 'alert'}
                      className="rounded-[12px] border border-[var(--borderStrong)] bg-[var(--card)] px-4 py-3 text-[15px] leading-snug text-[var(--text)]"
                    >
                      {testResult.text}
                    </div>
                  )}
                </div>
              )}
            </Card>

            {/* 4. Can you apply? (read-only) */}
            <Card animate delayMs={180}>
              <CardTitle as="h2">Can you apply?</CardTitle>

              {overallState === 'unsure' && (
                <div className="flex items-start gap-3 rounded-[16px] bg-[#f5ee9e] p-4 text-[#17253a]">
                  <HelpCircleIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#17253a]" />
                  <div className="min-w-0">
                    <p className="m-0 font-heading text-[20px] font-extrabold leading-[1.2]">
                      Unsure
                    </p>
                    <p className="m-0 mt-1 text-[16px] leading-[1.4] text-[#17253a]/90">
                      You meet {metCount} of {totalRules}{' '}
                      {totalRules === 1 ? 'rule' : 'rules'}. Check{' '}
                      {unsureCount === 1 ? 'the last one' : `${unsureCount} rules`} in the post.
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

              {eligibilityChecks.length > 0 && (
                <>
                  <ul className="m-0 flex list-none flex-col gap-3 p-0">
                    {visibleEligibilityChecks.map((item) => (
                      <li
                        key={item.key}
                        className="flex items-start gap-3 rounded-[16px] border border-[var(--border)] bg-[var(--card)] p-[14px]"
                      >
                        <StatusIcon status={item.status} />
                        <div className="min-w-0 flex-1 pt-0.5">
                          <p className="m-0 text-[16px] font-bold leading-[1.35] text-[var(--text)]">
                            {item.requirement}
                          </p>
                          {(item.note || item.status === 'unsure') && (
                            <p className="m-0 mt-1 text-[15px] leading-[1.35] text-[var(--muted)]">
                              {item.note || 'Unsure: check the official post'}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {eligibilityChecks.length > 3 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowAllEligibility((prev) => !prev)}
                        className="inline-flex min-h-[44px] items-center text-[16px] font-bold text-[var(--link)] underline underline-offset-4"
                      >
                        {showAllEligibility
                          ? 'Show fewer'
                          : `Show all (${eligibilityChecks.length})`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </Card>

            {/* 5. Skills they want (jobs only, tag chips without x) */}
            {opportunity.category === 'job' && separated.skills.length > 0 && (
              <Card animate delayMs={240}>
                <CardTitle as="h2">Skills they want</CardTitle>
                <div className="flex flex-wrap gap-2">
                  {separated.skills.map((skill) => (
                    <TagChip key={skill}>{skill}</TagChip>
                  ))}
                </div>
              </Card>
            )}

            {/* 6. What you need */}
            <Card animate delayMs={300}>
              <div className="flex items-baseline justify-between gap-3">
                <CardTitle as="h2">What you need</CardTitle>
                {checklistItems.length > 0 && (
                  <span className="shrink-0 text-[15px] font-bold text-[var(--muted)] tabular-nums">
                    {readyCount} of {checklistItems.length} ready
                  </span>
                )}
              </div>

              {checklistItems.length > 0 ? (
                <>
                  <p className="m-0 text-[15px] leading-[1.45] text-[var(--muted)]">
                    Tick things off as you get them ready. Reminder emails only list what&apos;s left.
                  </p>
                  <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                    {checklistItems.map((item, idx) => (
                      <li key={`${item.raw}-${idx}`}>
                        <ChecklistRow
                          checked={completedSet.has(item.raw)}
                          onChange={() => void onToggleRequirement(opportunity, item.raw)}
                          label={item.label}
                          detail={item.detail}
                          strikethroughWhenDone
                        />
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <div className="flex flex-col gap-1.5 text-[16px] leading-[1.5] text-[var(--muted)]">
                  <p className="m-0">
                    The post doesn&apos;t list required documents. Check the official page.
                  </p>
                  {opportunity.applicationUrl && (
                    <a
                      href={opportunity.applicationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 break-all font-bold text-[var(--link)] underline underline-offset-4"
                    >
                      <span>Open official page</span>
                      <ExternalLinkIcon className="h-4 w-4 shrink-0" />
                    </a>
                  )}
                </div>
              )}
            </Card>

            {/* 7. Deadline source */}
            {opportunity.deadlineSourceText && (
              <div className="rounded-[14px] bg-[var(--surface)] px-4 py-3.5 text-[15px] leading-[1.45] text-[var(--muted)]">
                Deadline source: &ldquo;{opportunity.deadlineSourceText}&rdquo;
              </div>
            )}

            {/* Mobile-only Remove from tracker at end of page */}
            <div className="pt-1 min-[900px]:hidden">
              {!confirmingDelete ? (
                <Button
                  variant="text"
                  onClick={() => setConfirmingDelete(true)}
                  className="!px-0 underline underline-offset-4"
                >
                  Remove from tracker
                </Button>
              ) : (
                deleteConfirmPanel
              )}
            </div>
          </div>

          {/* Desktop sticky right column */}
          <aside
            aria-label="Opportunity actions"
            className="hidden min-[900px]:sticky min-[900px]:top-6 min-[900px]:flex min-[900px]:flex-[0_1_320px] min-[900px]:flex-col min-[900px]:gap-3 min-[900px]:rounded-[24px] min-[900px]:border min-[900px]:border-[var(--border)] min-[900px]:bg-[var(--card)] min-[900px]:p-6"
          >
            {opportunity.applicationUrl ? (
              <a
                href={opportunity.applicationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={getButtonClasses('primary', true)}
              >
                <span>Open the application</span>
                <ExternalLinkIcon className="h-5 w-5 shrink-0" />
              </a>
            ) : (
              <Button variant="primary" fullWidth onClick={() => onEdit(opportunity)}>
                Add application link
              </Button>
            )}

            <Button
              variant="secondary"
              fullWidth
              disabled={toggling}
              onClick={() => void handleToggle(!isApplied)}
              aria-pressed={isApplied}
              className={
                isApplied
                  ? '!border-[var(--text)] !bg-[var(--text)] !text-[var(--inv)]'
                  : ''
              }
            >
              <CheckIcon className="h-5 w-5 shrink-0" strokeWidth={2.5} />
              <span>
                {toggling
                  ? 'Updating...'
                  : isApplied
                    ? 'Applied (Undo)'
                    : "I've applied"}
              </span>
            </Button>

            <p className="m-0 text-center text-[14px] leading-[1.4] text-[var(--muted)]">
              {isApplied
                ? 'Reminders are paused while marked applied.'
                : 'Marking it applied stops the reminders.'}
            </p>

            {!confirmingDelete ? (
              <Button
                variant="text"
                fullWidth
                onClick={() => setConfirmingDelete(true)}
              >
                Remove from tracker
              </Button>
            ) : (
              deleteConfirmPanel
            )}
          </aside>
        </div>
      </div>

      {/* Mobile fixed bottom bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2.5 border-t border-[var(--border)] bg-[var(--bg)] px-5 pt-3 pb-[calc(16px+env(safe-area-inset-bottom,0px))] min-[900px]:hidden">
        {opportunity.applicationUrl ? (
          <a
            href={opportunity.applicationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${getButtonClasses('primary', false)} flex-1 min-w-0 !px-4 !text-[16px] whitespace-nowrap`}
          >
            <span>Open the application</span>
            <ExternalLinkIcon className="hidden h-4 w-4 shrink-0 min-[420px]:inline-block" />
          </a>
        ) : (
          <Button
            variant="primary"
            onClick={() => onEdit(opportunity)}
            className="flex-1 min-w-0 !px-4 !text-[16px] whitespace-nowrap"
          >
            Add application link
          </Button>
        )}

        <Button
          variant="secondary"
          disabled={toggling}
          onClick={() => void handleToggle(!isApplied)}
          aria-pressed={isApplied}
          className={`shrink-0 !px-4 !text-[16px] whitespace-nowrap ${
            isApplied ? '!border-[var(--text)] !bg-[var(--text)] !text-[var(--inv)]' : ''
          }`}
        >
          <span>
            {toggling
              ? 'Updating...'
              : isApplied
                ? 'Undo applied'
                : "I've applied"}
          </span>
        </Button>
      </div>
    </AppShell>
  );
}

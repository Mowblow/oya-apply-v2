import { DateTime } from 'luxon';
import {
  formatCategoryLabel,
  getCountdownDisplay,
  groupOpportunities,
} from '../lib/deadline';
import { useLiveNow } from '../lib/useLiveNow';
import { usePWAInstall } from '../lib/pwa';
import type { EffectiveTheme } from '../lib/theme';
import { deriveFirstName } from '../lib/timezones';
import type { Opportunity, OpportunityCategory, UserProfile } from '../types';
import { AppShell } from './AppShell';
import {
  Button,
  Card,
  CardTitle,
  ChevronRightIcon,
  CountdownTile,
  DownloadIcon,
  FilterChip as ChipButton,
  PageHeading,
  ShareIcon,
  XIcon,
  type CountdownTileState,
} from './ui';

export type FilterChip = 'all' | 'scholarship' | 'internship' | 'job' | 'grant';

interface TrackerScreenProps {
  activeTab: 'tracker' | 'applied';
  onTabChange: (tab: 'tracker' | 'applied') => void;
  opportunities: Opportunity[];
  loading: boolean;
  filter: FilterChip;
  onFilterChange: (filter: FilterChip) => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  isDemo: boolean;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onOpenAdd: () => void;
  onSelectOpportunity: (opp: Opportunity) => void;
  onOpenProfile: () => void;
  onUndoApplied: (opp: Opportunity) => void;
  onOpenFeedback?: () => void;
}

const FILTER_OPTIONS: Array<{ id: FilterChip; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'scholarship', label: 'Scholarships' },
  { id: 'internship', label: 'Internships' },
  { id: 'job', label: 'Jobs' },
  { id: 'grant', label: 'Grants' },
];

export function TrackerScreen({
  activeTab,
  onTabChange,
  opportunities,
  loading,
  filter,
  onFilterChange,
  profile,
  isDemo,
  effectiveTheme,
  onToggleTheme,
  onOpenAdd,
  onSelectOpportunity,
  onOpenProfile,
  onUndoApplied,
  onOpenFeedback,
}: TrackerScreenProps) {
  const tz = profile?.timezone || 'Africa/Lagos';
  const nowIso = useLiveNow(opportunities.map((o) => (o.status === 'saved' ? o.deadlineAt : null)));
  const {
    showChromeBanner,
    showIOSBanner,
    triggerInstall,
    dismissChromeBanner,
    dismissIOSBanner,
  } = usePWAInstall();
  const firstName =
    profile?.firstName?.trim() ||
    deriveFirstName(profile?.fullName, profile?.email);

  const filteredOpps =
    filter === 'all'
      ? opportunities
      : opportunities.filter((o) => o.category === (filter as OpportunityCategory));

  const grouped = groupOpportunities(filteredOpps, nowIso);
  const appliedList = filteredOpps
    .filter((o) => o.status === 'applied')
    .sort((a, b) => (b.appliedAt || b.createdAt).localeCompare(a.appliedAt || a.createdAt));

  // Real summary counts (from all opportunities, unfiltered)
  const allGrouped = groupOpportunities(opportunities, nowIso);
  const allTrackerCount =
    allGrouped.thisWeek.length + allGrouped.later.length + allGrouped.closed.length;
  const allAppliedCount = opportunities.filter((o) => o.status === 'applied').length;
  const weekCount = allGrouped.thisWeek.length;
  const summaryLine =
    weekCount === 0 && allAppliedCount === 0
      ? 'Save a WhatsApp post or link to start tracking deadlines.'
      : `${weekCount === 0 ? 'No deadlines' : weekCount === 1 ? 'One deadline' : `${weekCount} deadlines`} this week. ${
          allAppliedCount === 0
            ? 'None applied yet.'
            : allAppliedCount === 1
              ? 'One applied.'
              : `${allAppliedCount} applied.`
        }`;

  return (
    <AppShell
      activeNav={activeTab}
      onNavigate={(nav) => {
        if (nav === 'profile') {
          onOpenProfile();
        } else {
          onTabChange(nav);
        }
      }}
      onOpenAdd={onOpenAdd}
      trackerCount={allTrackerCount}
      appliedCount={allAppliedCount}
      profile={profile}
      effectiveTheme={effectiveTheme}
      onToggleTheme={onToggleTheme}
    >
      {/* Greeting / Page title */}
      <section>
        {activeTab === 'tracker' ? (
          <PageHeading before="Hi " accentWord={firstName} />
        ) : (
          <PageHeading accentWord="Applied" />
        )}
        <p className="m-0 mt-2 text-[18px] leading-[1.45] text-[var(--muted)]">
          {activeTab === 'tracker'
            ? summaryLine
            : `${appliedList.length} ${appliedList.length === 1 ? 'application' : 'applications'} submitted.`}
          {isDemo && <span className="whitespace-nowrap"> · Sample mode</span>}
        </p>
      </section>

      {/* Install banners (Tracker tab only) */}
      {activeTab === 'tracker' && showChromeBanner && (
        <section
          aria-label="Install Oya Apply"
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[var(--border)] bg-[var(--card)] px-4 py-3.5"
        >
          <div className="flex min-w-0 flex-[1_1_240px] items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#246eb9]/12 text-[var(--primary)]"
            >
              <DownloadIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="m-0 text-[16px] font-bold leading-[1.3] text-[var(--text)]">
                Install Oya Apply
              </p>
              <p className="m-0 text-[14px] leading-[1.35] text-[var(--muted)]">
                Open straight from your home screen and share WhatsApp posts faster.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="secondary"
              onClick={dismissChromeBanner}
              className="!min-h-[44px] !px-4 !text-[15px]"
            >
              Not now
            </Button>
            <Button
              variant="primary"
              onClick={() => void triggerInstall()}
              className="!min-h-[44px] !px-4 !text-[15px]"
            >
              Install
            </Button>
          </div>
        </section>
      )}

      {activeTab === 'tracker' && showIOSBanner && (
        <section
          aria-label="Add Oya Apply to home screen"
          className="mt-5 flex items-start justify-between gap-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5"
        >
          <div className="flex min-w-0 items-start gap-2.5 text-[15px] leading-[1.45] text-[var(--text)]">
            <ShareIcon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
            <p className="m-0">
              Add Oya Apply to your home screen: tap{' '}
              <strong className="font-bold">Share</strong>, then{' '}
              <strong className="font-bold">Add to Home Screen</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={dismissIOSBanner}
            aria-label="Dismiss home screen tip"
            className="-mr-1.5 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <XIcon className="h-[18px] w-[18px]" />
          </button>
        </section>
      )}

      {/* Filter chips */}
      <div
        className="-mx-[clamp(20px,3vw,48px)] mt-7 flex items-center gap-2 overflow-x-auto px-[clamp(20px,3vw,48px)] pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:px-0"
        role="group"
        aria-label="Filter opportunities by category"
      >
        {FILTER_OPTIONS.map((opt) => (
          <ChipButton
            key={opt.id}
            active={filter === opt.id}
            onClick={() => onFilterChange(opt.id)}
            className="shrink-0 whitespace-nowrap"
          >
            {opt.label}
          </ChipButton>
        ))}
      </div>

      {/* Content */}
      <div className="mt-7">
        {loading ? (
          <Card>
            <p className="m-0 text-[17px] text-[var(--muted)]">
              Loading your saved opportunities...
            </p>
          </Card>
        ) : activeTab === 'applied' ? (
          <AppliedSection
            items={appliedList}
            timezone={tz}
            onSelect={onSelectOpportunity}
            onUndo={onUndoApplied}
            onOpenAdd={onOpenAdd}
          />
        ) : (
          <TrackerGroups
            thisWeek={grouped.thisWeek}
            later={grouped.later}
            closed={grouped.closed}
            timezone={tz}
            nowIso={nowIso}
            onSelect={onSelectOpportunity}
            onOpenAdd={onOpenAdd}
            hasFilter={filter !== 'all'}
            onClearFilter={() => onFilterChange('all')}
          />
        )}
      </div>

      {onOpenFeedback && (
        <footer className="mt-10 flex items-center justify-center border-t border-[var(--border)] pt-5">
          <button
            type="button"
            onClick={onOpenFeedback}
            className="inline-flex min-h-[44px] items-center px-3 text-[15px] font-bold text-[var(--muted)] underline underline-offset-4 transition-colors hover:text-[var(--text)]"
          >
            Feedback
          </button>
        </footer>
      )}
    </AppShell>
  );
}

function TrackerGroups({
  thisWeek,
  later,
  closed,
  timezone,
  nowIso,
  onSelect,
  onOpenAdd,
  hasFilter,
  onClearFilter,
}: {
  thisWeek: Opportunity[];
  later: Opportunity[];
  closed: Opportunity[];
  timezone: string;
  nowIso: string;
  onSelect: (opp: Opportunity) => void;
  onOpenAdd: () => void;
  hasFilter: boolean;
  onClearFilter: () => void;
}) {
  if (thisWeek.length === 0 && later.length === 0 && closed.length === 0) {
    return (
      <Card>
        <CardTitle>
          {hasFilter ? 'Nothing in this category yet' : 'No opportunities saved yet'}
        </CardTitle>
        <p className="m-0 text-[17px] text-[var(--muted)]">
          {hasFilter
            ? 'Try another filter or add a new opportunity.'
            : 'Paste a scholarship, internship, job, or grant post from WhatsApp and we will track the deadline for you.'}
        </p>
        <div>
          {hasFilter ? (
            <Button variant="primary" onClick={onClearFilter}>
              Show all opportunities
            </Button>
          ) : (
            <Button variant="primary" onClick={onOpenAdd}>
              Add an opportunity
            </Button>
          )}
        </div>
      </Card>
    );
  }

  let runningIndex = 0;
  const groups = [
    { id: 'heading-this-week', label: 'This week', items: thisWeek },
    { id: 'heading-later', label: 'Later', items: later },
    { id: 'heading-closed', label: 'Closed', items: closed },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-7">
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={group.id}>
          <div className="mb-3 flex items-baseline gap-2.5">
            <h2
              id={group.id}
              className="m-0 font-heading text-[22px] leading-[1.2] text-[var(--text)]"
            >
              {group.label}
            </h2>
            <span className="text-[17px] text-[var(--muted)] tabular-nums">
              {group.items.length}
            </span>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,380px),1fr))] gap-3">
            {group.items.map((opp) => {
              const idx = runningIndex;
              runningIndex += 1;
              return (
                <OpportunityRow
                  key={opp.id}
                  opp={opp}
                  timezone={timezone}
                  nowIso={nowIso}
                  index={idx}
                  onSelect={onSelect}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function getClosedMeta(
  deadlineAt: string | null,
  timezone: string,
  nowIso: string
): { shortDate: string; metaSuffix: string } {
  if (!deadlineAt) {
    return { shortDate: 'Past', metaSuffix: "closed. You didn't apply." };
  }
  const dl = DateTime.fromISO(deadlineAt, { zone: 'utc' }).setZone(timezone);
  const now = DateTime.fromISO(nowIso, { zone: 'utc' }).setZone(timezone);
  if (!dl.isValid) {
    return { shortDate: 'Past', metaSuffix: "closed. You didn't apply." };
  }
  const shortDate = dl.toFormat('d MMM');
  const daysAgo = Math.max(0, Math.floor(now.diff(dl, 'days').days));
  if (daysAgo === 0) {
    return { shortDate, metaSuffix: "closed today. You didn't apply." };
  }
  return {
    shortDate,
    metaSuffix: `closed ${daysAgo} ${daysAgo === 1 ? 'day' : 'days'} ago. You didn't apply.`,
  };
}

function OpportunityRow({
  opp,
  timezone,
  nowIso,
  index,
  onSelect,
}: {
  opp: Opportunity;
  timezone: string;
  nowIso: string;
  index: number;
  onSelect: (opp: Opportunity) => void;
}) {
  const countdown = getCountdownDisplay(opp.deadlineAt, timezone, nowIso);
  const typeLabel = formatCategoryLabel(opp.category);
  const isClosed = countdown.isClosed || opp.status === 'closed';

  let tileState: CountdownTileState = 'normal';
  let tileValue = countdown.value;
  let tileLabel = countdown.unit;
  let metaLine = `${typeLabel}, ${countdown.closesLine}`;

  if (isClosed) {
    const closedInfo = getClosedMeta(opp.deadlineAt, timezone, nowIso);
    tileState = 'closed';
    tileValue = 'Closed';
    tileLabel = closedInfo.shortDate;
    metaLine = `${typeLabel}, ${closedInfo.metaSuffix}`;
  } else if (countdown.kind === 'hours') {
    tileState = 'urgent';
    tileValue = countdown.value;
    tileLabel = 'left';
  } else if (countdown.kind === 'soon' && countdown.parts && countdown.parts.length >= 4) {
    tileState = countdown.isWithinThreeDays ? 'urgent' : 'normal';
    tileValue = `${countdown.parts[0].num}d ${countdown.parts[1].num}h`;
    tileLabel = `${countdown.parts[2].num}m ${countdown.parts[3].num}s`;
  } else if (countdown.kind === 'days') {
    tileState = 'normal';
    tileValue = countdown.value;
    tileLabel = 'days left';
  } else if (countdown.kind === 'none') {
    tileState = 'normal';
    tileValue = '?';
    tileLabel = 'add date';
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(opp)}
      style={{ ['--oa-delay' as string]: `${Math.min(index, 12) * 60}ms` }}
      className="oa-rise flex min-h-[96px] w-full items-center gap-[14px] rounded-[18px] border border-[var(--border)] bg-[var(--card)] p-[14px] text-left transition-colors duration-150 hover:border-[var(--borderStrong)]"
    >
      <CountdownTile
        state={tileState}
        value={tileValue}
        label={tileLabel}
        size="lg"
        ariaLabel={isClosed ? `Closed` : countdown.liveText}
      />

      <div className="min-w-0 flex-1">
        <p
          className={`m-0 text-[17px] font-bold leading-[1.3] ${
            isClosed ? 'text-[var(--muted)]' : 'text-[var(--text)]'
          }`}
        >
          {opp.title}
        </p>
        <p className="m-0 mt-1 text-[15px] leading-[1.35] text-[var(--muted)] tabular-nums">
          {metaLine}
        </p>
      </div>

      <ChevronRightIcon className="h-5 w-5 shrink-0 text-[var(--muted)]" />
    </button>
  );
}

function AppliedSection({
  items,
  timezone,
  onSelect,
  onUndo,
  onOpenAdd,
}: {
  items: Opportunity[];
  timezone: string;
  onSelect: (opp: Opportunity) => void;
  onUndo: (opp: Opportunity) => void;
  onOpenAdd: () => void;
}) {
  if (items.length === 0) {
    return (
      <Card>
        <CardTitle>No applications marked yet</CardTitle>
        <p className="m-0 text-[17px] text-[var(--muted)]">
          Once you submit an application, open it in your Tracker and tap &ldquo;I&apos;ve applied&rdquo; to move it here.
        </p>
        <div>
          <Button variant="primary" onClick={onOpenAdd}>
            Add an opportunity
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,380px),1fr))] gap-3">
      {items.map((opp, index) => {
        const typeLabel = formatCategoryLabel(opp.category);
        const appliedDate = opp.appliedAt
          ? new Date(opp.appliedAt).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              timeZone: timezone,
            })
          : 'recently';
        return (
          <div
            key={opp.id}
            style={{ ['--oa-delay' as string]: `${Math.min(index, 12) * 60}ms` }}
            className="oa-rise flex min-h-[96px] w-full items-center gap-[14px] rounded-[18px] border border-[var(--border)] bg-[var(--card)] p-[14px]"
          >
            <button
              type="button"
              onClick={() => onSelect(opp)}
              className="flex min-w-0 flex-1 items-center gap-[14px] text-left"
            >
              <CountdownTile state="applied" size="lg" ariaLabel="Applied" />
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[17px] font-bold leading-[1.3] text-[var(--text)]">
                  {opp.title}
                </p>
                <p className="m-0 mt-1 text-[15px] leading-[1.35] text-[var(--muted)] tabular-nums">
                  {typeLabel}, applied {appliedDate}
                </p>
              </div>
            </button>

            <Button
              variant="secondary"
              onClick={() => onUndo(opp)}
              className="!min-h-[44px] shrink-0 !px-4 !text-[15px]"
            >
              Undo
            </Button>
          </div>
        );
      })}
    </div>
  );
}

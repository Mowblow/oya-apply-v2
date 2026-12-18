import { useEffect, useState } from 'react';
import { CheckSquare, List, Plus } from 'lucide-react';
import {
  formatCategoryLabel,
  getCountdownDisplay,
  groupOpportunities,
} from '../lib/deadline';
import type { EffectiveTheme } from '../lib/theme';
import { deriveFirstName } from '../lib/timezones';
import type { Opportunity, OpportunityCategory, UserProfile } from '../types';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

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
  photoURL,
  isDemo,
  effectiveTheme,
  onToggleTheme,
  onOpenAdd,
  onSelectOpportunity,
  onOpenProfile,
  onUndoApplied,
}: TrackerScreenProps) {
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
  }, [photoURL]);

  const tz = profile?.timezone || 'Africa/Lagos';
  const firstName =
    profile?.firstName?.trim() ||
    deriveFirstName(profile?.fullName, profile?.email);
  const initial = firstName.charAt(0).toUpperCase() || 'O';

  const filteredOpps =
    filter === 'all'
      ? opportunities
      : opportunities.filter((o) => o.category === (filter as OpportunityCategory));

  const grouped = groupOpportunities(filteredOpps);
  const appliedList = filteredOpps
    .filter((o) => o.status === 'applied')
    .sort((a, b) => (b.appliedAt || b.createdAt).localeCompare(a.appliedAt || a.createdAt));

  // Real summary counts (from all opportunities, unfiltered)
  const allGrouped = groupOpportunities(opportunities);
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
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-24 lg:pb-10">
      <div className="w-full max-w-[430px] lg:max-w-5xl mx-auto px-5 pt-5">
        {/* Top bar */}
        <header className="flex items-center justify-between gap-2 sm:gap-4 mb-6">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Logo size="md" />
            {isDemo && (
              <span className="text-[14px] text-[var(--oya-muted)] whitespace-nowrap truncate">
                · Sample mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Desktop navigation */}
            <nav className="hidden lg:flex items-center gap-2 mr-1" aria-label="Main navigation">
              <button
                type="button"
                onClick={() => onTabChange('tracker')}
                className={`min-h-[44px] px-4 rounded-[12px] font-heading text-[16px] whitespace-nowrap transition-colors ${
                  activeTab === 'tracker'
                    ? 'bg-[var(--oya-text)] text-[var(--oya-bg)]'
                    : 'text-[var(--oya-muted)] hover:bg-[var(--oya-surface)] hover:text-[var(--oya-text)]'
                }`}
              >
                Tracker
              </button>
              <button
                type="button"
                onClick={() => onTabChange('applied')}
                className={`min-h-[44px] px-4 rounded-[12px] font-heading text-[16px] whitespace-nowrap transition-colors ${
                  activeTab === 'applied'
                    ? 'bg-[var(--oya-text)] text-[var(--oya-bg)]'
                    : 'text-[var(--oya-muted)] hover:bg-[var(--oya-surface)] hover:text-[var(--oya-text)]'
                }`}
              >
                Applied ({allAppliedCount})
              </button>
              <button
                type="button"
                onClick={onOpenAdd}
                className="min-h-[44px] px-4 rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] whitespace-nowrap flex items-center gap-2 hover:opacity-95"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add opportunity
              </button>
            </nav>

            <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />

            <button
              type="button"
              onClick={onOpenProfile}
              aria-label="Open profile and reminder settings"
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--oya-surface)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] flex items-center justify-center overflow-hidden hover:border-[var(--oya-text)] transition-colors shrink-0"
            >
              {photoURL && !photoFailed ? (
                <img
                  src={photoURL}
                  alt={firstName}
                  referrerPolicy="no-referrer"
                  onError={() => setPhotoFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                initial
              )}
            </button>
          </div>
        </header>

        {/* Greeting */}
        <section className="mb-5">
          <h1 className="font-heading text-[32px] leading-tight text-[var(--oya-text)]">
            {activeTab === 'tracker' ? `Hi ${firstName}` : 'Applied'}
          </h1>
          <p className="text-[16px] text-[var(--oya-muted)] mt-1">
            {activeTab === 'tracker'
              ? summaryLine
              : `${appliedList.length} ${appliedList.length === 1 ? 'application' : 'applications'} submitted.`}
          </p>
        </section>

        {/* Filter chips */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-2 mb-6 -mx-5 px-5 lg:mx-0 lg:px-0"
          role="tablist"
          aria-label="Filter opportunities by category"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onFilterChange(opt.id)}
                className={`min-h-[44px] px-4 rounded-[20px] text-[16px] font-heading whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--oya-text)] text-[var(--oya-bg)] border border-[var(--oya-text)]'
                    : 'bg-[var(--oya-bg)] text-[var(--oya-text)] border border-[var(--oya-border)] hover:bg-[var(--oya-surface)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Loading state */}
        {loading ? (
          <div className="bg-[var(--oya-surface)] rounded-[20px] p-6 text-[16px] text-[var(--oya-muted)]">
            Loading your saved opportunities...
          </div>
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
            onSelect={onSelectOpportunity}
            onOpenAdd={onOpenAdd}
            hasFilter={filter !== 'all'}
            onClearFilter={() => onFilterChange('all')}
          />
        )}
      </div>

      {/* Mobile fixed bottom navigation bar (hidden on lg desktop) */}
      <nav
        aria-label="Bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--oya-bg)] border-t border-[var(--oya-border)]"
      >
        <div className="max-w-[430px] mx-auto px-6 h-[68px] grid grid-cols-3 items-center">
          <button
            type="button"
            onClick={() => onTabChange('tracker')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              activeTab === 'tracker' ? 'text-[var(--oya-text)]' : 'text-[var(--oya-muted)]'
            }`}
          >
            <List className="w-5 h-5" aria-hidden="true" />
            <span className="font-heading text-[14px] leading-none">Tracker</span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={onOpenAdd}
              aria-label="Add opportunity"
              className="w-14 h-14 -mt-5 rounded-full bg-[#246eb9] text-[#fdfffc] flex items-center justify-center border-4 border-[var(--oya-bg)] hover:opacity-95 active:scale-95 transition-transform"
            >
              <Plus className="w-7 h-7" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onTabChange('applied')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              activeTab === 'applied' ? 'text-[var(--oya-text)]' : 'text-[var(--oya-muted)]'
            }`}
          >
            <CheckSquare className="w-5 h-5" aria-hidden="true" />
            <span className="font-heading text-[14px] leading-none">Applied</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

function TrackerGroups({
  thisWeek,
  later,
  closed,
  timezone,
  onSelect,
  onOpenAdd,
  hasFilter,
  onClearFilter,
}: {
  thisWeek: Opportunity[];
  later: Opportunity[];
  closed: Opportunity[];
  timezone: string;
  onSelect: (opp: Opportunity) => void;
  onOpenAdd: () => void;
  hasFilter: boolean;
  onClearFilter: () => void;
}) {
  if (thisWeek.length === 0 && later.length === 0 && closed.length === 0) {
    return (
      <div className="bg-[var(--oya-surface)] rounded-[20px] p-6 border border-[var(--oya-border)]">
        <h2 className="font-heading text-[20px] text-[var(--oya-text)] mb-2">
          {hasFilter ? 'Nothing in this category yet' : 'No opportunities saved yet'}
        </h2>
        <p className="text-[16px] text-[var(--oya-muted)] mb-5">
          {hasFilter
            ? 'Try another filter or add a new opportunity.'
            : 'Paste a scholarship, internship, job, or grant post from WhatsApp and we will track the deadline for you.'}
        </p>
        {hasFilter ? (
          <button
            type="button"
            onClick={onClearFilter}
            className="min-h-[48px] px-5 rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px]"
          >
            Show all opportunities
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAdd}
            className="min-h-[48px] px-5 rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px]"
          >
            Add an opportunity
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {thisWeek.length > 0 && (
        <section aria-labelledby="heading-this-week">
          <h2 id="heading-this-week" className="font-heading text-[20px] text-[var(--oya-text)] mb-3">
            This week
          </h2>
          <div className="bg-[var(--oya-surface)] rounded-[20px] p-3 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {thisWeek.map((opp) => (
              <OpportunityRow key={opp.id} opp={opp} timezone={timezone} onSelect={onSelect} />
            ))}
          </div>
        </section>
      )}

      {later.length > 0 && (
        <section aria-labelledby="heading-later">
          <h2 id="heading-later" className="font-heading text-[20px] text-[var(--oya-text)] mb-3">
            Later
          </h2>
          <div className="bg-[var(--oya-surface)] rounded-[20px] p-3 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {later.map((opp) => (
              <OpportunityRow key={opp.id} opp={opp} timezone={timezone} onSelect={onSelect} />
            ))}
          </div>
        </section>
      )}

      {closed.length > 0 && (
        <section aria-labelledby="heading-closed">
          <h2 id="heading-closed" className="font-heading text-[20px] text-[var(--oya-muted)] mb-3">
            Closed
          </h2>
          <div className="bg-[var(--oya-surface)] rounded-[20px] p-3 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {closed.map((opp) => (
              <OpportunityRow key={opp.id} opp={opp} timezone={timezone} onSelect={onSelect} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function OpportunityRow({
  opp,
  timezone,
  onSelect,
}: {
  opp: Opportunity;
  timezone: string;
  onSelect: (opp: Opportunity) => void;
}) {
  const countdown = getCountdownDisplay(opp.deadlineAt, timezone);
  const typeLabel = formatCategoryLabel(opp.category);

  let tileClasses = 'bg-[var(--oya-surface)] text-[var(--oya-text)]';
  if (countdown.isUrgent) {
    tileClasses = 'bg-[#f06543] text-[#17253a]';
  } else if (countdown.kind === 'none') {
    tileClasses = 'bg-[#f5ee9e] text-[#17253a]';
  } else if (countdown.isClosed) {
    tileClasses = 'bg-[var(--oya-surface)] text-[var(--oya-muted)]';
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(opp)}
      className="w-full min-h-[76px] text-left bg-[var(--oya-bg)] rounded-[12px] p-2.5 sm:p-3 border border-[var(--oya-border)] flex items-center gap-3 hover:border-[var(--oya-text)] transition-colors"
    >
      <div
        className={`w-[66px] h-[64px] shrink-0 rounded-[12px] flex flex-col items-center justify-center px-1.5 ${tileClasses}`}
      >
        <span className="font-heading text-[24px] leading-none tabular-nums">
          {countdown.value}
        </span>
        <span className="text-[13px] font-bold leading-tight mt-1 text-center">
          {countdown.unit}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-heading text-[17px] leading-snug text-[var(--oya-text)]">
          {opp.title}
        </p>
        <p className="text-[16px] text-[var(--oya-muted)] mt-0.5 leading-snug">
          {typeLabel}, {countdown.closesLine}
        </p>
      </div>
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
      <div className="bg-[var(--oya-surface)] rounded-[20px] p-6 border border-[var(--oya-border)]">
        <h2 className="font-heading text-[20px] text-[var(--oya-text)] mb-2">
          No applications marked yet
        </h2>
        <p className="text-[16px] text-[var(--oya-muted)] mb-5">
          Once you submit an application, open it in your Tracker and tap &ldquo;I&apos;ve applied&rdquo; to move it here.
        </p>
        <button
          type="button"
          onClick={onOpenAdd}
          className="min-h-[48px] px-5 rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px]"
        >
          Add an opportunity
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[var(--oya-surface)] rounded-[20px] p-3 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
      {items.map((opp) => {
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
            className="bg-[var(--oya-applied-bg)] rounded-[12px] p-3.5 border border-[var(--oya-border)] flex items-center justify-between gap-3"
          >
            <button
              type="button"
              onClick={() => onSelect(opp)}
              className="min-w-0 flex-1 text-left min-h-[44px]"
            >
              <p className="font-heading text-[17px] leading-snug text-[var(--oya-applied-text)]">
                {opp.title}
              </p>
              <p className="text-[16px] text-[var(--oya-applied-text)] mt-0.5">
                {typeLabel} · Applied {appliedDate}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onUndo(opp)}
              className="min-h-[44px] px-3.5 rounded-[8px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-applied-text)] font-heading text-[15px] shrink-0 hover:bg-[var(--oya-surface)]"
            >
              Undo
            </button>
          </div>
        );
      })}
    </div>
  );
}

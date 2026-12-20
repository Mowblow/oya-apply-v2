import { useEffect, useState } from 'react';
import { groupOpportunities } from '../lib/deadline';
import type { EffectiveTheme, ThemePreference } from '../lib/theme';
import { deriveFirstName, getTimezoneOptions } from '../lib/timezones';
import type { Opportunity, UserProfile } from '../types';
import { AppShell } from './AppShell';
import {
  AdminIcon,
  Button,
  Card,
  CardTitle,
  ChevronLeftIcon,
  FeedbackIcon,
  FieldGroup,
  FieldLabel,
  Input,
  PageHeading,
  Select,
  ShareIcon,
} from './ui';

interface ProfileScreenProps {
  profile: UserProfile;
  opportunities?: Opportunity[];
  isDemo: boolean;
  backLabel?: string;
  focusField?: keyof UserProfile;
  themePreference: ThemePreference;
  effectiveTheme?: EffectiveTheme;
  onToggleTheme?: () => void;
  onNavigate?: (nav: 'tracker' | 'applied' | 'profile') => void;
  onOpenAdd?: () => void;
  onOpenFeedback?: () => void;
  onOpenAdmin?: () => void;
  onChangeThemePreference: (pref: ThemePreference) => void;
  onBack: () => void;
  onSaveProfile: (updates: Partial<Omit<UserProfile, 'userId'>>) => Promise<void>;
  onSignOut: () => Promise<void> | void;
  onDeleteAccount: () => Promise<void>;
}

const EDUCATION_LEVELS = [
  { value: '', label: 'Select education level' },
  { value: 'secondary', label: 'Secondary' },
  { value: 'undergraduate', label: 'Undergraduate' },
  { value: 'graduate', label: 'Graduate' },
  { value: 'postgraduate', label: 'Postgraduate' },
  { value: 'working', label: 'Working' },
];

const CURRENT_LEVEL_OPTIONS = [
  '100 level',
  '200 level',
  '300 level',
  '400 level',
  '500 level',
  'Year 1',
  'Year 2',
  'Year 3',
  'Year 4',
  'Year 5',
  'Year 6',
];

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

function getReminderCity(iana: string): string {
  if (!iana || iana === 'Africa/Lagos') return 'Lagos';
  if (iana === 'UTC') return 'UTC';
  const last = iana.includes('/') ? iana.split('/').pop()! : iana;
  return last.replace(/_/g, ' ');
}

export function ProfileScreen({
  profile,
  opportunities = [],
  isDemo,
  backLabel = 'Tracker',
  focusField,
  themePreference,
  effectiveTheme = 'light',
  onToggleTheme = () => {},
  onNavigate,
  onOpenAdd,
  onOpenFeedback,
  onOpenAdmin,
  onChangeThemePreference,
  onBack,
  onSaveProfile,
  onSignOut,
  onDeleteAccount,
}: ProfileScreenProps) {
  const [fullName, setFullName] = useState(profile.fullName || '');
  const [firstName, setFirstName] = useState(
    profile.firstName || deriveFirstName(profile.fullName, profile.email)
  );
  const [timezone, setTimezone] = useState(profile.timezone || 'Africa/Lagos');
  const [remindersEnabled, setRemindersEnabled] = useState(profile.remindersEnabled);

  const [nationality, setNationality] = useState(profile.nationality || '');
  const [countryOfResidence, setCountryOfResidence] = useState(profile.countryOfResidence || '');
  const [educationLevel, setEducationLevel] = useState(profile.educationLevel || '');
  const [institution, setInstitution] = useState(profile.institution || '');
  const [course, setCourse] = useState(profile.course || '');
  const [level, setLevel] = useState(profile.level || '');
  const [cgpa, setCgpa] = useState(profile.cgpa || '');
  const [cgpaScale, setCgpaScale] = useState(profile.cgpaScale || '5.0');
  const [graduationYear, setGraduationYear] = useState(profile.graduationYear || '');

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!focusField) return;
    const fieldIdMap: Partial<Record<keyof UserProfile, string>> = {
      nationality: 'prof-nationality',
      educationLevel: 'prof-education',
      level: 'prof-level',
      cgpa: 'prof-cgpa',
      countryOfResidence: 'prof-country',
      institution: 'prof-institution',
      course: 'prof-course',
      graduationYear: 'prof-grad-year',
    };
    const id = fieldIdMap[focusField];
    if (id) {
      const el = document.getElementById(id);
      if (el) {
        el.focus();
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }, [focusField]);

  const markDirty = () => {
    if (saveState === 'saved') setSaveState('idle');
    if (error) setError(null);
  };

  const timezoneOptions = getTimezoneOptions(timezone);
  const levelOptions =
    level && !CURRENT_LEVEL_OPTIONS.includes(level)
      ? [level, ...CURRENT_LEVEL_OPTIONS]
      : CURRENT_LEVEL_OPTIONS;

  const groupedOpps = groupOpportunities(opportunities);
  const trackerCount =
    groupedOpps.thisWeek.length + groupedOpps.later.length + groupedOpps.closed.length;
  const appliedCount = opportunities.filter((o) => o.status === 'applied').length;
  const reminderCity = getReminderCity(timezone);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!firstName.trim()) {
      setError('Please enter what we should call you.');
      return;
    }

    setError(null);
    setSaveState('saving');
    try {
      await onSaveProfile({
        fullName: fullName.trim(),
        firstName: firstName.trim(),
        timezone: timezone || 'Africa/Lagos',
        remindersEnabled,
        nationality: nationality.trim(),
        countryOfResidence: countryOfResidence.trim(),
        educationLevel: educationLevel.trim(),
        institution: institution.trim(),
        course: course.trim(),
        level: level.trim(),
        cgpa: cgpa.trim(),
        cgpaScale: cgpaScale || '5.0',
        graduationYear: graduationYear.trim(),
        onboarded: true,
      });
      setSaveState('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your changes.');
      setSaveState('idle');
    }
  };

  const handleConfirmDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await onDeleteAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete your account right now.');
      setDeleteDialogOpen(false);
      setDeleting(false);
    }
  };

  const handleShareApp = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const shareData = {
      title: 'Oya Apply: less saving, more applying',
      text: 'Paste any scholarship, internship or job post. Oya Apply finds the deadline, checks if you qualify and reminds you before it closes.',
      url: shareUrl,
    };

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share(shareData);
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareFeedback('Link copied');
        window.setTimeout(() => setShareFeedback(null), 3000);
        return;
      }
    } catch {
      // Fall through to legacy copy
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setShareFeedback('Link copied');
      window.setTimeout(() => setShareFeedback(null), 3000);
    } catch {
      setShareFeedback('Copy link: ' + shareUrl);
    }
  };

  const handleShellNavigate = (nav: 'tracker' | 'applied' | 'profile') => {
    if (onNavigate) {
      onNavigate(nav);
      return;
    }
    if (nav !== 'profile') {
      onBack();
    }
  };

  return (
    <AppShell
      activeNav="profile"
      onNavigate={handleShellNavigate}
      onOpenAdd={onOpenAdd ?? onBack}
      trackerCount={trackerCount}
      appliedCount={appliedCount}
      profile={profile}
      effectiveTheme={effectiveTheme}
      onToggleTheme={onToggleTheme}
    >
      {backLabel === 'Back' && (
        <button
          type="button"
          onClick={onBack}
          className="mb-3 -ml-1 inline-flex min-h-[44px] items-center gap-1 pr-3 text-[16px] font-bold text-[var(--text)]"
        >
          <ChevronLeftIcon className="h-5 w-5" />
          <span>{backLabel}</span>
        </button>
      )}

      <header className="mb-7">
        <PageHeading before="Your " accentWord="profile" />
        <p className="m-0 mt-2.5 max-w-[640px] text-[18px] leading-[1.5] text-[var(--muted)]">
          Your name, reminders, how the app looks, and the details we use to check if you qualify.
        </p>
      </header>

      <form onSubmit={handleSave} noValidate>
        <div className="flex flex-wrap items-start gap-6">
          {/* Left column */}
          <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-6">
            <Card animate delayMs={0}>
              <CardTitle>About you</CardTitle>

              <FieldGroup>
                <FieldLabel htmlFor="prof-full-name">Full name</FieldLabel>
                <Input
                  id="prof-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    markDirty();
                  }}
                />
              </FieldGroup>

              <FieldGroup>
                <FieldLabel htmlFor="prof-first-name">What should we call you?</FieldLabel>
                <Input
                  id="prof-first-name"
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value);
                    markDirty();
                  }}
                />
              </FieldGroup>

              <FieldGroup>
                <FieldLabel htmlFor="prof-email">Email</FieldLabel>
                <Input
                  id="prof-email"
                  type="email"
                  value={profile.email}
                  readOnly
                  aria-readonly="true"
                />
                <p className="m-0 text-[14px] leading-[1.4] text-[var(--muted)]">
                  From your Google account. Reminders go here.
                </p>
              </FieldGroup>

              <FieldGroup>
                <FieldLabel htmlFor="prof-timezone">Time zone</FieldLabel>
                <Select
                  id="prof-timezone"
                  value={timezone}
                  onChange={(e) => {
                    setTimezone(e.target.value);
                    markDirty();
                  }}
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz.iana} value={tz.iana}>
                      {tz.label}
                    </option>
                  ))}
                </Select>
              </FieldGroup>
            </Card>

            <Card animate delayMs={40}>
              <CardTitle>Reminders and look</CardTitle>

              <div className="flex items-center justify-between gap-4 rounded-[16px] border border-[var(--border)] px-4 py-3.5">
                <div className="min-w-0">
                  <div
                    id="prof-reminders-label"
                    className="text-[17px] font-bold leading-[1.3] text-[var(--text)]"
                  >
                    Email reminders
                  </div>
                  <p className="m-0 mt-0.5 text-[15px] leading-[1.4] text-[var(--muted)]">
                    {`At 9am ${reminderCity} time, timed to each deadline`}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={remindersEnabled}
                  aria-labelledby="prof-reminders-label"
                  onClick={() => {
                    setRemindersEnabled((prev) => !prev);
                    markDirty();
                  }}
                  className="inline-flex min-h-[44px] min-w-[60px] shrink-0 cursor-pointer items-center justify-center rounded-full"
                >
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-[34px] w-[60px] items-center rounded-full border-2 transition-colors duration-150 ${
                      remindersEnabled
                        ? 'border-[var(--text)] bg-[var(--text)]'
                        : 'border-[var(--borderStrong)] bg-transparent'
                    }`}
                  >
                    <span
                      className={`h-[26px] w-[26px] rounded-full transition-transform duration-150 ease-out ${
                        remindersEnabled
                          ? 'translate-x-[28px] bg-[var(--inv)]'
                          : 'translate-x-[2px] bg-[var(--borderStrong)]'
                      }`}
                    />
                  </span>
                </button>
              </div>

              <FieldGroup>
                <span
                  id="prof-appearance-label"
                  className="block text-[16px] font-bold leading-[1.3] text-[var(--text)]"
                >
                  Appearance
                </span>
                <div
                  role="group"
                  aria-labelledby="prof-appearance-label"
                  className="grid grid-cols-3 gap-1 rounded-[14px] border-[1.5px] border-[var(--borderStrong)] p-1"
                >
                  {THEME_OPTIONS.map((opt) => {
                    const selected = themePreference === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChangeThemePreference(opt.value)}
                        className={`min-h-[48px] rounded-[10px] text-[16px] font-bold transition-colors duration-150 ${
                          selected
                            ? 'bg-[var(--text)] text-[var(--inv)]'
                            : 'text-[var(--text)] hover:bg-[var(--surface)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </FieldGroup>
            </Card>
          </div>

          {/* Right column */}
          <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-6">
            <Card animate delayMs={80} aria-labelledby="prof-qualify-heading">
              <div className="flex flex-col gap-1">
                <CardTitle id="prof-qualify-heading">Help us check if you qualify</CardTitle>
                <p className="m-0 text-[15px] leading-[1.4] text-[var(--muted)]">
                  Only used to compare you with each opportunity&apos;s rules.
                </p>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
                <FieldGroup>
                  <FieldLabel htmlFor="prof-nationality">Nationality</FieldLabel>
                  <Input
                    id="prof-nationality"
                    type="text"
                    value={nationality}
                    onChange={(e) => {
                      setNationality(e.target.value);
                      markDirty();
                    }}
                    placeholder="Nigerian"
                  />
                </FieldGroup>

                <FieldGroup>
                  <FieldLabel htmlFor="prof-country">Country you live in</FieldLabel>
                  <Input
                    id="prof-country"
                    type="text"
                    value={countryOfResidence}
                    onChange={(e) => {
                      setCountryOfResidence(e.target.value);
                      markDirty();
                    }}
                    placeholder="Nigeria"
                  />
                </FieldGroup>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
                <FieldGroup>
                  <FieldLabel htmlFor="prof-education">Education level</FieldLabel>
                  <Select
                    id="prof-education"
                    value={educationLevel}
                    onChange={(e) => {
                      setEducationLevel(e.target.value);
                      markDirty();
                    }}
                  >
                    {EDUCATION_LEVELS.map((opt) => (
                      <option key={opt.value || 'empty'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FieldGroup>

                <FieldGroup>
                  <FieldLabel htmlFor="prof-level">Current level</FieldLabel>
                  <Select
                    id="prof-level"
                    value={level}
                    onChange={(e) => {
                      setLevel(e.target.value);
                      markDirty();
                    }}
                  >
                    <option value="">Select level</option>
                    {levelOptions.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </Select>
                </FieldGroup>
              </div>

              <FieldGroup>
                <FieldLabel htmlFor="prof-institution">Institution</FieldLabel>
                <Input
                  id="prof-institution"
                  type="text"
                  value={institution}
                  onChange={(e) => {
                    setInstitution(e.target.value);
                    markDirty();
                  }}
                  placeholder="University of Lagos"
                />
              </FieldGroup>

              <FieldGroup>
                <FieldLabel htmlFor="prof-course">Course</FieldLabel>
                <Input
                  id="prof-course"
                  type="text"
                  value={course}
                  onChange={(e) => {
                    setCourse(e.target.value);
                    markDirty();
                  }}
                  placeholder="Computer Science"
                />
              </FieldGroup>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
                <FieldGroup>
                  <FieldLabel htmlFor="prof-cgpa">CGPA</FieldLabel>
                  <Input
                    id="prof-cgpa"
                    type="text"
                    inputMode="decimal"
                    value={cgpa}
                    onChange={(e) => {
                      setCgpa(e.target.value);
                      markDirty();
                    }}
                    placeholder="4.20"
                  />
                </FieldGroup>

                <FieldGroup>
                  <FieldLabel htmlFor="prof-cgpa-scale">Scale</FieldLabel>
                  <Select
                    id="prof-cgpa-scale"
                    value={cgpaScale}
                    onChange={(e) => {
                      setCgpaScale(e.target.value);
                      markDirty();
                    }}
                  >
                    <option value="5.0">out of 5.0</option>
                    <option value="4.0">out of 4.0</option>
                  </Select>
                </FieldGroup>
              </div>

              <FieldGroup>
                <FieldLabel htmlFor="prof-grad-year">Graduation year</FieldLabel>
                <Input
                  id="prof-grad-year"
                  type="text"
                  inputMode="numeric"
                  value={graduationYear}
                  onChange={(e) => {
                    setGraduationYear(e.target.value);
                    markDirty();
                  }}
                  placeholder="2027"
                />
              </FieldGroup>
            </Card>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-[14px] border border-[#f06543] bg-[var(--card)] px-4 py-3 text-[16px] text-[var(--text)]"
          >
            {error}
          </div>
        )}

        {saveState === 'saved' && !error && (
          <div
            role="status"
            className="mt-6 rounded-[14px] border border-[#4cb944] bg-[var(--card)] px-4 py-3 text-[16px] text-[var(--text)]"
          >
            Your changes have been saved.
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <Button
            type="submit"
            variant="primary"
            disabled={saveState === 'saving'}
            className="h-[56px] w-full min-[900px]:w-auto min-[900px]:min-w-[240px]"
          >
            {saveState === 'saving'
              ? 'Saving…'
              : saveState === 'saved'
                ? 'Saved'
                : 'Save changes'}
          </Button>
        </div>
      </form>

      <Card aria-labelledby="prof-share-heading" className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-[1_1_260px]">
            <CardTitle id="prof-share-heading">Share Oya Apply</CardTitle>
            <p className="m-0 mt-1 text-[15px] leading-[1.4] text-[var(--muted)]">
              Know someone still bookmarking deadlines in WhatsApp chats? Send them a link.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleShareApp()}
            className="h-[52px] w-full min-[640px]:w-auto min-[640px]:min-w-[200px]"
          >
            <ShareIcon className="h-5 w-5 shrink-0" />
            <span>{shareFeedback || 'Share Oya Apply'}</span>
          </Button>
        </div>
      </Card>

      {onOpenFeedback && (
        <Card aria-labelledby="prof-feedback-heading" className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-[1_1_260px]">
              <CardTitle id="prof-feedback-heading">Send feedback</CardTitle>
              <p className="m-0 mt-1 text-[15px] leading-[1.4] text-[var(--muted)]">
                Report a bug, share an idea, or ask us a question.
              </p>
            </div>
            <div className="flex w-full flex-wrap gap-3 min-[640px]:w-auto">
              <Button
                type="button"
                variant="secondary"
                onClick={onOpenFeedback}
                className="h-[52px] w-full min-[640px]:w-auto min-[640px]:min-w-[200px]"
              >
                <FeedbackIcon className="h-5 w-5 shrink-0" />
                <span>Send feedback</span>
              </Button>
              {profile.is_admin === true && onOpenAdmin && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onOpenAdmin}
                  className="h-[52px] w-full min-[640px]:w-auto min-[640px]:min-w-[200px]"
                >
                  <AdminIcon className="h-5 w-5 shrink-0" />
                  <span>Admin dashboard</span>
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card aria-labelledby="prof-account-heading" className="mt-[40px]">
        <CardTitle id="prof-account-heading">Account</CardTitle>
        <div className="grid grid-cols-1 gap-3 min-[640px]:grid-cols-2">
          <Button
            type="button"
            variant="secondary"
            fullWidth
            onClick={onSignOut}
            className="h-[56px]"
          >
            {isDemo ? 'Exit sample mode' : 'Sign out'}
          </Button>

          <button
            type="button"
            onClick={() => setDeleteDialogOpen(true)}
            className="inline-flex h-[56px] w-full items-center justify-center rounded-[14px] border-[1.5px] border-[#f06543] bg-transparent px-5 text-[17px] font-bold leading-none text-[var(--text)] transition-colors duration-150 hover:bg-[#f06543]/10 active:translate-y-[1px] disabled:opacity-60"
          >
            Delete my account
          </button>
        </div>
      </Card>

      {deleteDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1621]/70 p-5"
        >
          <div className="w-full max-w-[390px] space-y-4 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-6">
            <h2
              id="delete-account-title"
              className="m-0 font-heading text-[24px] leading-[1.2] text-[var(--text)]"
            >
              Delete your account?
            </h2>
            <p className="m-0 text-[16px] leading-[1.5] text-[var(--muted)]">
              This permanently deletes all your saved opportunities, reminders, and profile details. You cannot undo this.
            </p>
            <div className="flex flex-col gap-2.5 pt-1">
              <Button
                type="button"
                variant="primary"
                fullWidth
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                {deleting ? 'Deleting…' : 'Yes, delete my account'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={deleting}
                onClick={() => setDeleteDialogOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

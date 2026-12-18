import { useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { ThemePreference } from '../lib/theme';
import { deriveFirstName, getTimezoneOptions } from '../lib/timezones';
import type { UserProfile } from '../types';

interface ProfileScreenProps {
  profile: UserProfile;
  isDemo: boolean;
  backLabel?: string;
  focusField?: keyof UserProfile;
  themePreference: ThemePreference;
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

export function ProfileScreen({
  profile,
  isDemo,
  backLabel = 'Tracker',
  focusField,
  themePreference,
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

  const inputClass =
    'w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]';
  const selectClass =
    'w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] focus:outline-none focus:border-[#246eb9]';

  return (
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-12">
      <div className="w-full max-w-[430px] lg:max-w-xl mx-auto px-5 pt-5">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1 text-[var(--oya-text)] font-heading text-[16px] -ml-1 pr-3 mb-4"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          <span>{backLabel}</span>
        </button>

        <h1 className="font-heading text-[32px] leading-tight text-[var(--oya-text)] mb-2">
          Your profile
        </h1>
        <p className="text-[16px] text-[var(--oya-muted)] mb-6">
          Manage your name, appearance, reminder settings, and details used to check if you qualify.
        </p>

        <form onSubmit={handleSave} className="space-y-6" noValidate>
          <section className="bg-[var(--oya-surface)] rounded-[20px] p-4 space-y-4">
            <div>
              <label htmlFor="prof-full-name" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Full name
              </label>
              <input
                id="prof-full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  markDirty();
                }}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="prof-first-name" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                What should we call you?
              </label>
              <input
                id="prof-first-name"
                type="text"
                required
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value);
                  markDirty();
                }}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="prof-email" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Email
              </label>
              <input
                id="prof-email"
                type="email"
                value={profile.email}
                readOnly
                aria-readonly="true"
                className="w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-surface)] px-3.5 py-2.5 text-[16px] text-[var(--oya-muted)] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prof-timezone" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Time zone
              </label>
              <select
                id="prof-timezone"
                value={timezone}
                onChange={(e) => {
                  setTimezone(e.target.value);
                  markDirty();
                }}
                className={selectClass}
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz.iana} value={tz.iana}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-4 bg-[var(--oya-bg)] rounded-[12px] border border-[var(--oya-border)] px-3.5 py-2.5 min-h-[52px]">
              <span id="prof-reminders-label" className="font-heading text-[16px] text-[var(--oya-text)]">
                Email reminders
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={remindersEnabled}
                aria-labelledby="prof-reminders-label"
                onClick={() => {
                  setRemindersEnabled((prev) => !prev);
                  markDirty();
                }}
                className={`relative inline-flex items-center shrink-0 w-[56px] h-[34px] rounded-full border transition-colors p-1 ${
                  remindersEnabled
                    ? 'bg-[var(--oya-text)] border-[var(--oya-text)] justify-end'
                    : 'bg-[var(--oya-surface)] border-[var(--oya-border)] justify-start'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-6 h-6 rounded-full transition-colors ${
                    remindersEnabled ? 'bg-[var(--oya-bg)]' : 'bg-[var(--oya-muted)]'
                  }`}
                />
              </button>
            </div>

            <div>
              <span id="prof-appearance-label" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                Appearance
              </span>
              <div
                role="group"
                aria-labelledby="prof-appearance-label"
                className="bg-[var(--oya-bg)] rounded-[12px] border border-[var(--oya-border)] p-1 grid grid-cols-3 gap-1"
              >
                {THEME_OPTIONS.map((opt) => {
                  const selected = themePreference === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onChangeThemePreference(opt.value)}
                      className={`min-h-[44px] rounded-[8px] font-heading text-[15px] transition-colors ${
                        selected
                          ? 'bg-[var(--oya-text)] text-[var(--oya-bg)]'
                          : 'text-[var(--oya-muted)] hover:text-[var(--oya-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section aria-labelledby="prof-qualify-heading" className="bg-[var(--oya-surface)] rounded-[20px] p-4 space-y-4">
            <h2 id="prof-qualify-heading" className="font-heading text-[20px] text-[var(--oya-text)]">
              Help us check if you qualify
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prof-nationality" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Nationality
                </label>
                <input
                  id="prof-nationality"
                  type="text"
                  value={nationality}
                  onChange={(e) => {
                    setNationality(e.target.value);
                    markDirty();
                  }}
                  placeholder="Nigerian"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="prof-country" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Country you live in
                </label>
                <input
                  id="prof-country"
                  type="text"
                  value={countryOfResidence}
                  onChange={(e) => {
                    setCountryOfResidence(e.target.value);
                    markDirty();
                  }}
                  placeholder="Nigeria"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="prof-education" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Education level
                </label>
                <select
                  id="prof-education"
                  value={educationLevel}
                  onChange={(e) => {
                    setEducationLevel(e.target.value);
                    markDirty();
                  }}
                  className={selectClass}
                >
                  {EDUCATION_LEVELS.map((opt) => (
                    <option key={opt.value || 'empty'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="prof-level" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Current level
                </label>
                <select
                  id="prof-level"
                  value={level}
                  onChange={(e) => {
                    setLevel(e.target.value);
                    markDirty();
                  }}
                  className={selectClass}
                >
                  <option value="">Select level</option>
                  {levelOptions.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="prof-institution" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Institution
                </label>
                <input
                  id="prof-institution"
                  type="text"
                  value={institution}
                  onChange={(e) => {
                    setInstitution(e.target.value);
                    markDirty();
                  }}
                  placeholder="University of Lagos"
                  className={inputClass}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="prof-course" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Course
                </label>
                <input
                  id="prof-course"
                  type="text"
                  value={course}
                  onChange={(e) => {
                    setCourse(e.target.value);
                    markDirty();
                  }}
                  placeholder="Computer Science"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="prof-cgpa" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  CGPA
                </label>
                <input
                  id="prof-cgpa"
                  type="text"
                  inputMode="decimal"
                  value={cgpa}
                  onChange={(e) => {
                    setCgpa(e.target.value);
                    markDirty();
                  }}
                  placeholder="4.20"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="prof-cgpa-scale" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Scale
                </label>
                <select
                  id="prof-cgpa-scale"
                  value={cgpaScale}
                  onChange={(e) => {
                    setCgpaScale(e.target.value);
                    markDirty();
                  }}
                  className={selectClass}
                >
                  <option value="5.0">out of 5.0</option>
                  <option value="4.0">out of 4.0</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="prof-grad-year" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Graduation year
                </label>
                <input
                  id="prof-grad-year"
                  type="text"
                  inputMode="numeric"
                  value={graduationYear}
                  onChange={(e) => {
                    setGraduationYear(e.target.value);
                    markDirty();
                  }}
                  placeholder="2027"
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {error && (
            <div
              role="alert"
              className="rounded-[12px] bg-[var(--oya-surface)] border border-[#f06543] p-4 text-[16px] text-[var(--oya-text)]"
            >
              {error}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="submit"
              disabled={saveState === 'saving'}
              className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 hover:opacity-95 disabled:opacity-60"
            >
              {saveState === 'saving'
                ? 'Saving…'
                : saveState === 'saved'
                  ? 'Saved'
                  : 'Save changes'}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:bg-[var(--oya-surface)]"
            >
              {isDemo ? 'Exit sample mode' : 'Sign out'}
            </button>

            <button
              type="button"
              onClick={() => setDeleteDialogOpen(true)}
              className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-muted)] font-heading text-[16px] px-5 py-2.5 hover:text-[var(--oya-text)] hover:border-[var(--oya-text)]"
            >
              Delete my account
            </button>
          </div>
        </form>
      </div>

      {deleteDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 bg-[#0e1621]/70 flex items-center justify-center p-5"
        >
          <div className="w-full max-w-[390px] bg-[var(--oya-bg)] rounded-[20px] border border-[var(--oya-border)] p-5 space-y-4">
            <h2 id="delete-account-title" className="font-heading text-[24px] text-[var(--oya-text)]">
              Delete your account?
            </h2>
            <p className="text-[16px] text-[var(--oya-muted)] leading-relaxed">
              This permanently deletes all your saved opportunities, reminders, and profile details. You cannot undo this.
            </p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-text)] text-[var(--oya-bg)] font-heading text-[16px] px-5 py-2.5 disabled:opacity-60"
              >
                {deleting ? 'Deleting…' : 'Yes, delete my account'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteDialogOpen(false)}
                className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:bg-[var(--oya-surface)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

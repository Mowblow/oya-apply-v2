import { useState } from 'react';
import type { EffectiveTheme } from '../lib/theme';
import { deriveFirstName, getTimezoneOptions } from '../lib/timezones';
import type { UserProfile } from '../types';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

interface OnboardingScreenProps {
  profile: UserProfile;
  onSaveProfile: (updates: Partial<Omit<UserProfile, 'userId'>>) => Promise<void>;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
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

export function OnboardingScreen({
  profile,
  onSaveProfile,
  effectiveTheme,
  onToggleTheme,
}: OnboardingScreenProps) {
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos';
  const initialTz = profile.timezone || browserTz;

  const [fullName, setFullName] = useState(profile.fullName || '');
  const [firstName, setFirstName] = useState(
    profile.firstName || deriveFirstName(profile.fullName, profile.email)
  );
  const [timezone, setTimezone] = useState(initialTz);

  const [nationality, setNationality] = useState(profile.nationality || '');
  const [countryOfResidence, setCountryOfResidence] = useState(profile.countryOfResidence || '');
  const [educationLevel, setEducationLevel] = useState(profile.educationLevel || '');
  const [institution, setInstitution] = useState(profile.institution || '');
  const [course, setCourse] = useState(profile.course || '');
  const [level, setLevel] = useState(profile.level || '');
  const [cgpa, setCgpa] = useState(profile.cgpa || '');
  const [cgpaScale, setCgpaScale] = useState(profile.cgpaScale || '5.0');
  const [graduationYear, setGraduationYear] = useState(profile.graduationYear || '');

  const [error, setError] = useState<string | null>(null);
  const [savingMode, setSavingMode] = useState<'all' | 'skip' | null>(null);

  const timezoneOptions = getTimezoneOptions(timezone);
  const levelOptions =
    level && !CURRENT_LEVEL_OPTIONS.includes(level)
      ? [level, ...CURRENT_LEVEL_OPTIONS]
      : CURRENT_LEVEL_OPTIONS;

  const validateRequired = (): boolean => {
    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return false;
    }
    if (!firstName.trim()) {
      setError('Please enter what we should call you.');
      return false;
    }
    setError(null);
    return true;
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateRequired() || savingMode) return;
    setSavingMode('all');
    try {
      await onSaveProfile({
        fullName: fullName.trim(),
        firstName: firstName.trim(),
        timezone: timezone || 'Africa/Lagos',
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your details. Please try again.');
      setSavingMode(null);
    }
  };

  const handleSkipOptional = async () => {
    if (!validateRequired() || savingMode) return;
    setSavingMode('skip');
    try {
      await onSaveProfile({
        fullName: fullName.trim(),
        firstName: firstName.trim(),
        timezone: timezone || 'Africa/Lagos',
        onboarded: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your details. Please try again.');
      setSavingMode(null);
    }
  };

  const inputClass =
    'w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]';
  const selectClass =
    'w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] focus:outline-none focus:border-[#246eb9]';

  return (
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-12">
      <div className="w-full max-w-[430px] lg:max-w-xl mx-auto px-5 pt-6">
        <header className="flex items-center justify-between gap-4 mb-6">
          <Logo size="auth" />
          <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />
        </header>

        <main>
          <h1 className="font-heading text-[32px] leading-tight text-[var(--oya-text)] mb-2">
            About you
          </h1>
          <p className="text-[16px] text-[var(--oya-muted)] mb-6">
            Confirm your name and time zone so your deadline countdowns and reminder emails arrive on time.
          </p>

          <form onSubmit={handleSaveAll} className="space-y-6" noValidate>
            <section className="bg-[var(--oya-surface)] rounded-[20px] p-4 space-y-4">
              <div>
                <label htmlFor="ob-full-name" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Full name
                </label>
                <input
                  id="ob-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Ola Adeyemi"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="ob-first-name" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  What should we call you?
                </label>
                <input
                  id="ob-first-name"
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Ola"
                  className={inputClass}
                />
                <p className="text-[16px] text-[var(--oya-muted)] mt-1">
                  Used in your greeting and reminder emails.
                </p>
              </div>

              <div>
                <label htmlFor="ob-timezone" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Time zone
                </label>
                <select
                  id="ob-timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className={selectClass}
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz.iana} value={tz.iana}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            <section aria-labelledby="ob-optional-heading" className="bg-[var(--oya-surface)] rounded-[20px] p-4 space-y-4">
              <div>
                <h2 id="ob-optional-heading" className="font-heading text-[20px] text-[var(--oya-text)]">
                  Help us check if you qualify
                </h2>
                <p className="text-[16px] text-[var(--oya-muted)] mt-1">
                  Optional. Fill in what you want, or skip for now.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ob-nationality" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Nationality
                  </label>
                  <input
                    id="ob-nationality"
                    type="text"
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    placeholder="Nigerian"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="ob-country" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Country you live in
                  </label>
                  <input
                    id="ob-country"
                    type="text"
                    value={countryOfResidence}
                    onChange={(e) => setCountryOfResidence(e.target.value)}
                    placeholder="Nigeria"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="ob-education" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Education level
                  </label>
                  <select
                    id="ob-education"
                    value={educationLevel}
                    onChange={(e) => setEducationLevel(e.target.value)}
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
                  <label htmlFor="ob-level" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Current level
                  </label>
                  <select
                    id="ob-level"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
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
                  <label htmlFor="ob-institution" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Institution
                  </label>
                  <input
                    id="ob-institution"
                    type="text"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="University of Lagos"
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="ob-course" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Course
                  </label>
                  <input
                    id="ob-course"
                    type="text"
                    value={course}
                    onChange={(e) => setCourse(e.target.value)}
                    placeholder="Computer Science"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="ob-cgpa" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    CGPA
                  </label>
                  <input
                    id="ob-cgpa"
                    type="text"
                    inputMode="decimal"
                    value={cgpa}
                    onChange={(e) => setCgpa(e.target.value)}
                    placeholder="4.20"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="ob-cgpa-scale" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Scale
                  </label>
                  <select
                    id="ob-cgpa-scale"
                    value={cgpaScale}
                    onChange={(e) => setCgpaScale(e.target.value)}
                    className={selectClass}
                  >
                    <option value="5.0">out of 5.0</option>
                    <option value="4.0">out of 4.0</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="ob-grad-year" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Graduation year
                  </label>
                  <input
                    id="ob-grad-year"
                    type="text"
                    inputMode="numeric"
                    value={graduationYear}
                    onChange={(e) => setGraduationYear(e.target.value)}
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

            <div className="space-y-3 pt-1">
              <button
                type="submit"
                disabled={savingMode !== null}
                className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 hover:opacity-95 disabled:opacity-60"
              >
                {savingMode === 'all' ? 'Saving…' : 'Save and continue'}
              </button>

              <button
                type="button"
                disabled={savingMode !== null}
                onClick={handleSkipOptional}
                className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:bg-[var(--oya-surface)] disabled:opacity-60"
              >
                {savingMode === 'skip' ? 'Saving…' : 'Skip the optional part'}
              </button>
            </div>
          </form>
        </main>
      </div>
    </div>
  );
}

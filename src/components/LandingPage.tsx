import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { EffectiveTheme } from '../lib/theme';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';
import { Swoosh } from './ui/Swoosh';

/** Show the 30-student survey results in the Problem section. */
export const SHOW_SURVEY = true;

interface LandingPageProps {
  onGoogleSignIn: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
  authLoading: boolean;
  authError: string | null;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
}

type FooterDialogKey = 'privacy' | 'terms' | 'contact' | null;

const STARRED_MESSAGES = [
  {
    group: 'CSC 300L class group',
    text: 'Bright Minds Scholarship is open. Apply before 12 Dec.',
    meta: 'Starred 20 Nov',
    closed: 'Closed 7 days ago',
    delay: '0ms',
  },
  {
    group: 'Ilorin Tech Hub',
    text: 'Paid 6-month internship for students. Closes 30 Nov.',
    meta: 'Starred 14 Nov',
    closed: 'Closed 19 days ago',
    delay: '700ms',
  },
  {
    group: 'Opportunities Daily',
    text: '₦300k research grant for undergrads. Deadline 5 Dec.',
    meta: 'Starred 28 Nov',
    closed: 'Closed 14 days ago',
    delay: '1400ms',
  },
];

const HERO_TRACKER_ROWS = [
  {
    num: '2',
    name: 'Bright Futures Undergraduate Scholarship',
    meta: 'Closes Mon 21 Dec',
    urgent: true,
    delay: '200ms',
  },
  {
    num: '12',
    name: 'Kwara Youth Innovation Grant',
    meta: 'Closes Thu 31 Dec',
    urgent: false,
    delay: '320ms',
  },
  {
    num: '27',
    name: 'Halden Foods Graduate Trainee',
    meta: 'Closes Fri 15 Jan',
    urgent: false,
    delay: '440ms',
  },
];

const TRACKED_ROWS = [
  {
    num: '9',
    name: 'Ilorin Tech Hub Summer Internship',
    meta: 'CV ready. Cover letter to do.',
  },
  {
    num: '16',
    name: 'Undergraduate Research Grant',
    meta: 'Next reminder: halfway point',
  },
];

const REMINDER_TIMELINE = [
  { when: 'Next day', date: 'Sun 20 Dec, sent', kind: 'done' as const },
  { when: 'Halfway', date: 'Sat 2 Jan', kind: 'pending' as const },
  { when: 'A week before', date: 'Fri 8 Jan', kind: 'pending' as const },
  { when: '2 days before', date: 'Wed 13 Jan', kind: 'pending' as const },
  { when: 'Morning of', date: 'Fri 15 Jan, 8am', kind: 'urgent' as const },
];

const PREPARE_CHECKLIST = [
  { item: 'CV', note: 'one page, PDF', done: true },
  { item: 'Transcript', note: 'stamped copy', done: false },
  { item: 'Essay', note: '500 words, a problem you want to solve', done: false },
  { item: 'Reference letter', note: 'from a lecturer', done: false },
];

const EMAIL_SCHEDULE = [
  { when: 'The next day', note: "so it's on your radar" },
  { when: 'Halfway there', note: 'time to start' },
  { when: 'A week before', note: 'finish your documents' },
  { when: '2 days before', note: 'submit soon' },
  { when: 'The morning of', note: 'last call' },
];

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

function useRevealSection(reducedMotion: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'pending' | 'in'>('idle');

  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion || typeof IntersectionObserver === 'undefined') {
      setState('idle');
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) {
      setState('in');
      return;
    }
    setState('pending');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setState('in');
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion]);

  const className =
    state === 'pending'
      ? 'oa-reveal-pending'
      : state === 'in'
        ? 'oa-reveal-in'
        : '';

  return { ref, className };
}

function GoogleIcon() {
  return (
    <span
      className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-white"
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" className="h-[18px] w-[18px]" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
    </span>
  );
}

function CheckIcon({
  stroke = '#4cb944',
  sizeClass = 'h-7 w-7',
  strokeWidth = 3,
}: {
  stroke?: string;
  sizeClass?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={sizeClass}
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function DotGrid({
  filledCount,
  fillColor,
  label,
}: {
  filledCount: number;
  fillColor: string;
  label: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className="grid max-w-[360px] grid-cols-15 gap-[6px]"
    >
      {Array.from({ length: 30 }, (_, i) => (
        <span
          key={i}
          className="aspect-square rounded-full"
          style={
            i < filledCount
              ? { backgroundColor: fillColor }
              : { border: '2px solid var(--dotOff)', boxSizing: 'border-box' }
          }
        />
      ))}
    </div>
  );
}

function RevealBand({
  children,
  reducedMotion,
  className = '',
}: {
  children: ReactNode;
  reducedMotion: boolean;
  className?: string;
}) {
  const reveal = useRevealSection(reducedMotion);
  return (
    <div ref={reveal.ref} className={`${className} ${reveal.className}`.trim()}>
      {children}
    </div>
  );
}

export function LandingPage({
  onGoogleSignIn,
  onCreateAccount,
  onSignIn,
  authLoading,
  authError,
  effectiveTheme,
  onToggleTheme,
}: LandingPageProps) {
  const reducedMotion = useReducedMotion();
  const problemRef = useRef<HTMLElement | null>(null);
  const [problemPaused, setProblemPaused] = useState(false);
  const [footerDialog, setFooterDialog] = useState<FooterDialogKey>(null);

  // Pause Problem section looping animations when scrolled off-screen
  useEffect(() => {
    const el = problemRef.current;
    if (!el || reducedMotion || typeof IntersectionObserver === 'undefined') {
      setProblemPaused(false);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setProblemPaused(!entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion]);

  // Close footer dialog on Escape
  useEffect(() => {
    if (!footerDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFooterDialog(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [footerDialog]);

  const googleLabel = authLoading ? 'Signing in...' : 'Continue with Google';

  return (
    <div className="oa-landing">
      {/* Header */}
      <header className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-[clamp(20px,4vw,40px)] py-5">
        <a
          href="/"
          aria-label="Oya Apply home"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
          }}
          className="inline-flex min-h-[44px] shrink-0 items-center"
        >
          <Logo size="header" />
        </a>
        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
          <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />
          <button
            type="button"
            onClick={onSignIn}
            disabled={authLoading}
            className="oa-btn-outline inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-[12px] px-[18px] text-[17px] font-bold leading-none disabled:opacity-60"
          >
            Sign in
          </button>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-[clamp(48px,6vw,96px)] px-[clamp(20px,4vw,40px)] pb-[clamp(64px,8vw,112px)] pt-[clamp(24px,5vw,72px)]">
          <div className="flex min-w-0 flex-[1_1_460px] flex-col gap-6">
            <h1 className="m-0 text-[clamp(44px,5.6vw,80px)] font-extrabold leading-[1.02] tracking-[-1.5px] text-[var(--text)]">
              Less saving.
              <br />
              More{' '}
              <span className="relative inline-block">
                applying.
                <Swoosh
                  left="2%"
                  bottom="-0.16em"
                  width="92%"
                  className="oa-swoosh-hero"
                />
              </span>
            </h1>

            <p className="m-0 max-w-[520px] text-[clamp(18px,1.5vw,21px)] text-[var(--muted)]">
              Found a scholarship, internship or job on WhatsApp? Share it to Oya
              Apply. We find the deadline, check if you qualify, and email you
              before it closes.
            </p>

            {authError && (
              <div
                role="alert"
                className="rounded-[12px] border-[1.5px] border-[#f06543] bg-[var(--card)] px-4 py-3 text-[16px] text-[var(--text)]"
              >
                {authError}
              </div>
            )}

            <div className="mt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="oa-btn-primary inline-flex min-h-[56px] flex-[1_1_260px] items-center justify-center gap-3 rounded-[14px] px-6 text-[18px] font-bold disabled:opacity-60"
              >
                <GoogleIcon />
                <span>{googleLabel}</span>
              </button>
              <button
                type="button"
                onClick={onCreateAccount}
                disabled={authLoading}
                className="oa-btn-outline inline-flex min-h-[56px] flex-[1_1_180px] items-center justify-center rounded-[14px] px-6 text-[18px] font-bold disabled:opacity-60"
              >
                Create account
              </button>
            </div>

            <p className="m-0 text-[16px] text-[var(--muted)]">
              Free to use. Built for students in Nigeria. Works in your phone&apos;s
              browser.
            </p>
          </div>

          {/* Phone mockup */}
          <div className="flex min-w-0 flex-[1_1_340px] justify-center">
            <div
              role="img"
              aria-label="The Oya Apply tracker showing three saved opportunities with days left"
              className="flex w-[min(100%,360px)] flex-col gap-[14px] rounded-[44px] border-[10px] border-[var(--phoneFrame)] bg-[var(--bg)] px-4 pb-5 pt-[22px] shadow-[0_30px_60px_-20px_rgba(16,24,35,0.25)]"
            >
              <div className="flex items-baseline justify-between">
                <span className="font-heading text-[22px] font-extrabold text-[var(--text)]">
                  Your tracker
                </span>
                <span className="text-[14px] text-[var(--muted)]">4 saved</span>
              </div>

              <div className="flex items-center gap-[10px] rounded-[14px] border-[1.5px] border-dashed border-[var(--borderStrong)] px-[14px] py-3 text-[15px] text-[var(--muted)]">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-5 w-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>Paste a message, link or screenshot</span>
              </div>

              {HERO_TRACKER_ROWS.map((row) => (
                <div
                  key={row.name}
                  className="oa-tracker-row flex items-center gap-3 rounded-[16px] border border-[var(--border)] bg-[var(--card)] p-[10px]"
                  style={{ ['--oa-delay' as string]: row.delay }}
                >
                  <div
                    className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-[12px] ${
                      row.urgent
                        ? 'bg-[#f06543] text-[#17253a]'
                        : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    <span className="font-heading text-[26px] font-extrabold leading-none tabular-nums">
                      {row.num}
                    </span>
                    <span className="text-[12px] font-bold leading-[1.2]">
                      days left
                    </span>
                  </div>
                  <div className="flex min-w-0 flex-col gap-[2px]">
                    <span className="text-[15px] font-bold leading-[1.3] text-[var(--text)]">
                      {row.name}
                    </span>
                    <span className="text-[13px] text-[var(--muted)]">
                      {row.meta}
                    </span>
                  </div>
                </div>
              ))}

              <div
                className="oa-tracker-row flex items-center gap-3 rounded-[16px] border border-[var(--border)] p-[10px]"
                style={{ ['--oa-delay' as string]: '560ms' }}
              >
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[12px] border-2 border-[#4cb944]">
                  <CheckIcon stroke="#4cb944" sizeClass="h-7 w-7" strokeWidth={3} />
                </div>
                <div className="flex min-w-0 flex-col gap-[2px]">
                  <span className="text-[15px] font-bold leading-[1.3] text-[var(--muted)]">
                    Lagos Creative Writing Grant
                  </span>
                  <span className="text-[13px] text-[var(--muted)]">
                    Applied · reminders off
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Problem */}
        <section
          ref={problemRef}
          className={`bg-[var(--surface)] py-[clamp(64px,8vw,112px)] ${
            problemPaused ? 'oa-paused' : ''
          }`}
        >
          <RevealBand
            reducedMotion={reducedMotion}
            className="mx-auto flex max-w-[1200px] flex-col gap-[clamp(32px,4vw,56px)] px-[clamp(20px,4vw,40px)]"
          >
            <div className="flex max-w-[880px] flex-col gap-4">
              <h2 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-[1.08] tracking-[-0.8px] text-[var(--text)]">
                You starred it. Then you{' '}
                <span className="relative inline-block">
                  forgot.
                  <Swoosh width="96%" className="oa-swoosh-scroll" />
                </span>
              </h2>
              <p className="m-0 max-w-[680px] text-[var(--muted)]">
                A scholarship drops in the class group. You star it, screenshot
                it, plan to apply this weekend. By the time you open it again,
                the form has closed.
              </p>
            </div>

            <div className="flex flex-wrap gap-6">
              {/* Card A: Starred messages */}
              <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-4 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(20px,3vw,36px)]">
                <div className="flex flex-col gap-1">
                  <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                    In your starred messages
                  </h3>
                  <p className="m-0 text-[16px] text-[var(--muted)]">
                    Deadlines pass quietly.
                  </p>
                </div>

                {STARRED_MESSAGES.map((m) => (
                  <div
                    key={m.group}
                    className="flex items-start gap-3 rounded-[16px] bg-[var(--surface)] p-[14px]"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="mt-[2px] h-5 w-5 shrink-0"
                      fill="#f5ee9e"
                      stroke="var(--muted)"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                    >
                      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />
                    </svg>
                    <div className="flex min-w-0 flex-1 flex-col gap-1 text-[15px] leading-[1.4]">
                      <span className="font-bold text-[var(--text)]">
                        {m.group}
                      </span>
                      <span className="text-[var(--text)]">{m.text}</span>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
                        <span className="text-[14px] text-[var(--muted)]">
                          {m.meta}
                        </span>
                        <span
                          className="oa-stamp-pill inline-flex min-h-[26px] items-center rounded-full bg-[#f06543] px-[10px] text-[13px] font-bold text-[#17253a]"
                          style={{ ['--oa-delay' as string]: m.delay }}
                        >
                          {m.closed}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Card B: In Oya Apply */}
              <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-4 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(20px,3vw,36px)]">
                <div className="flex flex-col gap-1">
                  <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                    In Oya Apply
                  </h3>
                  <p className="m-0 text-[16px] text-[var(--muted)]">
                    Every deadline counts down, out loud.
                  </p>
                </div>

                {/* Animated row 1 */}
                <div className="flex items-center gap-[14px] rounded-[16px] bg-[var(--surface)] p-[14px]">
                  <div className="relative h-[68px] w-[68px] shrink-0">
                    <div className="oa-anim-hide absolute inset-0 flex flex-col items-center justify-center rounded-[14px] bg-[#f06543] text-[#17253a]">
                      <span className="font-heading text-[28px] font-extrabold leading-none tabular-nums">
                        2
                      </span>
                      <span className="text-[12px] font-bold">days left</span>
                    </div>
                    <div className="oa-anim-show absolute inset-0 flex items-center justify-center rounded-[14px] border-2 border-[#4cb944] bg-[var(--card)]">
                      <CheckIcon
                        stroke="#4cb944"
                        sizeClass="h-[30px] w-[30px]"
                        strokeWidth={3}
                      />
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1 text-[15px] leading-[1.4]">
                    <span className="font-bold text-[var(--text)]">
                      Bright Futures Undergraduate Scholarship
                    </span>
                    <div className="grid">
                      <span className="oa-anim-hide col-start-1 row-start-1 text-[14px] text-[var(--muted)] opacity-0">
                        Reminder sent this morning
                      </span>
                      <span className="oa-anim-show col-start-1 row-start-1 text-[14px] text-[var(--muted)]">
                        Applied. Reminders off.
                      </span>
                    </div>
                  </div>
                </div>

                {TRACKED_ROWS.map((row) => (
                  <div
                    key={row.name}
                    className="flex items-center gap-[14px] rounded-[16px] bg-[var(--surface)] p-[14px]"
                  >
                    <div className="flex h-[68px] w-[68px] shrink-0 flex-col items-center justify-center rounded-[14px] border border-[var(--border)] bg-[var(--card)] text-[var(--text)]">
                      <span className="font-heading text-[28px] font-extrabold leading-none tabular-nums">
                        {row.num}
                      </span>
                      <span className="text-[12px] font-bold">days left</span>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1 text-[15px] leading-[1.4]">
                      <span className="font-bold text-[var(--text)]">
                        {row.name}
                      </span>
                      <span className="text-[14px] text-[var(--muted)]">
                        {row.meta}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {SHOW_SURVEY && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap gap-6">
                  <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(24px,3vw,40px)]">
                    <span className="font-heading text-[clamp(64px,7vw,104px)] font-extrabold leading-[0.9] tracking-[-2px] text-[var(--text)] tabular-nums">
                      27{' '}
                      <span className="text-[0.4em] tracking-normal text-[var(--muted)]">
                        of 30
                      </span>
                    </span>
                    <span className="text-[clamp(18px,1.5vw,21px)] font-bold text-[var(--text)]">
                      students we asked had missed an opportunity they meant to
                      apply for.
                    </span>
                    <DotGrid
                      filledCount={27}
                      fillColor="#f06543"
                      label="27 of 30 dots filled"
                    />
                  </div>

                  <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(24px,3vw,40px)]">
                    <span className="font-heading text-[clamp(64px,7vw,104px)] font-extrabold leading-[0.9] tracking-[-2px] text-[var(--text)] tabular-nums">
                      26{' '}
                      <span className="text-[0.4em] tracking-normal text-[var(--muted)]">
                        of 30
                      </span>
                    </span>
                    <span className="text-[clamp(18px,1.5vw,21px)] font-bold text-[var(--text)]">
                      find opportunities on WhatsApp, where they scroll away
                      fast.
                    </span>
                    <DotGrid
                      filledCount={26}
                      fillColor="var(--text)"
                      label="26 of 30 dots filled"
                    />
                  </div>
                </div>
                <p className="m-0 text-[15px] text-[var(--muted)]">
                  From our survey of 30 students, mostly in Ilorin, December
                  2026.
                </p>
              </div>
            )}
          </RevealBand>
        </section>

        {/* How it works */}
        <section className="mx-auto max-w-[1200px] px-[clamp(20px,4vw,40px)] py-[clamp(64px,8vw,112px)]">
          <RevealBand
            reducedMotion={reducedMotion}
            className="flex flex-col gap-[clamp(32px,4vw,56px)]"
          >
            <h2 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-[1.08] tracking-[-0.8px] text-[var(--text)]">
              How it{' '}
              <span className="relative inline-block">
                works
                <Swoosh width="100%" className="oa-swoosh-scroll" />
              </span>
            </h2>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-6">
              {/* Share or paste it */}
              <div className="flex flex-col gap-4">
                <div className="flex h-[220px] flex-col justify-center gap-[10px] rounded-[20px] bg-[var(--surface)] p-5">
                  <div className="max-w-[88%] self-start rounded-[4px_16px_16px_16px] border border-[var(--border)] bg-[var(--card)] px-3 py-[10px] text-[14px] leading-[1.4] text-[var(--text)]">
                    <b>Kwara Youth Innovation Grant</b> now open. ₦500,000 for
                    student founders. Apply by 31st Dec.
                  </div>
                  <div className="inline-flex items-center gap-2 self-end rounded-full border-[1.5px] border-[var(--borderStrong)] bg-[var(--card)] px-[14px] py-2 text-[14px] font-bold text-[var(--text)]">
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="h-[18px] w-[18px]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13" />
                    </svg>
                    <span>Share to Oya Apply</span>
                  </div>
                </div>
                <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                  Share or paste it
                </h3>
                <p className="m-0 text-[var(--muted)]">
                  Share a WhatsApp message straight to the app, paste a link, or
                  upload up to 3 screenshots of a flyer.
                </p>
              </div>

              {/* Check what we found */}
              <div className="flex flex-col gap-4">
                <div className="flex h-[220px] flex-col justify-center gap-2 rounded-[20px] bg-[var(--surface)] p-5 text-[14px]">
                  <div className="flex justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-3 py-[10px]">
                    <span className="text-[var(--muted)]">Deadline</span>
                    <b className="text-[var(--text)]">Thu 31 Dec, 11:59pm</b>
                  </div>
                  <div className="flex justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] px-3 py-[10px]">
                    <span className="text-[var(--muted)]">Amount</span>
                    <b className="text-[var(--text)]">₦500,000</b>
                  </div>
                  <div className="flex justify-between gap-3 rounded-[12px] bg-[#f5ee9e] px-3 py-[10px] text-[#17253a]">
                    <span>Open to</span>
                    <b className="text-right">Kwara residents? Please check</b>
                  </div>
                </div>
                <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                  Check what we found
                </h3>
                <p className="m-0 text-[var(--muted)]">
                  We pull out the deadline and the rules. Anything we had to
                  guess is highlighted so you can fix it.
                </p>
              </div>

              {/* Get reminded */}
              <div className="flex flex-col gap-4">
                <div className="flex h-[220px] flex-col justify-center gap-[9px] rounded-[20px] bg-[var(--surface)] p-5 text-[14px]">
                  {REMINDER_TIMELINE.map((t) => (
                    <div key={t.when} className="flex items-center gap-[10px]">
                      <span
                        className="h-[14px] w-[14px] shrink-0 rounded-full"
                        style={
                          t.kind === 'done'
                            ? { backgroundColor: '#4cb944' }
                            : t.kind === 'urgent'
                              ? { backgroundColor: '#f06543' }
                              : {
                                  border: '2px solid var(--borderStrong)',
                                  boxSizing: 'border-box',
                                }
                        }
                      />
                      <span className="min-w-[104px] font-bold text-[var(--text)]">
                        {t.when}
                      </span>
                      <span className="text-[var(--muted)]">{t.date}</span>
                    </div>
                  ))}
                </div>
                <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                  Get reminded
                </h3>
                <p className="m-0 text-[var(--muted)]">
                  Emails land at the right moments until the deadline. Tap
                  &ldquo;I&apos;ve applied&rdquo; and they stop.
                </p>
              </div>
            </div>
          </RevealBand>
        </section>

        {/* What it does */}
        <section className="bg-[var(--surface)] py-[clamp(64px,8vw,112px)]">
          <RevealBand
            reducedMotion={reducedMotion}
            className="mx-auto flex max-w-[1200px] flex-col gap-[clamp(32px,4vw,56px)] px-[clamp(20px,4vw,40px)]"
          >
            <div className="flex max-w-[720px] flex-col gap-4">
              <h2 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-[1.08] tracking-[-0.8px] text-[var(--text)]">
                It keeps track, so you don&apos;t{' '}
                <span className="relative inline-block">
                  have to.
                  <Swoosh width="96%" className="oa-swoosh-scroll" />
                </span>
              </h2>
              <p className="m-0 text-[var(--muted)]">
                Four jobs Oya Apply does for every opportunity you save.
              </p>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,480px),1fr))] gap-6">
              {/* Feature 1 */}
              <div className="flex flex-col gap-5 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(20px,2.5vw,32px)]">
                <div className="flex flex-col gap-[6px]">
                  <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                    Reads posts, links and screenshots
                  </h3>
                  <p className="m-0 text-[var(--muted)]">
                    Messy broadcast? Blurry flyer? It finds the date.
                  </p>
                </div>
                <div className="rounded-[16px] bg-[var(--surface)] p-4 text-[15px] leading-[1.6] text-[var(--text)]">
                  *GRADUATE TRAINEE PROGRAMME 2027* Halden Foods is recruiting
                  fresh graduates (2:1 and above) across Lagos and Ilorin.{' '}
                  <span className="rounded-[4px] bg-[#f5ee9e] px-1 py-[1px] font-bold text-[#17253a]">
                    Closing date: 15th January
                  </span>
                  . Forward to your friends!!
                </div>
              </div>

              {/* Feature 2 */}
              <div className="flex flex-col gap-5 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(20px,2.5vw,32px)]">
                <div className="flex flex-col gap-[6px]">
                  <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                    Checks if you qualify
                  </h3>
                  <p className="m-0 text-[var(--muted)]">
                    Against your profile. If you don&apos;t, it tells you why.
                  </p>
                </div>
                <div className="flex flex-col gap-[10px] text-[15px]">
                  <div className="flex items-start gap-3 rounded-[14px] border border-[var(--border)] px-[14px] py-3">
                    <CheckIcon
                      stroke="#4cb944"
                      sizeClass="mt-[1px] h-[22px] w-[22px] shrink-0"
                      strokeWidth={3}
                    />
                    <span className="text-[var(--text)]">
                      <b>You qualify.</b>{' '}
                      <span className="text-[var(--muted)]">
                        300 level, Computer Science, Kwara State.
                      </span>
                    </span>
                  </div>
                  <div className="flex items-start gap-3 rounded-[14px] border-[1.5px] border-[var(--borderStrong)] px-[14px] py-3">
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="mt-[1px] h-[22px] w-[22px] shrink-0 text-[var(--text)]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    >
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                    <span className="text-[var(--text)]">
                      <b>You don&apos;t qualify.</b>{' '}
                      <span className="text-[var(--muted)]">
                        This one is for final-year students only. You&apos;re in
                        300 level.
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Feature 3 */}
              <div className="flex flex-col gap-5 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(20px,2.5vw,32px)]">
                <div className="flex flex-col gap-[6px]">
                  <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                    Lists what to prepare
                  </h3>
                  <p className="m-0 text-[var(--muted)]">
                    Every document and essay rule, as a checklist.
                  </p>
                </div>
                <div className="flex flex-col gap-1 text-[15px]">
                  {PREPARE_CHECKLIST.map((c) => (
                    <div
                      key={c.item}
                      className="flex min-h-[44px] items-center gap-3"
                    >
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${
                          c.done
                            ? 'bg-[#4cb944]'
                            : 'border-2 border-[var(--borderStrong)]'
                        }`}
                        aria-hidden="true"
                      >
                        {c.done && (
                          <CheckIcon
                            stroke="#17253a"
                            sizeClass="h-4 w-4"
                            strokeWidth={3.5}
                          />
                        )}
                      </span>
                      <span className="text-[var(--text)]">
                        <b>{c.item}</b>{' '}
                        <span className="text-[var(--muted)]">{c.note}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Feature 4 */}
              <div className="flex flex-col gap-5 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(20px,2.5vw,32px)]">
                <div className="flex flex-col gap-[6px]">
                  <h3 className="m-0 text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                    Reminds you at the right times
                  </h3>
                  <p className="m-0 text-[var(--muted)]">
                    A live countdown in the app, and emails until you&apos;re
                    done.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 rounded-[16px] bg-[var(--surface)] p-4">
                  <div className="flex h-[76px] w-[76px] shrink-0 flex-col items-center justify-center rounded-[14px] bg-[#f06543] text-[#17253a]">
                    <span className="font-heading text-[32px] font-extrabold leading-none tabular-nums">
                      2
                    </span>
                    <span className="text-[13px] font-bold">days left</span>
                  </div>
                  <div className="flex min-w-0 flex-[1_1_180px] flex-col gap-[10px]">
                    <span className="text-[15px] font-bold leading-[1.3] text-[var(--text)]">
                      Bright Futures Undergraduate Scholarship
                    </span>
                    <button
                      type="button"
                      onClick={onCreateAccount}
                      className="oa-btn-outline inline-flex min-h-[44px] items-center gap-2 self-start rounded-[12px] px-4 text-[15px] font-bold"
                    >
                      <CheckIcon
                        stroke="currentColor"
                        sizeClass="h-[18px] w-[18px]"
                        strokeWidth={2.5}
                      />
                      <span>I&apos;ve applied</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </RevealBand>
        </section>

        {/* Email preview */}
        <section className="mx-auto max-w-[1200px] px-[clamp(20px,4vw,40px)] py-[clamp(64px,8vw,112px)]">
          <RevealBand
            reducedMotion={reducedMotion}
            className="flex flex-wrap items-center gap-[clamp(40px,6vw,96px)]"
          >
            <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
              <h2 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-[1.08] tracking-[-0.8px] text-[var(--text)]">
                A{' '}
                <span className="relative inline-block">
                  nudge,
                  <Swoosh width="92%" className="oa-swoosh-scroll" />
                </span>{' '}
                not spam
              </h2>
              <p className="m-0 text-[var(--muted)]">
                Five short emails, timed to the deadline. Each one says
                what&apos;s left to prepare.
              </p>
              <ul className="m-0 flex list-none flex-col gap-[10px] p-0">
                {EMAIL_SCHEDULE.map((item) => (
                  <li key={item.when} className="flex gap-3">
                    <b className="min-w-[150px] text-[var(--text)]">
                      {item.when}
                    </b>
                    <span className="text-[var(--muted)]">{item.note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 flex-[1_1_480px] overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--card)] shadow-[0_30px_60px_-30px_rgba(16,24,35,0.25)]">
              <div className="flex flex-col gap-1 border-b border-[var(--border)] px-[clamp(18px,2.5vw,28px)] py-[18px] text-[15px]">
                <span className="text-[var(--text)]">
                  <span className="text-[var(--muted)]">From</span>{' '}
                  <b>Oya Apply</b>
                </span>
                <span className="font-heading text-[20px] font-extrabold leading-[1.3] text-[var(--text)]">
                  2 days left: Bright Futures Undergraduate Scholarship
                </span>
              </div>
              <div className="flex flex-col gap-4 p-[clamp(18px,2.5vw,28px)]">
                <p className="m-0 text-[var(--text)]">Hi Tolu,</p>
                <p className="m-0 text-[var(--text)]">
                  The <b>Bright Futures Undergraduate Scholarship</b> closes on{' '}
                  <span className="rounded-[4px] bg-[#f5ee9e] px-[5px] py-[1px] font-bold text-[#17253a]">
                    Monday 21 December, 11:59pm
                  </span>
                  .
                </p>
                <div className="flex flex-col gap-[6px] rounded-[14px] bg-[var(--surface)] px-4 py-[14px] text-[16px] text-[var(--text)]">
                  <b>Still to prepare</b>
                  <span>Transcript (stamped copy)</span>
                  <span>
                    500-word essay: &ldquo;A problem in your community you want
                    to solve&rdquo;
                  </span>
                </div>
                <div className="flex flex-wrap gap-[10px]">
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="oa-btn-primary inline-flex min-h-[48px] items-center rounded-[12px] px-5 font-bold"
                  >
                    Open in Oya Apply
                  </button>
                  <button
                    type="button"
                    onClick={onCreateAccount}
                    className="oa-btn-outline inline-flex min-h-[48px] items-center rounded-[12px] px-5 font-bold"
                  >
                    I&apos;ve applied
                  </button>
                </div>
                <p className="m-0 text-[15px] text-[var(--muted)]">
                  One more reminder comes on the morning it closes.
                </p>
              </div>
            </div>
          </RevealBand>
        </section>

        {/* Final CTA */}
        <section className="px-[clamp(20px,4vw,40px)] pb-[clamp(64px,8vw,112px)]">
          <RevealBand
            reducedMotion={reducedMotion}
            className="oa-vanilla-panel mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-8 rounded-[32px] bg-[var(--ctaBg)] px-[clamp(24px,5vw,80px)] py-[clamp(40px,6vw,88px)]"
          >
            <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-[14px]">
              <h2 className="m-0 text-[clamp(32px,3.6vw,52px)] font-extrabold leading-[1.08] tracking-[-0.8px] text-[#17253a]">
                That flyer in your starred messages? Add it{' '}
                <span className="relative inline-block">
                  now.
                  <Swoosh width="92%" className="oa-swoosh-scroll" />
                </span>
              </h2>
              <p className="m-0 text-[#17253a]">
                It takes about a minute. We&apos;ll handle the remembering.
              </p>
            </div>
            <div className="flex w-full flex-col gap-3 md:w-[340px] md:shrink-0">
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="oa-btn-primary inline-flex min-h-[56px] w-full items-center justify-center gap-3 rounded-[14px] px-6 text-[18px] font-bold disabled:opacity-60"
              >
                <GoogleIcon />
                <span>{googleLabel}</span>
              </button>
              <button
                type="button"
                onClick={onCreateAccount}
                disabled={authLoading}
                className="oa-btn-vanilla-outline inline-flex min-h-[56px] w-full items-center justify-center rounded-[14px] px-6 text-[18px] font-bold disabled:opacity-60"
              >
                Create account
              </button>
            </div>
          </RevealBand>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border)]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-10 gap-y-5 px-[clamp(20px,4vw,40px)] pb-10 pt-8 text-[15px]">
          <div className="flex flex-col gap-[6px]">
            <span className="inline-flex self-start">
              <Logo size="footer" />
            </span>
            <span className="text-[var(--muted)]">
              Less saving. More applying. Made in Nigeria.
            </span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-2 gap-y-1">
            <button
              type="button"
              onClick={() => setFooterDialog('privacy')}
              className="inline-flex min-h-[44px] items-center px-[10px] text-[var(--link)] underline underline-offset-4 hover:opacity-80"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setFooterDialog('terms')}
              className="inline-flex min-h-[44px] items-center px-[10px] text-[var(--link)] underline underline-offset-4 hover:opacity-80"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setFooterDialog('contact')}
              className="inline-flex min-h-[44px] items-center px-[10px] text-[var(--link)] underline underline-offset-4 hover:opacity-80"
            >
              Contact us
            </button>
          </nav>
          <span className="w-full text-[var(--muted)]">© 2026 Oya Apply</span>
        </div>
      </footer>

      {footerDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="oa-footer-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#101823]/60 p-5"
          onClick={() => setFooterDialog(null)}
        >
          <div
            className="w-full max-w-[460px] rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-6 text-[var(--text)] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2
                id="oa-footer-dialog-title"
                className="m-0 text-[22px] font-extrabold text-[var(--text)]"
              >
                {footerDialog === 'privacy'
                  ? 'Privacy'
                  : footerDialog === 'terms'
                    ? 'Terms'
                    : 'Contact us'}
              </h2>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setFooterDialog(null)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--borderStrong)] text-[var(--text)] hover:bg-[var(--surface)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="m-0 text-[16px] leading-relaxed text-[var(--muted)]">
              {footerDialog === 'privacy' &&
                'Your saved opportunities, profile details, and reminder settings are private to your account. You can unsubscribe from reminder emails or delete your account and data anytime from your profile screen.'}
              {footerDialog === 'terms' &&
                'Oya Apply helps you track deadlines and requirements from posts you save. Always confirm final dates, eligibility, and submission rules on the official opportunity page before applying.'}
              {footerDialog === 'contact' &&
                'Have feedback or spotted a deadline issue? Sign in to manage your saved opportunities and reminder preferences from your profile.'}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setFooterDialog(null)}
                className="oa-btn-primary inline-flex min-h-[44px] items-center rounded-[12px] px-5 font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { DateTime } from 'luxon';
import type { Opportunity, Reminder, UserProfile } from '../types';

export function buildDemoSeedData(timezone = 'Africa/Lagos'): {
  profile: UserProfile;
  opportunities: Opportunity[];
  reminders: Reminder[];
} {
  const now = DateTime.now().setZone(timezone);

  const in2Days = now.plus({ days: 2 }).set({ hour: 23, minute: 59, second: 0, millisecond: 0 });
  const in6Days = now.plus({ days: 6 }).set({ hour: 23, minute: 59, second: 0, millisecond: 0 });
  const in19Days = now.plus({ days: 19 }).set({ hour: 23, minute: 59, second: 0, millisecond: 0 });
  const closed3DaysAgo = now.minus({ days: 3 }).set({ hour: 23, minute: 59, second: 0, millisecond: 0 });
  const applied10DaysAgo = now.minus({ days: 10 });

  const profile: UserProfile = {
    userId: 'demo-student',
    fullName: 'Ola Adeyemi',
    firstName: 'Ola',
    email: 'ola.adeyemi@example.edu.ng',
    timezone,
    remindersEnabled: true,
    onboarded: true,
    nationality: 'Nigerian',
    countryOfResidence: 'Nigeria',
    educationLevel: 'undergraduate',
    institution: 'University of Lagos',
    course: 'Computer Science',
    level: '400 level',
    cgpaScale: '5.0',
    graduationYear: '2027',
  };

  const opportunities: Opportunity[] = [
    {
      id: 'demo_bright_futures',
      userId: 'demo-student',
      title: 'Bright Futures Undergraduate Scholarship',
      category: 'scholarship',
      organisation: 'Bright Futures Foundation',
      deadlineAt: in2Days.toUTC().toISO(),
      deadlineSourceText: `Deadline: ${in2Days.toFormat('d MMMM yyyy')}`,
      deadlineConfidence: 'high',
      opensAt: '1st December',
      benefits: '₦500,000 a year towards tuition, plus mentorship.',
      eligibility: [
        'Nigerian undergraduate',
        '200 to 400 level',
        'Minimum CGPA of 3.5',
      ],
      requirements: [
        'Academic transcript',
        'Student ID card',
        'Personal statement (500 words, PDF)',
      ],
      applicationUrl: 'https://brightfutures.example/apply',
      sourceType: 'text',
      rawInput: 'BRIGHT FUTURES UNDERGRADUATE SCHOLARSHIP 2026/27',
      status: 'saved',
      appliedAt: null,
      createdAt: now.toUTC().toISO() || '',
    },
    {
      id: 'demo_backend_intern',
      userId: 'demo-student',
      title: 'Backend Engineering Internship',
      category: 'internship',
      organisation: 'PayStackers Labs',
      deadlineAt: in6Days.toUTC().toISO(),
      deadlineSourceText: `Applications close ${in6Days.toFormat('ccc d MMM')}`,
      deadlineConfidence: 'high',
      opensAt: null,
      benefits: '₦180,000 monthly stipend, remote laptop support, return offer track.',
      eligibility: [
        '300 or 400 level Computer Science or Engineering student',
        'Experience with Node.js or Python',
      ],
      requirements: [
        'CV or resume',
        'GitHub or portfolio link',
      ],
      applicationUrl: 'https://paystackers.example/internships/backend',
      sourceType: 'link',
      rawInput: 'Backend Engineering Internship 2027',
      status: 'saved',
      appliedAt: null,
      createdAt: now.minus({ days: 1 }).toUTC().toISO() || '',
    },
    {
      id: 'demo_grad_trainee',
      userId: 'demo-student',
      title: 'Graduate Trainee Programme 2027',
      category: 'job',
      organisation: 'Atlantic Energy Nigeria',
      deadlineAt: in19Days.toUTC().toISO(),
      deadlineSourceText: `Closing date: ${in19Days.toFormat('d MMM yyyy')}`,
      deadlineConfidence: 'high',
      opensAt: null,
      benefits: 'Competitive graduate salary, health insurance, rotational training.',
      eligibility: [
        'Nigerian graduate or final-year undergraduate',
        'Minimum Second Class Upper (2:1)',
      ],
      requirements: [],
      applicationUrl: 'https://atlanticenergy.example/careers',
      sourceType: 'text',
      rawInput: 'Graduate Trainee Programme 2027',
      status: 'saved',
      appliedAt: null,
      createdAt: now.minus({ days: 2 }).toUTC().toISO() || '',
    },
    {
      id: 'demo_women_tech_grant',
      userId: 'demo-student',
      title: 'Women in Tech Seed Grant',
      category: 'grant',
      organisation: 'Lagos Innovates',
      deadlineAt: null,
      deadlineSourceText: 'Rolling applications reviewed monthly',
      deadlineConfidence: 'none',
      opensAt: null,
      benefits: '₦750,000 equity-free microgrant plus co-working access.',
      eligibility: ['Female founder or student builder in Nigeria'],
      requirements: ['Pitch deck (PDF)'],
      applicationUrl: 'https://lagosinnovates.example/grant',
      sourceType: 'screenshot',
      rawInput: 'Women in Tech Seed Grant',
      status: 'saved',
      appliedAt: null,
      createdAt: now.minus({ days: 3 }).toUTC().toISO() || '',
    },
    {
      id: 'demo_closed_fellowship',
      userId: 'demo-student',
      title: 'Civic Tech Campus Fellowship',
      category: 'fellowship',
      organisation: 'BudgIT Foundation',
      deadlineAt: closed3DaysAgo.toUTC().toISO(),
      deadlineSourceText: `Closed ${closed3DaysAgo.toFormat('d MMM')}`,
      deadlineConfidence: 'high',
      opensAt: null,
      benefits: 'Data journalism training and ₦100,000 project stipend.',
      eligibility: ['Nigerian undergraduate'],
      requirements: [],
      applicationUrl: 'https://civictech.example/apply',
      sourceType: 'text',
      rawInput: 'Civic Tech Campus Fellowship',
      status: 'saved',
      appliedAt: null,
      createdAt: now.minus({ days: 12 }).toUTC().toISO() || '',
    },
    {
      id: 'demo_applied_mtn',
      userId: 'demo-student',
      title: 'MTN Foundation Science & Tech Scholarship',
      category: 'scholarship',
      organisation: 'MTN Foundation',
      deadlineAt: now.plus({ days: 12 }).toUTC().toISO(),
      deadlineSourceText: 'Closes in 12 days',
      deadlineConfidence: 'high',
      opensAt: null,
      benefits: '₦300,000 annual scholarship until graduation.',
      eligibility: ['300 level STEM undergraduate', 'Minimum CGPA of 3.5'],
      requirements: ['Academic transcript', 'Passport photograph'],
      applicationUrl: 'https://mtnfoundation.example/scholarship',
      sourceType: 'text',
      rawInput: 'MTN Foundation Science & Tech Scholarship',
      status: 'applied',
      appliedAt: applied10DaysAgo.toUTC().toISO(),
      createdAt: now.minus({ days: 14 }).toUTC().toISO() || '',
    },
  ];

  const reminders: Reminder[] = [
    {
      id: 'demo_bright_futures_next_day',
      userId: 'demo-student',
      opportunityId: 'demo_bright_futures',
      kind: 'next_day',
      sendAt: in2Days.minus({ days: 1 }).set({ hour: 9, minute: 0 }).toUTC().toISO() || '',
      sentAt: null,
      cancelledAt: null,
      actionToken: 'demo_token_nextday_bright',
    },
    {
      id: 'demo_bright_futures_day_of',
      userId: 'demo-student',
      opportunityId: 'demo_bright_futures',
      kind: 'day_of',
      sendAt: in2Days.set({ hour: 9, minute: 0 }).toUTC().toISO() || '',
      sentAt: null,
      cancelledAt: null,
      actionToken: 'demo_token_dayof_bright',
    },
  ];

  return { profile, opportunities, reminders };
}

export const SAMPLE_WHATSAPP_POST = `*BRIGHT FUTURES UNDERGRADUATE SCHOLARSHIP 2026/27*

Applications are now open for Nigerian undergraduates in 200-400 level with a minimum CGPA of 3.5.

Benefits: ₦500,000 yearly tuition support + mentorship.

Portal opens 1st December. Deadline: 17th December 2026.

Apply at: https://brightfutures.example/apply`;

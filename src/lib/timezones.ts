import { DateTime } from 'luxon';

export interface TimezoneOption {
  iana: string;
  label: string;
}

const CURATED_TIMEZONES: Array<{ iana: string; city: string; abbr?: string }> = [
  { iana: 'Africa/Lagos', city: 'Lagos', abbr: 'WAT' },
  { iana: 'Africa/Accra', city: 'Accra', abbr: 'GMT' },
  { iana: 'Europe/London', city: 'London' },
  { iana: 'Africa/Nairobi', city: 'Nairobi', abbr: 'EAT' },
  { iana: 'Africa/Johannesburg', city: 'Johannesburg', abbr: 'SAST' },
  { iana: 'Africa/Cairo', city: 'Cairo', abbr: 'EET' },
  { iana: 'Europe/Berlin', city: 'Berlin' },
  { iana: 'Europe/Paris', city: 'Paris' },
  { iana: 'America/New_York', city: 'New York' },
  { iana: 'America/Toronto', city: 'Toronto' },
  { iana: 'America/Chicago', city: 'Chicago' },
  { iana: 'America/Los_Angeles', city: 'Los Angeles' },
  { iana: 'Asia/Dubai', city: 'Dubai' },
  { iana: 'Asia/Singapore', city: 'Singapore' },
  { iana: 'UTC', city: 'UTC' },
];

export function formatTimezoneOptionLabel(iana: string, preferredCity?: string, fixedAbbr?: string): string {
  if (iana === 'UTC') return 'UTC';
  const dt = DateTime.now().setZone(iana);
  const city =
    preferredCity ||
    (iana.includes('/') ? iana.split('/').pop()!.replace(/_/g, ' ') : iana);

  if (!dt.isValid) return city;

  if (fixedAbbr) {
    return `${city} (${fixedAbbr})`;
  }

  const short = dt.offsetNameShort;
  if (short && !short.startsWith('GMT') && !short.startsWith('UTC')) {
    return `${city} (${short})`;
  }

  return `${city} (${dt.toFormat('ZZZZ')})`;
}

export function getTimezoneOptions(currentTz?: string): TimezoneOption[] {
  const list: TimezoneOption[] = CURATED_TIMEZONES.map((item) => ({
    iana: item.iana,
    label: formatTimezoneOptionLabel(item.iana, item.city, item.abbr),
  }));

  if (currentTz && currentTz.trim()) {
    const exists = list.some((opt) => opt.iana === currentTz);
    if (!exists) {
      list.unshift({
        iana: currentTz,
        label: formatTimezoneOptionLabel(currentTz),
      });
    }
  }

  return list;
}

export function deriveFirstName(fullName: string | null | undefined, email?: string | null): string {
  const cleaned = (fullName || '').trim();
  if (cleaned) {
    return cleaned.split(/\s+/)[0];
  }
  if (email) {
    return email.split('@')[0];
  }
  return 'Friend';
}

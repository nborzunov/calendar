import { Temporal } from '@js-temporal/polyfill';

const ZONE = 'Europe/Berlin';

export function berlinDate(now: Date): string {
  return Temporal.Instant.from(now.toISOString()).toZonedDateTimeISO(ZONE).toPlainDate().toString();
}

export function addDays(isoDate: string, days: number): string {
  return Temporal.PlainDate.from(isoDate).add({ days }).toString();
}

export function mondayOf(isoDate: string): string {
  const date = Temporal.PlainDate.from(isoDate);
  return date.subtract({ days: date.dayOfWeek - 1 }).toString();
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    return Temporal.PlainDate.from(value).toString() === value;
  } catch {
    return false;
  }
}

export function weekday(isoDate: string): number {
  return Temporal.PlainDate.from(isoDate).dayOfWeek;
}

export function monthOf(isoDate: string): { year: number; month: number; start: string; end: string } {
  const date = Temporal.PlainDate.from(isoDate);
  const start = Temporal.PlainDate.from({ year: date.year, month: date.month, day: 1 });
  const end = start.add({ months: 1 }).subtract({ days: 1 });
  return { year: date.year, month: date.month, start: start.toString(), end: end.toString() };
}

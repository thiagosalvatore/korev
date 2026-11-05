import type {
  AutomationDraft,
  AutomationSchedule,
  TimeWindow,
  Weekday,
} from '../../../korev-desktop/src/shared/model';
import { ALL_DAYS } from '../../../korev-desktop/src/shared/schedule';

export type ScheduleKind = AutomationSchedule['kind'];
export type IntervalUnit = 'minutes' | 'hours';

const MINUTES_PER_HOUR = 60;
const DEFAULT_MINUTES = 10;
export const DEFAULT_TIME = '09:00';
export const DEFAULT_WINDOW: TimeWindow = { from: '09:00', until: '18:00' };
export const MONDAY_FIRST: Weekday[] = [1, 2, 3, 4, 5, 6, 0];

export const NEW_DRAFT: AutomationDraft = {
  name: '',
  prompt: '',
  schedule: {
    kind: 'interval',
    minutes: DEFAULT_MINUTES,
    days: ALL_DAYS,
    window: null,
  },
  repoIds: [],
  enabled: true,
};

export function switchedKind(
  schedule: AutomationSchedule,
  kind: ScheduleKind,
): AutomationSchedule {
  if (kind === schedule.kind) return schedule;
  if (kind === 'times')
    return { kind, times: [DEFAULT_TIME], days: schedule.days };
  return {
    kind,
    minutes: DEFAULT_MINUTES,
    days: schedule.days,
    window: null,
  };
}

export function toggledDay(days: Weekday[], day: Weekday): Weekday[] {
  return days.includes(day)
    ? days.filter((entry) => entry !== day)
    : [...days, day].sort();
}

export function intervalUnit(minutes: number): IntervalUnit {
  return minutes >= MINUTES_PER_HOUR && minutes % MINUTES_PER_HOUR === 0
    ? 'hours'
    : 'minutes';
}

export function intervalMinutes(amount: string, unit: IntervalUnit): number {
  return Number(amount) * (unit === 'hours' ? MINUTES_PER_HOUR : 1);
}

export function intervalAmount(minutes: number, unit: IntervalUnit): string {
  return String(unit === 'hours' ? minutes / MINUTES_PER_HOUR : minutes);
}

// The phone's number pad has no colon, so "0930" becomes "09:30".
export function typedTime(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2
    ? `${digits.slice(0, 2)}:${digits.slice(2)}`
    : digits;
}

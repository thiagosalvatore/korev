import { describe, expect, it } from 'vitest';
import {
  intervalAmount,
  intervalMinutes,
  intervalUnit,
  switchedKind,
  toggledDay,
  typedTime,
} from './scheduleForm';

describe('schedule form', () => {
  it('keeps the days when the schedule kind changes', () => {
    const times = switchedKind(
      { kind: 'interval', minutes: 30, days: [1, 2], window: null },
      'times',
    );
    expect(times).toEqual({ kind: 'times', times: ['09:00'], days: [1, 2] });
    expect(switchedKind(times, 'interval')).toEqual({
      kind: 'interval',
      minutes: 10,
      days: [1, 2],
      window: null,
    });
    expect(switchedKind(times, 'times')).toBe(times);
  });

  it('toggles a day and keeps the days sorted', () => {
    expect(toggledDay([1, 5], 3)).toEqual([1, 3, 5]);
    expect(toggledDay([1, 3, 5], 3)).toEqual([1, 5]);
  });

  it('shows whole hours in hours and the rest in minutes', () => {
    expect(intervalUnit(120)).toBe('hours');
    expect(intervalUnit(90)).toBe('minutes');
    expect(intervalUnit(10)).toBe('minutes');
    expect(intervalAmount(120, 'hours')).toBe('2');
    expect(intervalMinutes('2', 'hours')).toBe(120);
    expect(intervalMinutes('15', 'minutes')).toBe(15);
  });

  it('adds the colon to a typed time', () => {
    expect(typedTime('09')).toBe('09');
    expect(typedTime('093')).toBe('09:3');
    expect(typedTime('0930')).toBe('09:30');
    expect(typedTime('09:301')).toBe('09:30');
  });
});

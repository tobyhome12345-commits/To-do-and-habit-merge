import { describe, expect, it } from 'vitest';
import { reducer } from '../../src/habits/lib/reducer';
import { normalizeState } from '../../src/habits/lib/normalize';
import { isOff, keepsGoing, todayInfo, vacationOn } from '../../src/habits/lib/schedule';
import { currentStreak } from '../../src/habits/lib/streaks';
import { dayContext } from '../../src/mascot/mood';
import { TODAY, days, mkHabit, mkState } from './fixtures';

// TODAY = Tue 24 Nov 2026. Vacation mode from Mon 23 Nov, with "read" kept going.
const read = mkHabit('read');
const gym = mkHabit('gym');
const trip = { from: '2026-11-23', to: null, keep: ['read'] };

describe('vacation mode: habits that keep going', () => {
  it('pauses every habit except the kept ones', () => {
    const s = mkState([read, gym], {}, [trip]);
    expect(isOff(read, s.settings, TODAY)).toBe(false);
    expect(isOff(gym, s.settings, TODAY)).toBe(true);
    expect(todayInfo(read, s, TODAY).kind).toBe('due');
    expect(todayInfo(gym, s, TODAY)).toMatchObject({ kind: 'paused', reason: 'Vacation mode' });
    expect(vacationOn(s.settings, TODAY)).toEqual(trip);
    expect(keepsGoing(trip, 'read')).toBe(true);
    expect(keepsGoing(trip, 'gym')).toBe(false);
  });

  it('kept habits keep real streaks (a missed day counts); paused ones are frozen', () => {
    const done = days('2026-11-20', '2026-11-21', '2026-11-22');
    const s = mkState([read, gym], { read: done, gym: done }, [trip]);
    expect(currentStreak(gym, s, TODAY).count).toBe(3); // 23 Nov was a vacation day for gym
    expect(currentStreak(read, s, TODAY).count).toBe(0); // read was still due on 23 Nov and missed it
  });

  it('Tick only rests when nothing keeps going', () => {
    expect(dayContext(mkState([read, gym], {}, [trip]), TODAY, 9)).toMatchObject({ resting: false, total: 1 });
    expect(dayContext(mkState([read, gym], {}, [{ from: '2026-11-23', to: null }]), TODAY, 9).resting).toBe(true);
  });

  it('starts vacation mode with kept habits, and changes them later without rewriting history', () => {
    let s = mkState([read, gym]);
    s = reducer(s, { type: 'pause', id: 'all', from: '2026-11-20', to: '2026-11-30', keep: ['read', 'read'] });
    expect(s.settings.vacations).toEqual([{ from: '2026-11-20', to: '2026-11-30', keep: ['read'] }]);
    // Already running: the earlier days keep the old choice, the new choice starts today.
    s = reducer(s, { type: 'vacationKeep', keep: ['read', 'gym'], today: TODAY });
    expect(s.settings.vacations).toEqual([
      { from: '2026-11-20', to: '2026-11-23', keep: ['read'] },
      { from: TODAY, to: '2026-11-30', keep: ['read', 'gym'] },
    ]);
    // Changing it again the same day just updates today's part.
    s = reducer(s, { type: 'vacationKeep', keep: [], today: TODAY });
    expect(s.settings.vacations[1]).toEqual({ from: TODAY, to: '2026-11-30' });
    // Resume: the part that started today is dropped, the earlier part stays as history.
    s = reducer(s, { type: 'resume', id: 'all', today: TODAY });
    expect(s.settings.vacations).toEqual([{ from: '2026-11-20', to: '2026-11-23', keep: ['read'] }]);
  });

  it('a vacation that has not started yet is simply updated', () => {
    let s = reducer(mkState([read, gym]), { type: 'pause', id: 'all', from: '2026-12-20', to: null });
    s = reducer(s, { type: 'vacationKeep', keep: ['gym'], today: TODAY });
    expect(s.settings.vacations).toEqual([{ from: '2026-12-20', to: null, keep: ['gym'] }]);
  });

  it('deleting a habit removes it from the kept list', () => {
    const s = reducer(mkState([read, gym], {}, [trip]), { type: 'deleteHabit', id: 'read' });
    expect(s.settings.vacations).toEqual([{ from: '2026-11-23', to: null }]);
  });

  it('saves and loads the kept habits (old saves without them still work)', () => {
    const s = normalizeState({
      habits: [read, gym],
      settings: {
        weekStart: 1,
        vacations: [
          { from: '2026-11-23', to: null, keep: ['read', 'read', 7, ''] },
          { from: '2026-10-01', to: '2026-10-05' },
        ],
      },
    });
    expect(s.settings.vacations).toEqual([
      { from: '2026-10-01', to: '2026-10-05' },
      { from: '2026-11-23', to: null, keep: ['read'] },
    ]);
  });
});

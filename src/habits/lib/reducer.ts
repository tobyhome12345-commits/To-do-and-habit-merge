import { addDays, todayKey } from '../../core/dates';
import { uid } from '../../core/ids';
import { ruleOn, sameSchedule } from './schedule';
import type { HabitState, DateKey, DateRange, Habit, Schedule, Settings, TimeOfDay, Vacation } from './types';

/** Everything the add/edit sheet can set. */
export interface HabitInput {
  name: string;
  emoji: string;
  color: string;
  unit: string;
  timeOfDay: TimeOfDay;
  target: number;
  schedule: Schedule;
  /** Daily reminder time 'HH:mm', or null. */
  reminder?: string | null;
}

export type Action =
  | { type: 'load'; state: HabitState }
  | { type: 'addHabit'; habit: HabitInput; today?: DateKey; id?: string }
  | { type: 'updateHabit'; id: string; patch: Partial<HabitInput>; today?: DateKey }
  | { type: 'deleteHabit'; id: string }
  /** +1 / −1 tap on a day (counted habits), never below 0. */
  | { type: 'tap'; id: string; date: DateKey; delta: 1 | -1 }
  | { type: 'setCount'; id: string; date: DateKey; count: number }
  | { type: 'setNote'; id: string; date: DateKey; text: string }
  | { type: 'archive'; id: string; today?: DateKey }
  | { type: 'restore'; id: string; today?: DateKey }
  /** Pause one habit, or every habit ('all' = vacation mode, except the habits in `keep`). */
  | { type: 'pause'; id: string | 'all'; from: DateKey; to: DateKey | null; keep?: string[] }
  /** Change which habits keep going during the current (or next) vacation. */
  | { type: 'vacationKeep'; keep: string[]; today?: DateKey }
  | { type: 'resume'; id: string | 'all'; today?: DateKey }
  /** Move a habit to where `overId` is (drag to reorder). */
  | { type: 'reorder'; id: string; overId: string }
  | { type: 'settings'; patch: Partial<Settings> };

export const newId = uid;

const MAX_COUNT = 999;

function setDay(state: HabitState, id: string, date: DateKey, count: number): HabitState {
  const days = { ...(state.completions[id] ?? {}) };
  const n = Math.max(0, Math.min(MAX_COUNT, Math.round(count)));
  if (n > 0) days[date] = n;
  else delete days[date];
  return { ...state, completions: { ...state.completions, [id]: days } };
}

/** New goal/schedule from today on; old days keep the rule they had. */
function withRule(h: Habit, target: number, schedule: Schedule, today: DateKey): Habit {
  const cur = ruleOn(h, today);
  if (cur.target === target && sameSchedule(cur.schedule, schedule)) return h;
  const last = h.rules[h.rules.length - 1];
  const rule = { since: today, target, schedule };
  // Same-day edits (or a habit made today) just replace the rule.
  const rules = last.since >= today ? [...h.rules.slice(0, -1), rule] : [...h.rules, rule];
  return { ...h, rules };
}

/** End ranges that are active today (from today on), drop ones that haven't started. */
function endRanges<T extends DateRange>(ranges: T[], today: DateKey): T[] {
  const yesterday = addDays(today, -1);
  return ranges
    .filter((r) => r.from < today || (r.to !== null && r.to < today))
    .map((r) => (r.to === null || r.to >= today ? { ...r, to: yesterday } : r));
}

/** A vacation range with its kept habits (no repeats; left out when there are none). */
function withKeep(r: DateRange, keep: string[] | undefined): Vacation {
  const ids = [...new Set(keep ?? [])];
  return ids.length ? { from: r.from, to: r.to, keep: ids } : { from: r.from, to: r.to };
}

/**
 * New kept habits for the vacation that's on now (or coming up). Earlier days of a vacation that's
 * already running keep their old choice (the range is split at today), so history never changes:
 * a habit you add today can't "miss" the days before it was added.
 */
function setVacationKeep(vacations: Vacation[], keep: string[], today: DateKey): Vacation[] {
  const i = vacations.findIndex((r) => r.to === null || r.to >= today);
  if (i < 0) return vacations;
  const v = vacations[i];
  if (v.from >= today) return vacations.map((r, j) => (j === i ? withKeep(v, keep) : r));
  const before = { ...v, to: addDays(today, -1) };
  const after = withKeep({ from: today, to: v.to }, keep);
  return [...vacations.slice(0, i), before, after, ...vacations.slice(i + 1)];
}

export function reducer(state: HabitState, action: Action): HabitState {
  switch (action.type) {
    case 'load':
      return action.state;
    case 'addHabit': {
      const today = action.today ?? todayKey();
      const { target, schedule, reminder, ...rest } = action.habit;
      const habit: Habit = {
        ...rest,
        id: action.id ?? newId(),
        createdAt: today,
        rules: [{ since: today, target, schedule }],
        pauses: [],
        archivedAt: null,
        reminder: reminder ?? null,
        notifId: 0, // the store hands out a unique one (data/notifIds.ts)
        snoozedUntil: null,
      };
      return { ...state, habits: [...state.habits, habit] };
    }
    case 'updateHabit': {
      const today = action.today ?? todayKey();
      const { target, schedule, ...rest } = action.patch;
      return {
        ...state,
        habits: state.habits.map((h) => {
          if (h.id !== action.id) return h;
          const next = { ...h, ...rest };
          if ('reminder' in rest && rest.reminder !== h.reminder) next.snoozedUntil = null;
          const cur = ruleOn(h, today);
          return withRule(next, target ?? cur.target, schedule ?? cur.schedule, today);
        }),
      };
    }
    case 'deleteHabit': {
      const completions = { ...state.completions };
      const notes = { ...state.notes };
      delete completions[action.id];
      delete notes[action.id];
      // A deleted habit can't keep going on vacation any more.
      const vacations = state.settings.vacations.map((v) => (v.keep?.includes(action.id) ? withKeep(v, v.keep.filter((id) => id !== action.id)) : v));
      return { ...state, habits: state.habits.filter((h) => h.id !== action.id), completions, notes, settings: { ...state.settings, vacations } };
    }
    case 'tap':
      return setDay(state, action.id, action.date, (state.completions[action.id]?.[action.date] ?? 0) + action.delta);
    case 'setCount':
      return setDay(state, action.id, action.date, action.count);
    case 'setNote': {
      const days = { ...(state.notes[action.id] ?? {}) };
      const text = action.text.trim().slice(0, 280);
      if (text) days[action.date] = text;
      else delete days[action.date];
      return { ...state, notes: { ...state.notes, [action.id]: days } };
    }
    case 'archive': {
      const today = action.today ?? todayKey();
      return { ...state, habits: state.habits.map((h) => (h.id === action.id ? { ...h, archivedAt: today } : h)) };
    }
    case 'restore': {
      const today = action.today ?? todayKey();
      return {
        ...state,
        habits: state.habits.map((h) => {
          if (h.id !== action.id || !h.archivedAt) return h;
          // The archived days become a pause, so restoring never breaks the streak.
          const pauses = h.archivedAt < today ? [...h.pauses, { from: h.archivedAt, to: addDays(today, -1) }] : h.pauses;
          return { ...h, archivedAt: null, pauses };
        }),
      };
    }
    case 'pause': {
      const range = { from: action.from, to: action.to !== null && action.to < action.from ? action.from : action.to };
      if (action.id === 'all') return { ...state, settings: { ...state.settings, vacations: [...state.settings.vacations, withKeep(range, action.keep)] } };
      return { ...state, habits: state.habits.map((h) => (h.id === action.id ? { ...h, pauses: [...h.pauses, range] } : h)) };
    }
    case 'resume': {
      const today = action.today ?? todayKey();
      if (action.id === 'all') return { ...state, settings: { ...state.settings, vacations: endRanges(state.settings.vacations, today) } };
      return { ...state, habits: state.habits.map((h) => (h.id === action.id ? { ...h, pauses: endRanges(h.pauses, today) } : h)) };
    }
    case 'vacationKeep':
      return { ...state, settings: { ...state.settings, vacations: setVacationKeep(state.settings.vacations, action.keep, action.today ?? todayKey()) } };
    case 'reorder': {
      const from = state.habits.findIndex((h) => h.id === action.id);
      const to = state.habits.findIndex((h) => h.id === action.overId);
      if (from < 0 || to < 0 || from === to) return state;
      const habits = [...state.habits];
      const [moved] = habits.splice(from, 1);
      habits.splice(to, 0, moved);
      return { ...state, habits };
    }
    case 'settings':
      return { ...state, settings: { ...state.settings, ...action.patch } };
  }
}

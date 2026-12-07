import { useState } from 'react';
import { ArchiveRestore, Check, Palmtree, Play, Trash2 } from 'lucide-react';
import { alpha } from '../core/colors';
import { formatDate, todayKey } from '../core/dates';
import { useHabits } from '../data/store';
import { keepsGoing, liveHabits } from '../habits/lib/schedule';
import type { Habit } from '../habits/lib/types';

const toggleId = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** "Keep going on vacation": tap the habits that carry on as normal while everything else is paused. */
function KeepPicker({ habits, keep, onToggle }: { habits: Habit[]; keep: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="keep-picker">
      <p className="keep-picker__title">Keep going on vacation</p>
      <div className="chips wrap">
        {habits.map((h) => {
          const on = keep.includes(h.id);
          return (
            <button key={h.id} type="button" className={`chip small${on ? ' selected' : ''}`} aria-pressed={on} onClick={() => onToggle(h.id)}>
              {on && <Check size={14} strokeWidth={3} />} {h.emoji} {h.name}
            </button>
          );
        })}
      </div>
      <small className="keep-picker__hint">
        {keep.length
          ? 'These stay on as normal: they’re due, keep their streaks and still remind you. The rest are paused.'
          : 'Tap any habits that should keep going. Everything else is paused.'}
      </small>
    </div>
  );
}

/** Settings › Habits: vacation mode (pause everything, except habits you keep going) and archived habits. */
export function HabitSettings() {
  const { state, dispatch } = useHabits();
  const today = todayKey();
  const vacation = state.settings.vacations.find((r) => r.to === null || r.to >= today);
  const archived = state.habits.filter((h) => h.archivedAt);
  const live = liveHabits(state, today);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  // The next vacation starts with the habits you kept going last time.
  const [keep, setKeep] = useState<string[]>(() => {
    const last = [...state.settings.vacations].reverse().find((v) => v.keep?.length)?.keep ?? [];
    return last.filter((id) => live.some((h) => h.id === id));
  });
  const [confirm, setConfirm] = useState<string | null>(null);
  const short = (d: string) => formatDate(d, { month: 'short', day: 'numeric' });
  const kept = vacation ? live.filter((h) => keepsGoing(vacation, h.id)) : [];
  const keptLabel = kept.length ? ` · ${kept.length} still going` : '';

  return (
    <>
      <div className="opt-group">
        {vacation ? (
          <div className="opt open">
            <div className="opt-row static">
              <span className="opt-icon vacation">🏖️</span>
              <span className="opt-title">
                Vacation mode is on
                <small>
                  {vacation.from > today ? `Starts ${short(vacation.from)}` : kept.length ? 'Other streaks are frozen' : 'All streaks are frozen'}
                  {vacation.to ? ` · until ${short(vacation.to)}` : ''}
                  {keptLabel}
                </small>
              </span>
              <button className="btn btn-soft small" onClick={() => dispatch({ type: 'resume', id: 'all' })}>
                <Play size={16} /> Resume
              </button>
            </div>
            {live.length > 0 && (
              <div className="opt-editor">
                <KeepPicker
                  habits={live}
                  keep={vacation.keep ?? []}
                  onToggle={(id) => dispatch({ type: 'vacationKeep', keep: toggleId(vacation.keep ?? [], id) })}
                />
              </div>
            )}
          </div>
        ) : (
          <div className={`opt${open ? ' open' : ''}`}>
            <button className="opt-row" onClick={() => setOpen(!open)} aria-expanded={open}>
              <span className="opt-icon vacation">
                <Palmtree size={19} />
              </span>
              <span className="opt-title">
                Vacation mode
                <small>Pause your habits without breaking streaks. Pick any that keep going</small>
              </span>
            </button>
            {open && (
              <div className="opt-editor">
                <div className="date-row">
                  <label>
                    From
                    <input type="date" className="text-input small" value={from} onChange={(e) => setFrom(e.target.value || today)} />
                  </label>
                  <label>
                    Until
                    <input type="date" className="text-input small" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                  </label>
                </div>
                {live.length > 0 && <KeepPicker habits={live} keep={keep} onToggle={(id) => setKeep((k) => toggleId(k, id))} />}
                <button
                  className="btn btn-primary btn-block"
                  onClick={() => {
                    dispatch({ type: 'pause', id: 'all', from, to: to || null, keep: keep.filter((id) => live.some((h) => h.id === id)) });
                    setOpen(false);
                  }}
                >
                  🏖️ Start vacation mode
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <p className="field-label">Archived habits {archived.length > 0 && `(${archived.length})`}</p>
      {archived.length === 0 ? (
        <p className="settings-note top">Nothing archived. Archive a habit from its edit sheet to hide it without losing its history.</p>
      ) : (
        <div className="opt-group">
          {archived.map((h) => (
            <div key={h.id} className="opt-row static">
              <span className="opt-icon" style={{ background: alpha(h.color, 0.18) }}>
                {h.emoji}
              </span>
              <span className="opt-title">
                {h.name}
                <small>Archived {short(h.archivedAt!)}</small>
              </span>
              {confirm === h.id ? (
                <button
                  className="btn btn-danger small"
                  onClick={() => {
                    dispatch({ type: 'deleteHabit', id: h.id });
                    setConfirm(null);
                  }}
                >
                  Delete forever
                </button>
              ) : (
                <>
                  <button className="icon-btn plain" aria-label={`Delete ${h.name}`} onClick={() => setConfirm(h.id)}>
                    <Trash2 size={18} />
                  </button>
                  <button className="btn btn-soft small" onClick={() => dispatch({ type: 'restore', id: h.id })}>
                    <ArchiveRestore size={16} /> Restore
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

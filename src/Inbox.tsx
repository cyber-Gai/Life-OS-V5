import { useState, useRef, useEffect } from 'react';
import {
  split,
  types,
  proposal,
  moneyDraft,
  type Item,
  type Kind,
  type Batch,
  type MoneyDraft,
} from './lib/inbox';
import type { Data, Workspace, Entity } from './lib/types';
import type { KV } from './lib/kv';
import { localDay } from './lib/planner';
import { dayInZone } from './lib/dates';

type Props = {
  ws: string;
  owned: Workspace[];
  batch: Batch;
  change: (b: Batch) => void;
  move: (ws: string) => void;
  data: Data;
  submit: (ws: string, id: string, entity: Entity, payload: Record<string, unknown>) => Promise<unknown>;
  handoff: (draft: MoneyDraft) => void;
  kv: KV;
};

export function Inbox({ ws, owned, batch, change, move, data, submit, handoff, kv }: Props) {
  const { text, items } = batch;
  const [notice, say] = useState('');
  const [busy, setBusy] = useState(false);
  const [destination, choose] = useState('');
  const lock = useRef(false);
  const owner = owned.find((w) => w.id === ws);
  const update = (id: string, edit: Partial<Item>) =>
    change({ ...batch, items: items.map((i) => (i.id === id ? { ...i, ...edit } : i)) });
  const selected = items.filter((i) => i.chosen);
  async function approve() {
    if (!owner || destination !== ws || lock.current || !selected.length) return;
    const actions = selected.map((i) => proposal(i, data, ws));
    if (actions.some((a) => !a)) {
      say('Review the missing fields first.');
      return;
    }
    if (
      !confirm(
        'Queue these entries in ' +
          owner.name +
          '?\n' +
          selected.map((i) => i.kind + ' · ' + i.title).join('\n'),
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    const complete = new Set<string>();
    try {
      for (const [index, item] of selected.entries()) {
        const action = actions[index]!;
        await submit(ws, item.id, action.entity, action.payload);
        complete.add(item.id);
      }
      say(complete.size + ' queued in ' + owner.name + '. Check sync above.');
    } catch {
      say(complete.size + ' queued. Check sync before retrying the rest.');
    } finally {
      change({ ...batch, items: items.filter((i) => !complete.has(i.id)) });
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <section className="captureBox">
      <h2>Brain dump</h2>
      <p>What’s on your mind? Type or dictate with your keyboard, one item per line.</p>
      <textarea
        rows={3}
        maxLength={5000}
        aria-label="Brain dump"
        disabled={busy}
        value={text}
        placeholder={'Task: Map the route tomorrow\nIdea: A walking club'}
        onChange={(e) => change({ ...batch, text: e.target.value })}
      />
      <div className="inboxActions">
        <button
          className="primary"
          disabled={busy || !text.trim()}
          onClick={() => {
            const next = split(text);
            if (items.length + next.length > 20) {
              say('Keep up to 20 items here. Review or remove some first.');
              return;
            }
            change({ text: '', items: [...items, ...next] });
            say('Nothing saved yet. Select only what you want to queue.');
          }}
        >
          Review lines
        </button>
        <small>Local only · clears on reload</small>
      </div>
      <details className="guide">
        <summary>What can I capture?</summary>
        <p>
          Start with Task, Goal, Project, Milestone, Event, Habit, Thought, Idea, Income or Expense, then a
          colon. Try “Event: Run tomorrow 08:00”, “Habit: Stretch” or “Expense: GHS 12 Bus today”. Use today,
          tomorrow or YYYY-MM-DD. Unclear lines, thoughts and ideas stay here for review.
        </p>
      </details>
      <div aria-live="polite">{notice}</div>
      {!!items.length && (
        <fieldset disabled={busy} className="inbox">
          <legend>Review inbox · {items.length}</legend>
          <small>Changing workspace moves all review items. Select a destination again to confirm.</small>
          <label>
            Destination workspace
            <select
              aria-label="Destination workspace"
              value={destination}
              onChange={(e) => {
                const next = e.target.value;
                if (!next || next === ws) {
                  choose(next);
                  return;
                }
                if (
                  confirm(
                    'Move all review items to ' +
                      owned.find((w) => w.id === next)?.name +
                      '? Links and selections will reset.',
                  )
                )
                  move(next);
              }}
            >
              <option value="">Choose workspace</option>
              {owned.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          {items.map((i, index) => {
            const patch = (edit: Partial<Item>) => update(i.id, { chosen: false, ...edit });
            const supported = proposal(i, data, ws);
            const money = i.kind === 'Expense' || i.kind === 'Income';
            const draft = moneyDraft(i);
            const links = i.kind === 'Project' ? data.goals : data.projects;
            return (
              <section className="proposal" key={i.id} aria-label={'Item ' + (index + 1)}>
                <div className="inboxActions">
                  <select
                    aria-label="Type"
                    value={i.kind}
                    onChange={(e) =>
                      patch({
                        kind: e.target.value as Kind,
                        link: '',
                        amount: '',
                        time: '',
                        day: '',
                        minutes: '',
                        days: '',
                      })
                    }
                  >
                    {types.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                  <button
                    className="link"
                    onClick={() => change({ ...batch, items: items.filter((x) => x.id !== i.id) })}
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  rows={1}
                  aria-label="Title"
                  value={i.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
                <div className="fields">
                  {(['Task', 'Goal', 'Event'].includes(i.kind) || money) && (
                    <label>
                      {i.kind === 'Task' ? 'Due' : i.kind === 'Goal' ? 'Target' : 'Date'}
                      <input type="date" value={i.day} onChange={(e) => patch({ day: e.target.value })} />
                    </label>
                  )}
                  {['Task', 'Milestone', 'Project'].includes(i.kind) && (
                    <label>
                      {i.kind === 'Project' ? 'Goal' : 'Project'}
                      <select value={i.link} onChange={(e) => patch({ link: e.target.value })}>
                        <option value="">{i.kind === 'Milestone' ? 'Choose project' : 'Unlinked'}</option>
                        {links
                          .filter((l) => l.workspace_id === ws && l.status === 'active')
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {i.kind === 'Event' && (
                    <>
                      <label>
                        Start
                        <input type="time" value={i.time} onChange={(e) => patch({ time: e.target.value })} />
                      </label>
                      <label>
                        Minutes
                        <input
                          type="number"
                          min="1"
                          max="1440"
                          value={i.minutes}
                          onChange={(e) => patch({ minutes: e.target.value })}
                        />
                      </label>
                      <small>{Intl.DateTimeFormat().resolvedOptions().timeZone} · Once</small>
                    </>
                  )}
                  {i.kind === 'Habit' && (
                    <label>
                      Repeat
                      <select value={i.days} onChange={(e) => patch({ days: e.target.value })}>
                        <option value="">Choose days</option>
                        <option value="0123456">Daily</option>
                        <option value="12345">Weekdays</option>
                        <option value="06">Weekends</option>
                      </select>
                    </label>
                  )}
                  {money && (
                    <label>
                      GHS
                      <input
                        inputMode="decimal"
                        value={i.amount}
                        onChange={(e) => patch({ amount: e.target.value })}
                      />
                    </label>
                  )}
                </div>
                {money ? (
                  owner?.kind === 'personal' && import.meta.env.VITE_FINANCE === 'true' ? (
                    <button
                      disabled={destination !== ws || !draft || i.day > dayInZone(Date.now(), 'Africa/Accra')}
                      onClick={() => draft && handoff(draft)}
                    >
                      Review in Money
                    </button>
                  ) : (
                    <small>Draft only. Money requires your personal workspace.</small>
                  )
                ) : supported ? (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={i.chosen}
                      onChange={(e) => update(i.id, { chosen: e.target.checked })}
                    />
                    Include in batch
                  </label>
                ) : (
                  <small>
                    {['Review', 'Thought', 'Idea'].includes(i.kind)
                      ? 'Session only. Choose a supported type to save.'
                      : 'Check title, date and required fields.'}
                  </small>
                )}
              </section>
            );
          })}
          <div className="inboxActions">
            <button
              className="primary"
              disabled={destination !== ws || !selected.length || !owner}
              onClick={approve}
            >
              Confirm {selected.length} selected
            </button>
            <button
              className="link"
              onClick={() => {
                if (confirm('Discard every item in this inbox?')) {
                  change({ ...batch, items: [] });
                  say('Inbox cleared.');
                }
              }}
            >
              Discard all
            </button>
          </div>
        </fieldset>
      )}
      {owner ? (
        <Context {...{ owned, ws, kv, data }} />
      ) : (
        <p>Review only here. Reconnect or switch to your own workspace to queue items.</p>
      )}
    </section>
  );
}

function Context({ owned, ws, kv, data }: Pick<Props, 'owned' | 'ws' | 'kv' | 'data'>) {
  const [excluded, set] = useState<string[]>();
  const [counts, show] = useState<Record<string, number>>({});
  const [error, warn] = useState(false);
  const key = 'gai:context:excluded';
  useEffect(() => {
    let live = true;
    kv.get<string[]>(key)
      .then((v) => {
        if (live) set(v ?? []);
      })
      .catch(() => warn(true));
    return () => {
      live = false;
    };
  }, [kv]);
  useEffect(() => {
    let live = true;
    if (excluded)
      void Promise.all(
        owned
          .filter((w) => !excluded.includes(w.id))
          .map(async (w) => {
            const tasks = w.id === ws ? data.tasks : await kv.get<Data['tasks']>('data:' + w.id + ':tasks');
            return [
              w.id,
              tasks?.filter((t) => t.workspace_id === w.id && !t.done && t.due && t.due <= localDay()).length,
            ];
          }),
      )
        .then((values) => {
          if (live) show(Object.fromEntries(values));
        })
        .catch(() => warn(true));
    return () => {
      live = false;
    };
  }, [excluded, data, ws, kv, owned]);
  const [saving, pending] = useState(false);
  const attention = owned.filter((w) => w.id !== ws && !excluded?.includes(w.id) && counts[w.id] > 0);
  return (
    <>
      {!!attention.length && (
        <p className="nudge">
          Also due in your saved snapshots ·{' '}
          {attention.map((w) => w.name + ' (' + counts[w.id] + ')').join(', ')}
        </p>
      )}
      <details className="guide">
        <summary>Workspace context</summary>
        <p>
          Local counts of due and overdue tasks from your latest device snapshots. Uncheck to forget a summary
          on this device. Your current plan stays separate. No notes or money included.
        </p>
        {error && <p role="alert">Settings unavailable. Reopen Gai to check.</p>}
        {excluded &&
          owned.map((w) => (
            <label className="check" key={w.id}>
              <input
                type="checkbox"
                disabled={saving}
                checked={!excluded.includes(w.id)}
                onChange={async (e) => {
                  const next = e.target.checked ? excluded.filter((id) => id !== w.id) : [...excluded, w.id];
                  show({});
                  set(next);
                  pending(true);
                  try {
                    await kv.set(key, next);
                    warn(false);
                  } catch {
                    warn(true);
                  } finally {
                    pending(false);
                  }
                }}
              />
              {w.name} ·{' '}
              {excluded.includes(w.id)
                ? 'Excluded'
                : counts[w.id] === undefined
                  ? 'No snapshot'
                  : counts[w.id] + ' due'}
            </label>
          ))}
      </details>
    </>
  );
}

import {clauses,isMixed,mixedPlan} from './lib/mixed';
import {saveThought} from './Thoughts';
import {Organize} from './Organize';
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
import { dayInZone, planningZone } from './lib/dates';

type Props = {
  uid:string;
  ws: string;
  owned: Workspace[];
  batch: Batch;
  change: (b: Batch) => void;
  move: (ws: string, id: string) => void;
  data: Data;
  submit: (ws: string, id: string, entity: Entity, payload: Record<string, unknown>) => Promise<unknown>;
  handoff: (draft: MoneyDraft) => void;
  kv: KV;
};

export function Inbox({ uid,ws, owned, batch, change, move, data, submit, handoff, kv }: Props) {
  const { text, items } = batch;
  const [notice, say] = useState('');
  const busy = batch.busy ?? false;
  const personal = owned.find((w) => w.kind === 'personal');
  const destination =
    owned.find((w) => w.id === batch.defaultId)?.id ?? (owned.some((w) => w.id === ws) ? ws : '');
  const route = (i: Item) => (i.kind === 'Expense' || i.kind === 'Income' ? personal?.id : i.destination);
  const lock = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const owner = owned.find((w) => w.id === ws);
  const update = (id: string, edit: Partial<Item>) =>
    change({ ...batch, items: items.map((i) => (i.id === id ? { ...i, ...edit } : i)) });
  const selectedFor = (id: string) => items.filter((i) => i.chosen && route(i) === id);
  async function save(item:Item,target:Workspace){
    if(!owner||busy||lock.current||!owned.some(w=>w.id===target.id)||!item.title.trim())return;
    if(!navigator.onLine){say('Reconnect before saving. This draft is temporary.');return}
    if(!confirm('Save this private '+item.kind.toLowerCase()+' in '+target.name+' across devices?'))return;
    lock.current=true;
    change({...batch,busy:true});
    let ok=false;
    try{ok=await saveThought(item,uid,target.id)}catch{ /* Keep the original draft. */ }
    const message=ok?'Saved in '+target.name+' · Life → Thoughts & Ideas.':'Save unconfirmed. Check Life in '+target.name+' before retrying. Draft kept for this session.';
    change({...batch,busy:false,items:ok?items.filter(i=>i.id!==item.id):items,results:[message,...batch.results??[]]});
    lock.current=false;
    requestAnimationFrame(()=>resultsRef.current?.scrollIntoView({block:'center'}));
  }
  async function approve(target: Workspace) {
    const selected = selectedFor(target.id);
    if (!owner || !owned.some((w) => w.id === target.id) || busy || lock.current || !selected.length) return;
    const actions = selected.map((i) => proposal(i, data, target.id));
    if (actions.some((a) => !a)) {
      say('Review missing fields first.');
      return;
    }
    if (
      !confirm(
        'Queue in ' + target.name + ' only?\n' + selected.map((i) => i.kind + ' · ' + i.title).join('\n'),
      )
    )
      return;
    lock.current = true;
    change({ ...batch, busy: true });
    const complete = new Set<string>();
    const results = [...(batch.results ?? [])];
    for (const [index, item] of selected.entries()) {
      const action = actions[index]!;
      try {
        await submit(target.id, item.id, action.entity, action.payload);
        complete.add(item.id);
      } catch {
        results.push(target.name + ' · ' + item.title + ' — queue unconfirmed. Check sync before retrying.');
        for (const rest of selected.slice(index + 1))
          results.push(target.name + ' · ' + rest.title + ' — skipped');
        break;
      }
      results.push(target.name + ' · ' + item.title + ' — queued');
    }
    change({
      ...batch,
      busy: false,
      results,
      items: items
        .filter((i) => !complete.has(i.id))
        .map((i) => (route(i) === target.id ? { ...i, chosen: false } : i)),
    });
    say(
      complete.size +
        ' of ' +
        selected.length +
        ' queued in ' +
        target.name +
        '. Check sync in that workspace.',
    );
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({block:"center"}));
    lock.current = false;
  }
  return (
    <section className="captureBox">
      <h2>Brain dump</h2>
      <p>Type or dictate with your keyboard. Use one item per line for local review.</p>
      {owner && owned.length > 1 && (
        <label>
          Default for new lines
          <select
            aria-label="Default for new lines"
            disabled={busy}
            value={destination}
            onChange={(e) => change({ ...batch, defaultId: e.target.value })}
          >
            {owned.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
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
            change({ ...batch, text: '', items: [...items, ...next.map((i) => ({ ...i, destination }))] });
            say('Nothing saved yet. Select only what you want to queue.');
          }}
        >
          Review lines
        </button>
        {owner&&isMixed(text)&&!/(?:^|\n)\s*(?:task|goal|project|milestone|event|habit|thought|idea|income|expense):/i.test(text)&&
          <button disabled={busy} onClick={()=>{
            // No snapshots or private context used. Suggest only unique owned destinations.
            const plan=mixedPlan(clauses(text),localDay(),owned);
            if(!plan.items.length){say(plan.text);return}
            if(items.length+plan.items.length>20){say('Split the plan into smaller groups. Actions holds 20 items.');return}
            change({...batch,text:'',items:[...items,...plan.items]});
            say(plan.text+' Check each suggested workspace before selecting.');
          }}>Review as a plan</button>}
        <small>Local only · clears on reload</small>
      </div>
      {import.meta.env.VITE_GAI_ENABLED==='true'&&owner&&!busy&&<Organize uid={uid} ws={ws} text={text} space={20-items.length} accept={suggestions=>{
        change({...batch,text:'',items:[...items,...suggestions.map(i=>({...i,destination:'',suggested:true}))]});
        say('AI suggestions only. Check each phrase and choose its workspace. Nothing queued.');
      }}/>}
      <details className="guide">
        <summary>What can I capture?</summary>
        <p>
          Start with Task, Goal, Project, Milestone, Event, Habit, Thought, Idea, Income or Expense, then a
          colon. Try “Event: Run tomorrow 08:00”, “Habit: Stretch” or “Expense: GHS 12 Bus today”. Use today,
          tomorrow or YYYY-MM-DD. Save each thought or idea separately. Unconfirmed drafts disappear on reload.
        </p>
      </details>
      <div aria-live="polite">{notice}</div>
      {!!batch.results?.length && (
        <div ref={resultsRef} role="status">
          {batch.results.map((line, n) => (
            <p key={n}>{line}</p>
          ))}
          <button disabled={busy} className="link" onClick={() => change({ ...batch, results: [] })}>
            Clear results
          </button>
        </div>
      )}
      {!!items.length && (
        <fieldset disabled={busy} className="inbox">
          <legend>Review inbox · {items.length}</legend>
          <small>Confirm each workspace separately. Money stays in Personal.</small>
          {items.map((i, index) => {
            const patch = (edit: Partial<Item>) => update(i.id, { chosen: false, ...edit });
            const target = owned.find((w) => w.id === route(i));
            const supported = owner && target && proposal(i, data, target.id);
            const money = i.kind === 'Expense' || i.kind === 'Income';
            const draft = moneyDraft(i);
            const links = i.kind === 'Project' ? data.goals : data.projects;
            return (
              <section className="proposal" key={i.id} aria-label={'Item ' + (index + 1)}>
                {i.weeklyIdea?<small>Suggested · Choose dates or habit days. Availability unchecked.</small>:i.fromTalk&&<small>Draft · Check the wording, date and workspace before selecting.</small>}
                {i.sourceText&&<details><summary>Original wording</summary><p>{i.sourceText}</p></details>}
                {i.suggested&&<small>AI suggestion · Check before saving</small>}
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
                <label>
                  Workspace
                  <select
                    aria-label="Item workspace"
                    disabled={money || !owner}
                    value={target?.id ?? ''}
                    onChange={(e) => {
                      const next = owned.find((w) => w.id === e.target.value);
                      if (
                        next &&
                        confirm(
                          'Route “' +
                            i.title +
                            '” to ' +
                            next.name +
                            '? This clears its links and selection.',
                        )
                      )
                        patch({ destination: next.id, link: '' });
                    }}
                  >
                    {!target && <option value="">Choose workspace</option>}
                    {owned
                      .filter((w) => !money || w.id === personal?.id)
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                  </select>
                </label>
                {target &&
                  owner &&
                  target.id !== ws &&
                  (money || ['Task', 'Project', 'Milestone'].includes(i.kind)) && (
                    <button
                      className="link"
                      onClick={() => {
                        if (
                          confirm(
                            'Move only “' + i.title + '” into the ' + target.name + ' inbox for review?',
                          )
                        )
                          move(target.id, i.id);
                      }}
                    >
                      {money ? 'Review draft in ' : 'Edit links in '}
                      {target.name}
                    </button>
                  )}
                {!['Review', 'Idea', 'Thought'].includes(i.kind) && (
                  <details key={i.kind} open={i.fromTalk || i.suggested || money || i.kind === 'Milestone'}>
                    <summary>Edit details</summary>
                    <div className="fields">
                      {(['Task', 'Goal', 'Event'].includes(i.kind) || money) && (
                        <label>
                          {i.kind === 'Task' ? 'Due' : i.kind === 'Goal' ? 'Target' : 'Date'}
                          <input type="date" value={i.day} onChange={(e) => patch({ day: e.target.value })} />
                        </label>
                      )}
                      {target?.id === ws && ['Task', 'Milestone', 'Project'].includes(i.kind) && (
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
                            <input
                              type="time"
                              value={i.time}
                              onChange={(e) => patch({ time: e.target.value })}
                            />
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
                          <small>{planningZone} · Once</small>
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
                  </details>
                )}
                {i.kind==='Thought'||i.kind==='Idea'?<>
                  <small>Session only until saved. Find saved entries in Life → Thoughts &amp; Ideas.</small>
                  {target&&owner?<button disabled={busy||!i.title.trim()||i.title.length>5000}
                    onClick={()=>save(i,target)}>Save {i.kind.toLowerCase()} in {target.name}</button>:<small>Choose an owned workspace to save.</small>}
                </>:money ? (
                  target?.id === ws &&
                  owner?.kind === 'personal' &&
                  import.meta.env.VITE_FINANCE === 'true' ? (
                    <button
                      disabled={!draft || i.day > dayInZone(Date.now(), 'Africa/Accra')}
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
                    {i.kind==='Review'
                      ? 'Session only. Choose a type before saving.'
                      : !target?'Choose a workspace to continue.':'Check title, date and required fields.'}
                  </small>
                )}
              </section>
            );
          })}
          <div className="inboxActions">
            {owned.map(
              (w) =>
                selectedFor(w.id).length > 0 && (
                  <button key={w.id} className="primary" disabled={!owner} onClick={() => approve(w)}>
                    Confirm {w.name} · {selectedFor(w.id).length}
                  </button>
                ),
            )}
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
          Today and Talk read priorities, habits and local schedules from selected owned spaces while online. Other spaces’ summaries stay in memory. Uncheck to exclude a space
          on this device. The counts below use device snapshots. No notes or money included.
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
                    window.dispatchEvent(new Event("gai-spaces"));
                    warn(false);
                  } catch {
                    set(excluded);warn(true);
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

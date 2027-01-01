import { Icon } from './marks';
import { useState } from 'react';
import { daysUntil, goalStats, health, milestoneStats, projectStats, type Health } from './lib/progress';
import type { Data, Entity, Goal, Milestone, Project, Status, Task } from './lib/types';

export type Actions = {
  create: (e: Entity, payload: Record<string, unknown>) => Promise<unknown>;
  update: (
    e: Entity,
    row: { id: string; version: number },
    payload: Record<string, unknown>,
  ) => Promise<unknown>;
  remove: (e: Entity, row: { id: string; version: number }) => Promise<unknown>;
};
import { localDay as today } from './lib/planner';

const healthText: Record<Health, string> = {
  'on-track': 'On track',
  'at-risk': 'At risk',
  behind: 'Behind',
  complete: 'Complete',
  paused: 'Paused',
  'no-deadline': 'No deadline',
};

function AddRow({
  label,
  placeholder,
  onAdd,
  children,
  reset,
}: {
  label?: string;
  placeholder: string;
  onAdd: (title: string) => unknown;
  children?: React.ReactNode;
  reset?: () => void;
}) {
  const [open, setOpen] = useState(!label);
  const [value, setValue] = useState('');
  function close() {
    setValue('');
    reset?.();
    if (label) setOpen(false);
  }
  if (!open)
    return (
      <button className={label === 'New goal' ? 'primary' : 'link'} onClick={() => setOpen(true)}>
        <Icon name="plus" />
        {label}
      </button>
    );
  return (
    <form
      className="add"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) {
          onAdd(value.trim());
          close();
        }
      }}
    >
      <input
        autoFocus={!!label}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      {children}
      <button className="primary" disabled={!value.trim()}>
        Add
      </button>
      {label && (
        <button type="button" onClick={close}>
          Cancel
        </button>
      )}
    </form>
  );
}

function Options({
  row,
  entity,
  act,
}: {
  row: Goal | Project | Task | Milestone;
  entity: 'goals' | 'projects' | 'tasks' | 'milestones';
  act: Actions;
}) {
  const kind = entity.slice(0, -1);
  return (
    <details className="menu">
      <summary aria-label={'Options for ' + row.title}>
        <Icon name="dots" />
      </summary>
      <div className="pop">
        {'status' in row && (
          <label>
            Status{' '}
            <select
              value={row.status}
              onChange={(e) => {
                e.currentTarget.closest('details')!.open = false;
                void act.update(entity, row, { status: e.target.value as Status });
              }}
            >
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
            </select>
          </label>
        )}
        <button
          className="danger"
          onClick={(e) => {
            e.currentTarget.closest('details')!.open = false;
            if (confirm('Delete ' + kind + ' “' + row.title + '”?')) void act.remove(entity, row);
          }}
        >
          Delete {kind}
        </button>
      </div>
    </details>
  );
}

export function Check({
  row,
  entity,
  act,
}: {
  row: Task | Milestone;
  entity: 'tasks' | 'milestones';
  act: Actions;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={row.done}
        onChange={() => act.update(entity, row, { done: !row.done })}
      />
      <span>{row.title}</span>
    </label>
  );
}

export function TasksView({ data, act }: { data: Data; act: Actions }) {
  const [project, setProject] = useState('');
  const options = (
    <>
      <option value="">No project</option>
      {data.projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.title}
        </option>
      ))}
    </>
  );
  const live = new Set(data.projects.map((p) => p.id));
  return (
    <section>
      <h1>Tasks</h1>
      <AddRow
        placeholder="Add a task"
        onAdd={(title) =>
          act.create('tasks', { title, ...(live.has(project) ? { project_id: project } : {}) })
        }
      >
        <select
          aria-label="New task project"
          value={live.has(project) ? project : ''}
          onChange={(e) => setProject(e.target.value)}
        >
          {options}
        </select>
      </AddRow>
      <div className="panel list">
        {data.tasks.map((t) => (
          <div className="line" key={t.id}>
            <Check row={t} entity="tasks" act={act} />
            <select
              aria-label={'Project for ' + t.title}
              value={t.project_id && live.has(t.project_id) ? t.project_id : ''}
              onChange={(e) =>
                act.update('tasks', t, { project_id: e.target.value || null, milestone_id: null })
              }
            >
              {options}
            </select>
            <Options row={t} entity="tasks" act={act} />
          </div>
        ))}
        {!data.tasks.length && <p>No tasks in this workspace yet.</p>}
      </div>
    </section>
  );
}

function ProjectCard({ p, data, act }: { p: Project; data: Data; act: Actions }) {
  const stats = projectStats(p, data.tasks);
  return (
    <section className="project">
      <div className="row">
        <Icon name="folder" />
        <h3>{p.title}</h3>
        <span className={'state ' + p.status}>{p.status}</span>
        {stats.pct !== null && (
          <span className="meter">
            <progress value={stats.pct} max="100" aria-label="Project completion" />
            {stats.pct}%
          </span>
        )}
        <Options row={p} entity="projects" act={act} />
      </div>
      <div className="columns">
        {(['milestones', 'tasks'] as const).map((entity) => {
          const rows = data[entity].filter((r) => r.project_id === p.id);
          const milestones = entity === 'milestones';
          const label = milestones ? 'Add milestone' : 'Add task';
          return (
            <section key={entity}>
              <h4>
                <Icon name={milestones ? 'flag' : 'tasks'} />
                {milestones ? 'Milestones' : 'Tasks'}
                <small>
                  {milestones
                    ? milestoneStats(p.id, data.milestones).done
                    : rows.filter((r) => r.done).length}{' '}
                  / {rows.length}
                </small>
              </h4>
              {rows.map((row) => (
                <div key={row.id} className="line">
                  <Check {...{ row, entity, act }} />
                  <Options {...{ row, entity, act }} />
                </div>
              ))}
              <AddRow
                label={label}
                placeholder={label}
                onAdd={(title) => act.create(entity, { title, project_id: p.id })}
              />
            </section>
          );
        })}
      </div>
    </section>
  );
}

export function GoalsView({ data, act }: { data: Data; act: Actions }) {
  const [date, setDate] = useState('');
  const ids = new Set(data.goals.map((g) => g.id));
  const unlinked = data.projects.filter((p) => !p.goal_id || !ids.has(p.goal_id));
  return (
    <section>
      <div className="heading">
        <h1>Goals &amp; projects</h1>
        <AddRow
          label="New goal"
          placeholder="Goal title"
          reset={() => setDate('')}
          onAdd={(title) => act.create('goals', { title, ...(date ? { target_date: date } : {}) })}
        >
          <input
            type="date"
            aria-label="Target date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </AddRow>
      </div>
      {!data.goals.length && (
        <p className="hero">Create your first goal, then add projects and tasks to track your progress.</p>
      )}
      {data.goals.map((g) => {
        const { pct } = goalStats(g, data.projects, data.tasks);
        const h = health(g.status, g.target_date, pct, today());
        const days = g.target_date ? daysUntil(g.target_date, today()) : 0;
        return (
          <article key={g.id} className="panel">
            <header className="hero">
              <Options row={g} entity="goals" act={act} />
              <h2>{g.title}</h2>
              <div className="meta">
                <span className={h}>{healthText[h]}</span>
                {g.target_date && (
                  <span>
                    <Icon name="date" />
                    {new Date(g.target_date + 'T00:00Z').toLocaleDateString('en-GB', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      timeZone: 'UTC',
                    })}
                    {h !== 'complete' && ' · ' +
                      (days === 0
                        ? 'Today'
                        : Math.abs(days) +
                          (Math.abs(days) === 1 ? ' day' : ' days') +
                          (days < 0 ? ' overdue' : ' left'))}
                  </span>
                )}
              </div>
              {pct === null ? (
                <small>Add a project with tasks to track progress.</small>
              ) : (
                <div className="meter">
                  <progress value={pct} max="100" aria-label="Goal completion" />
                  {pct}% complete
                </div>
              )}
            </header>
            {data.projects
              .filter((p) => p.goal_id === g.id)
              .map((p) => (
                <ProjectCard key={p.id} {...{ p, data, act }} />
              ))}
            <div className="bottom">
              <AddRow
                label="Add project"
                placeholder="Project title"
                onAdd={(title) => act.create('projects', { title, goal_id: g.id })}
              />
            </div>
          </article>
        );
      })}
      {!!unlinked.length && <h2>Projects without a goal</h2>}
      {unlinked.map((p) => (
        <div className="panel" key={p.id}>
          <ProjectCard {...{ p, data, act }} />
          {!!data.goals.length && (
            <div className="bottom">
              <select
                aria-label={'Goal for ' + p.title}
                defaultValue=""
                onChange={(e) => e.target.value && act.update('projects', p, { goal_id: e.target.value })}
              >
                <option value="">Link to a goal…</option>
                {data.goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      ))}
      <AddRow
        label="Add standalone project"
        placeholder="Project title"
        onAdd={(title) => act.create('projects', { title })}
      />
    </section>
  );
}

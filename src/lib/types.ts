export type Priority = 'High' | 'Medium' | 'Low';
export type Status = 'active' | 'paused' | 'completed';
export type Entity = 'tasks' | 'goals' | 'projects' | 'milestones' | 'events' | 'habits' | 'habit_logs';
export const agendaEnabled = import.meta.env.VITE_AGENDA === 'true' || (import.meta.env.PROD && import.meta.env.VITE_AGENDA === undefined);
export const ENTITIES: Entity[] = ['goals', 'projects', 'milestones', 'tasks'];
if (agendaEnabled) ENTITIES.push('habits','habit_logs','events');

type Base = { id: string; workspace_id: string; version: number };
export type Task = Base & { title: string; priority: Priority; due: string | null; done: boolean; project_id: string | null; milestone_id: string | null };
export type Goal = Base & { title: string; description: string; status: Status; target_date: string | null };
export type Project = Base & { title: string; goal_id: string | null; status: Status; target_date: string | null };
export type Milestone = Base & { title: string; project_id: string; due: string | null; done: boolean };
export type Workspace = { id: string; name: string; kind: string };
export type Data = { tasks: Task[]; goals: Goal[]; projects: Project[]; milestones: Milestone[]; habits: Habit[]; habit_logs: HabitLog[]; events: CalEvent[] };
export const emptyData = (): Data => ({ tasks: [], goals: [], projects: [], milestones: [], habits: [], habit_logs: [], events: [] });

export type Habit = Base & { title: string; weekdays: number[]; active: boolean; created_at?: string };
export type HabitLog = Base & { habit_id: string; day: string; done: boolean };
export type Recurrence = 'daily' | 'weekly' | 'monthly';
export type CalEvent = Base & {
  title: string; description: string; starts_at: string; ends_at: string; timezone: string;
  all_day: boolean; recurrence: Recurrence | null; recurrence_until: string | null;
};

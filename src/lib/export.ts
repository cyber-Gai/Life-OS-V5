export const EXPORT_FORMAT = 'lifeos-export';
export const EXPORT_VERSION = 1;
export const EXPORT_TABLES = ['goals', 'projects', 'milestones', 'tasks', 'habits', 'habit_logs', 'events'] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number];

type Row = Record<string, unknown> & { id: string };
export interface WorkspaceExport { workspace: { id: string; name: string; kind: string }; tables: Record<ExportTable, Row[]> }
export interface ExportFile { format: typeof EXPORT_FORMAT; version: number; exportedAt: string; userId: string; workspaces: WorkspaceExport[] }

/** Recursively order object keys so the same data always serialises to the same text. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map(k => [k, canonical((v as Record<string, unknown>)[k])]));
  return v;
}

export function buildExport(input: {
  userId: string; exportedAt: string;
  workspaces: { workspace: WorkspaceExport['workspace']; tables: Partial<Record<ExportTable, Row[]>> }[];
}): ExportFile {
  return {
    format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: input.exportedAt, userId: input.userId,
    workspaces: [...input.workspaces].sort((a, b) => a.workspace.id.localeCompare(b.workspace.id)).map(w => ({
      workspace: { id: w.workspace.id, name: w.workspace.name, kind: w.workspace.kind },
      tables: Object.fromEntries(EXPORT_TABLES.map(t => [t, [...(w.tables[t] ?? [])].sort((a, b) => a.id.localeCompare(b.id))])) as Record<ExportTable, Row[]>,
    })),
  };
}
export const serializeExport = (f: ExportFile): string => JSON.stringify(canonical(f), null, 2);

export function summarizeExport(f: ExportFile): Record<ExportTable, number> {
  const out = Object.fromEntries(EXPORT_TABLES.map(t => [t, 0])) as Record<ExportTable, number>;
  for (const w of f.workspaces) for (const t of EXPORT_TABLES) out[t] += w.tables[t].length;
  return out;
}

/** Validate a file before anything trusts it (used by a future import). Checks structure, not business rules. */
export function parseExport(text: string): { ok: true; file: ExportFile } | { ok: false; error: string } {
  let v: any;
  try { v = JSON.parse(text); } catch { return { ok: false, error: 'not valid JSON' }; }
  if (!v || typeof v !== 'object') return { ok: false, error: 'not an export file' };
  if (v.format !== EXPORT_FORMAT) return { ok: false, error: 'not a Life OS export' };
  if (v.version !== EXPORT_VERSION) return { ok: false, error: `unsupported export version ${String(v.version)}` };
  if (typeof v.userId !== 'string' || typeof v.exportedAt !== 'string' || !Array.isArray(v.workspaces)) return { ok: false, error: 'missing fields' };
  for (const w of v.workspaces) {
    if (!w?.workspace || typeof w.workspace.id !== 'string' || typeof w.tables !== 'object' || !w.tables) return { ok: false, error: 'malformed workspace' };
    for (const t of EXPORT_TABLES) {
      if (!Array.isArray(w.tables[t])) return { ok: false, error: `missing table ${t}` };
      if (w.tables[t].some((r: any) => !r || typeof r.id !== 'string')) return { ok: false, error: `a row in ${t} has no id` };
    }
  }
  return { ok: true, file: v as ExportFile };
}

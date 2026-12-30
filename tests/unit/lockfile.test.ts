// Regression (review finding 1): package-lock.json must record exactly the versions in package.json.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'));
const direct: [string, string, string][] = [
  ...Object.entries<string>(pkg.dependencies ?? {}).map(([n, v]) => ['dependencies', n, v] as [string, string, string]),
  ...Object.entries<string>(pkg.devDependencies ?? {}).map(([n, v]) => ['devDependencies', n, v] as [string, string, string]),
];

describe('package-lock.json matches package.json', () => {
  it('every direct dependency is pinned to an exact version', () => {
    for (const [, name, spec] of direct) expect(spec, `${name} must be an exact version`).toMatch(/^\d+\.\d+\.\d+$/);
  });
  it.each(direct)('%s %s: lockfile root and installed entry agree with package.json', (section, name, spec) => {
    expect(lock.packages[''][section][name]).toBe(spec);
    expect(lock.packages[`node_modules/${name}`]?.version).toBe(spec);
  });
});

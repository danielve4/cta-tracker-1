import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { formatReleaseDate, parseChangelog } from './changelog';

// Paths are from the package root, where `npm test` runs (as in gallery-contrast.spec.ts).
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

describe('parseChangelog', () => {
  it('reads headings and bullets, newest first, and joins wrapped bullets', () => {
    const entries = parseChangelog([
      '# Changelog',
      '',
      'A note about the file.',
      '',
      '## 1.2.0 (2026-12-07)',
      '- Added `Counter` as the',
      '  default alert style.',
      '- **Fixed** search.',
      '',
      '## 1.1.0 (2026-12-06)',
      '* First entry.'
    ].join('\n'));
    expect(entries).toEqual([
      { version: '1.2.0', date: '2026-12-07', changes: ['Added Counter as the default alert style.', 'Fixed search.'] },
      { version: '1.1.0', date: '2026-12-06', changes: ['First entry.'] }
    ]);
  });

  it('ignores headings that are not a release', () => {
    expect(parseChangelog('## Unreleased\n- Nothing yet')).toEqual([]);
  });
});

describe('formatReleaseDate', () => {
  it('reads the date as a calendar day', () => {
    expect(formatReleaseDate('2026-12-06')).toBe('Dec 6, 2026');
    expect(formatReleaseDate('2027-01-01')).toBe('Jan 1, 2027');
  });
});

// The rule in AGENTS.md: every change that ships bumps package.json and adds a CHANGELOG entry.
describe('the shipped CHANGELOG.md', () => {
  const entries = parseChangelog(changelog);

  it('has an entry for the version in package.json, at the top', () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0].version).toBe(packageJson.version);
  });

  it('lists every release once, newest first, each with at least one change', () => {
    const versions = entries.map(entry => entry.version);
    expect(new Set(versions).size).toBe(versions.length);
    const sorted = [...versions].sort((a, b) => compareVersions(b, a));
    expect(versions).toEqual(sorted);
    for (const entry of entries) {
      expect(entry.changes.length).toBeGreaterThan(0);
    }
  });

  it('uses no em dashes (the app shows this text)', () => {
    expect(changelog).not.toContain('—');
  });
});

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

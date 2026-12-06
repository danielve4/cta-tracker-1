// Reads CHANGELOG.md into the entries Settings lists under What's New.
// Angular-free so it is unit-testable; the Settings component imports the file's text.

export interface ChangelogEntry {
  version: string;
  /** As written in the heading, YYYY-MM-DD. */
  date: string;
  changes: string[];
}

const HEADING = /^##\s+(\d+\.\d+\.\d+)\s+\((\d{4}-\d{2}-\d{2})\)\s*$/;
const BULLET = /^[-*]\s+(.*)$/;

/**
 * Each release is a `## 1.2.0 (2026-12-06)` heading followed by `- ` bullets. A bullet may wrap
 * onto indented lines. Anything before the first heading (the file's title and its note) and any
 * line that is neither a heading nor part of a bullet is ignored. Newest first, as the file is.
 */
export function parseChangelog(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let current: ChangelogEntry | null = null;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const heading = HEADING.exec(line.trim());
    if (heading) {
      current = { version: heading[1], date: heading[2], changes: [] };
      entries.push(current);
      continue;
    }
    if (!current) {
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      current.changes.push(plainText(bullet[1]));
    } else if (/^\s+\S/.test(line) && current.changes.length) {
      const last = current.changes.length - 1;
      current.changes[last] = `${current.changes[last]} ${plainText(line.trim())}`;
    }
  }
  return entries;
}

/** The app shows the text plainly, so the file's inline code and emphasis marks are dropped. */
function plainText(text: string): string {
  return text.replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]*)\*\*/g, '$1').trim();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-06" as "Dec 6, 2026", read as a calendar date so no time zone can shift it. */
export function formatReleaseDate(date: string): string {
  const [year, month, day] = date.split('-').map(part => parseInt(part, 10));
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

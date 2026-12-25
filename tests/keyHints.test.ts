import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** A key name written by hand is wrong for whoever changed that key: write `{action}` instead. */
const HAND_WRITTEN = [
  /\[(?!ESC\])(?:[A-Z`~\\]|TAB|SPACE|SHIFT|ENTER)(?: \/ [A-Z]+)?\]/, // [E] [TAB] [F / ENTER]
  /\b[Pp]ress(?:ing)? [A-Z]\b/,
  /\b(?:SPACE|SHIFT|WASD)\b/,
];

const STRINGS = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;

function files(dir: string, extension: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path, extension);
    return path.endsWith(extension) ? [path] : [];
  });
}

describe('key hints', () => {
  it('name keys only through {action} placeholders', () => {
    const sources = [...files('src', '.ts'), ...files('content', '.json')].filter(
      (path) => !path.endsWith('keyBindings.ts'), // where the names come from
    );
    const written = sources.flatMap((path) => {
      // Comments may talk about keys.
      const code = readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\s\/\/ .*$/gm, '');
      return (code.match(STRINGS) ?? [])
        .filter((text) => HAND_WRITTEN.some((pattern) => pattern.test(text)))
        .map((text) => `${path}: ${text}`);
    });
    expect(written).toEqual([]);
  });
});

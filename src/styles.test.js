import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

// The components style themselves with class names that handrails.css defines
// (scoped to [data-handrails]). A class with no rule there would be silently
// unstyled in any app that does not happen to define it too.

const DIR = path.dirname(new URL(import.meta.url).pathname);

function definedClasses() {
  const css = fs.readFileSync(path.join(DIR, 'handrails.css'), 'utf8');
  return new Set([...css.matchAll(/\.((?:[\w-]|\\.)+)/g)].map((m) => m[1].replace(/\\/g, '')));
}

function usedClasses() {
  const used = new Map();
  fs.readdirSync(DIR).filter((f) => f.endsWith('.jsx') && !f.includes('.test.')).forEach((f) => {
    const src = fs.readFileSync(path.join(DIR, f), 'utf8');
    const strings = [
      ...[...src.matchAll(/className="([^"]*)"/g)].map((m) => m[1]),
      ...[...src.matchAll(/className=\{`([^`]*)`\}/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, ' ')),
      ...[...src.matchAll(/const [A-Z_]+ = '([^']*)'/g)].map((m) => m[1]),
    ];
    strings.join(' ').split(/\s+/).filter(Boolean).forEach((c) => used.set(c, f));
  });
  return used;
}

describe('handrails.css', () => {
  it('defines every class the components use', () => {
    const defined = definedClasses();
    const missing = [...usedClasses()].filter(([c]) => !defined.has(c)).map(([c, f]) => `${f}: ${c}`);
    expect(missing).toEqual([]);
  });
});

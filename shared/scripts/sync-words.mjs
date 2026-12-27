/**
 * Generates shared/src/game/words.generated.ts from the Kotlin word packs.
 *
 * The Kotlin file is the single source of truth. Hand-copying a hundred and
 * fifty word and hint sets into a second language is exactly the kind of
 * duplication that drifts silently, so it is generated instead and the result
 * committed, which keeps the web build free of any extra step.
 *
 * Categories a table writes itself do not come through here: they are not
 * content we ship, so they live in storage on each platform instead.
 *
 *   npm run sync-words        (from the repository root)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(
  here,
  '../../app/src/main/java/io/github/whoissaaif/impostor/game/WordPacks.kt',
);
const TARGET = resolve(here, '../src/game/words.generated.ts');

const kotlin = readFileSync(SOURCE, 'utf8');

const categoryRx = /"([a-z]+)"\s+to\s+words\(/g;
const entryRx = /"([^"]+)"\s+to\s+listOf\(([^)]*)\)/g;

const packs = [];
let match;
while ((match = categoryRx.exec(kotlin)) !== null) {
  const category = match[1];
  const start = categoryRx.lastIndex;
  const end = kotlin.indexOf('\n        ),', start);
  if (end === -1) throw new Error(`Unterminated category block: ${category}`);
  const block = kotlin.slice(start, end);

  const words = [];
  let entry;
  entryRx.lastIndex = 0;
  while ((entry = entryRx.exec(block)) !== null) {
    const word = entry[1];
    if (word === category) continue; // the leading category argument to words()
    const hints = [...entry[2].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    if (hints.length !== 3) throw new Error(`${word} has ${hints.length} hints, expected 3`);
    words.push({ word, hints, category });
  }
  if (words.length === 0) throw new Error(`No words parsed for ${category}`);
  packs.push([category, words]);
}

if (packs.length === 0) throw new Error('No categories parsed; has WordPacks.kt changed shape?');

const q = (s) => JSON.stringify(s);
const lines = [
  '// GENERATED FILE - do not edit by hand.',
  '// Run `node scripts/sync-words.mjs` to regenerate from the Kotlin packs in',
  '// app/src/main/java/io/github/whoissaaif/impostor/game/WordPacks.kt,',
  '// which is the single source of truth for word and hint content.',
  '',
  "import type { SecretWord } from './model';",
  '',
  `export const CATEGORIES = [${packs.map(([c]) => q(c)).join(', ')}] as const;`,
  '',
  'export const PACKS: Readonly<Record<string, readonly SecretWord[]>> = {',
];
for (const [category, words] of packs) {
  lines.push(`  ${q(category)}: [`);
  for (const { word, hints } of words) {
    lines.push(
      `    { word: ${q(word)}, hints: [${hints.map(q).join(', ')}], category: ${q(category)} },`,
    );
  }
  lines.push('  ],');
}
lines.push('};', '');

writeFileSync(TARGET, lines.join('\n'), 'utf8');
const total = packs.reduce((n, [, w]) => n + w.length, 0);
console.log(`wrote ${total} words across ${packs.length} categories to words.generated.ts`);

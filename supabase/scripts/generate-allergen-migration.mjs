// Rewrites the generated allergen dictionary blocks in the C6 migration from the single
// maintained dictionary in supabase/functions/_shared/allergen-dictionary.mjs.
// Usage: node supabase/scripts/generate-allergen-migration.mjs [--check]

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  allergenGroupDefinitions,
  COMPOUND_DEFINITIONS,
} from '../functions/_shared/allergen-dictionary.mjs';

export const MIGRATION_PATH = fileURLToPath(
  new URL('../migrations/20261226164000_allergen_dictionary.sql', import.meta.url),
);

export function renderGroupValues() {
  return allergenGroupDefinitions().map(({ id, singleTerms, compoundTokens }) => {
    const lexemes = `butterthumb_private.food_lexemes('${singleTerms.join(' ')}')`;
    const compounds = compoundTokens.length
      ? ` || array[${compoundTokens.map((token) => `'${token}'`).join(', ')}]::text[]`
      : '';
    return `      ('${id}', ${lexemes}${compounds})`;
  }).join(',\n');
}

export function renderCompoundTokens() {
  return COMPOUND_DEFINITIONS.map(({ token }) => `      '${token}'`).join(',\n');
}

function replaceBlock(source, begin, end, body) {
  const pattern = new RegExp(`(${begin}\\n)[\\s\\S]*?(\\n${end})`);
  if (!pattern.test(source)) throw new Error(`Missing generated markers: ${begin}`);
  return source.replace(pattern, `$1${body}$2`);
}

export function renderMigration(source) {
  let next = replaceBlock(
    source,
    '-- BEGIN GENERATED GROUP VALUES',
    '-- END GENERATED GROUP VALUES',
    renderGroupValues(),
  );
  next = replaceBlock(
    next,
    '-- BEGIN GENERATED COMPOUND TOKENS',
    '-- END GENERATED COMPOUND TOKENS',
    renderCompoundTokens(),
  );
  return next;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const current = readFileSync(MIGRATION_PATH, 'utf8');
  const next = renderMigration(current);
  if (process.argv.includes('--check')) {
    if (current !== next) {
      console.error('Allergen migration is out of sync with allergen-dictionary.mjs.');
      const currentLines = current.split('\n');
      const nextLines = next.split('\n');
      let shown = 0;
      for (let i = 0; i < Math.max(currentLines.length, nextLines.length) && shown < 20; i += 1) {
        if (currentLines[i] !== nextLines[i]) {
          console.error(`line ${i + 1}:\n  sql: ${currentLines[i] ?? ''}\n  gen: ${nextLines[i] ?? ''}`);
          shown += 1;
        }
      }
      process.exit(1);
    }
    console.log('Allergen migration matches allergen-dictionary.mjs.');
  } else {
    writeFileSync(MIGRATION_PATH, next);
    console.log(`Updated ${MIGRATION_PATH}`);
  }
}

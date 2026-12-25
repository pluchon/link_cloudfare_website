import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const src = resolve('src');

function targetLayer(file, specifier) {
  const normalized = specifier.replace(/^@(features|shared)\//, '@/$1/');
  if (!normalized.startsWith('@/') && !normalized.startsWith('.')) return;
  const target = normalized.startsWith('@/')
    ? resolve(src, normalized.slice(2))
    : resolve(dirname(file), normalized);
  return relative(src, target).split(sep)[0];
}

it.each([
  ['shared', ['features', 'pages']],
  ['features', ['pages']],
])('%s modules do not import their callers', (layer, forbidden) => {
  const root = join(src, layer);
  const violations = [];
  for (const name of readdirSync(root, { recursive: true })) {
    if (!/\.[cm]?[jt]sx?$/.test(name)) continue;
    const file = join(root, name);
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const { fileName } of importedFiles) {
      if (forbidden.includes(targetLayer(file, fileName))) {
        violations.push(`${relative(src, file)} -> ${fileName}`);
      }
    }
  }
  expect(violations).toEqual([]);
});

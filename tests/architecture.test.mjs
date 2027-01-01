import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parse } from '@astrojs/compiler/sync';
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

function dependencies(name, source) {
  const code = [];
  if (name.endsWith('.astro')) {
    function visit(node) {
      if (node.type === 'frontmatter') code.push(node.value);
      if (node.type === 'element' && node.name === 'script') {
        for (const attr of node.attributes)
          if (attr.name === 'src' && attr.kind === 'quoted')
            code.push(`import ${JSON.stringify(attr.value)}`);
        for (const child of node.children) if (child.type === 'text') code.push(child.value);
      }
      for (const child of node.children ?? []) visit(child);
    }
    visit(parse(source).ast);
  } else code.push(source);
  return code.flatMap((part) => ts.preProcessFile(part, true, true).importedFiles);
}

it('checks Astro frontmatter, re-exports and literal lazy imports without matching template text', () => {
  const source = [
    '---',
    'export * from "@features/door/probes";',
    '---',
    '<p>import "ignored"</p>',
    '<script>void import("@/pages/page");</script>',
    '<script src="../features/client.ts"></script>',
  ].join('\n');
  const file = join(src, 'shared', 'example.astro');
  const layers = dependencies(file, source).map(({ fileName }) => targetLayer(file, fileName));
  expect(layers).toEqual(['features', 'pages', 'features']);
  expect(targetLayer(file, '@shared/utils/lifecycle')).toBe('shared');
  expect(targetLayer(file, './pages/safe')).toBe('shared');
});

it.each([
  ['shared', ['features', 'pages']],
  ['features', ['pages']],
])('%s modules do not import their callers', (layer, forbidden) => {
  const root = join(src, layer);
  const violations = [];
  for (const name of readdirSync(root, { recursive: true })) {
    if (!/\.(?:[cm]?[jt]sx?|astro)$/.test(name)) continue;
    const file = join(root, name);
    const importedFiles = dependencies(name, readFileSync(file, 'utf8'));
    for (const { fileName } of importedFiles) {
      if (forbidden.includes(targetLayer(file, fileName))) {
        violations.push(`${relative(src, file)} -> ${fileName}`);
      }
    }
  }
  expect(violations).toEqual([]);
});

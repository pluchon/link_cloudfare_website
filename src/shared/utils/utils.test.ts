import { describe, expect, it } from 'vitest';
import { escapeHtml } from './html';
import { mulberry32 } from './prng';

describe('shared/utils', () => {
  it('mulberry32 produces deterministic sequence in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 10; i++) {
      const va = a();
      const vb = b();
      expect(va).toBe(vb);
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
    }
  });

  it('escapeHtml escapes all five critical HTML characters', () => {
    expect(escapeHtml(`<a href="x&y">'test'</a>`)).toBe(
      '&lt;a href=&quot;x&amp;y&quot;&gt;&#39;test&#39;&lt;/a&gt;',
    );
  });
});

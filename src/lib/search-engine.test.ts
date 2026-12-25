import { describe, expect, it } from 'vitest';
import {
  convertZhuyinRuns,
  extractSnippet,
  fold,
  highlightRanges,
  matchField,
  parseQuery,
  prepareField,
} from './search-engine';
import { encodePinyin } from './search-index';

describe('search-engine', () => {
  it('finishes unmatched Latin prefixes and checks words beyond the first token', () => {
    const raw = 'Cloudflare GitHub';
    const field = prepareField(raw);
    const search = (input: string) =>
      matchField(field, parseQuery(input).terms[0], { allowTypo: true });
    expect(search('meng')).toBeNull();
    const match = search('githbu');
    expect(match?.tier).toBe(5);
    expect(highlightRanges(raw, match?.ranges ?? [])).toBe('Cloudflare <mark>GitHub</mark>');
  });

  it('highlights mixed pinyin and Chinese in the original title', () => {
    const raw = '项目介绍 萌部落社区 AI';
    const field = prepareField(raw, encodePinyin(raw, true));
    const match = matchField(field, parseQuery('meng部落').terms[0], { allowTypo: true });
    expect(highlightRanges(raw, match?.ranges ?? [])).toBe('项目介绍 <mark>萌部落</mark>社区 AI');
  });

  it('folds traditional Chinese to simplified preserving UTF-16 length', () => {
    const trad = '斯隆長城與星海漫遊';
    const folded = fold(trad);
    expect(folded.length).toBe(trad.length);
    expect(folded).toBe('斯隆长城与星海漫游');
  });

  it('matches exact Chinese, full pinyin, and pinyin initials with accurate highlight ranges', () => {
    const raw = '斯隆长城与星海漫游：门户星图和太空巡航';
    const field = prepareField(raw, encodePinyin(raw, true));

    const q1 = parseQuery('星海漫游');
    const m1 = matchField(field, q1.terms[0]);
    expect(m1).not.toBeNull();
    expect(highlightRanges(raw, m1?.ranges ?? [])).toContain('<mark>星海漫游</mark>');

    const q2 = parseQuery('長城');
    const m2 = matchField(field, q2.terms[0]);
    expect(m2).not.toBeNull();
    expect(highlightRanges(raw, m2?.ranges ?? [])).toContain('<mark>长城</mark>');

    const q3 = parseQuery('xinghai');
    const m3 = matchField(field, q3.terms[0]);
    expect(m3).not.toBeNull();
    expect(highlightRanges(raw, m3?.ranges ?? [])).toContain('<mark>星海</mark>');

    const q4 = parseQuery('slcc');
    const m4 = matchField(field, q4.terms[0]);
    expect(m4).not.toBeNull();
    expect(highlightRanges(raw, m4?.ranges ?? [])).toContain('<mark>斯隆长城</mark>');
  });

  it('supports snippet extraction with highlight ranges', () => {
    const raw = '用 Three.js 和着色器搭建一个温柔的宇宙观测站。';
    const field = prepareField(raw, encodePinyin(raw, true));
    const q = parseQuery('着色器');
    const snippet = extractSnippet(field, q.terms, q.phrase);
    expect(snippet).not.toBeNull();
    expect(highlightRanges(snippet?.text ?? '', snippet?.ranges ?? [])).toContain(
      '<mark>着色器</mark>',
    );
  });

  it('converts Zhuyin input runs to pinyin', () => {
    const res = convertZhuyinRuns('ㄋㄨㄛˋ');
    expect(res.hasZhuyin).toBe(true);
    expect(res.text).toContain('nuo');
  });

  it('handles broad Traditional Chinese vocabulary via opencc-js without UTF-16 length drift', () => {
    const samples = [
      ['臺灣軟體架構與繁體搜尋', '台湾软体架构与繁体搜寻'],
      ['圖書館裡的舊書與筆記本', '图书馆里的旧书与笔记本'],
      ['記憶體優化與程式碼重構', '记忆体优化与程式码重构'],
    ];
    for (const [trad, expected] of samples) {
      const folded = fold(trad);
      expect(folded.length).toBe(trad.length);
      expect(folded).toBe(expected);
    }
  });
});

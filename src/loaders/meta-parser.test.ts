import { describe, expect, it } from 'vitest';
import { parseDoc, parseProfileDoc } from './meta-parser';

describe('parseDoc', () => {
  it('parses H1, summary, date, tags, repos, video, music, speech, play, and cover', () => {
    const md = [
      '# 诺诺的星图笔记',
      '> 一篇测试零 frontmatter 元信息解析的文章。',
      '> date: 2026-10-27 14:57',
      '> tags: [Astro, "Tailwind CSS", 三维空间]',
      '> github: 前端 https://github.com/pluchon/web/, 后端 https://github.com/pluchon/api',
      '> bilibili: https://www.bilibili.com/video/BV1xx411c7mD/?share_source=copy_web',
      '> music: https://oss.example.com/下雨天_20261027.mp3',
      '> speech: 诺诺朗读 https://oss.example.com/read_01.mp3',
      '> play: /game/cosmic-roam/',
      '![](https://oss.example.com/cover.webp)',
      '---',
      '[toc]',
      '',
      '正文第一段内容。',
    ].join('\n');

    const doc = parseDoc(md, 'fallback');
    expect(doc.title).toBe('诺诺的星图笔记');
    expect(doc.summary).toBe('一篇测试零 frontmatter 元信息解析的文章。');
    expect(doc.date?.toISOString()).toBe('2026-10-27T06:57:00.000Z');
    expect(doc.tags).toEqual(['Astro', 'Tailwind CSS', '三维空间']);
    expect(doc.repos).toEqual([
      { label: '前端', url: 'https://github.com/pluchon/web' },
      { label: '后端', url: 'https://github.com/pluchon/api' },
    ]);
    expect(doc.video).toBe('https://www.bilibili.com/video/BV1xx411c7mD/');
    expect(doc.music).toEqual({
      name: '下雨天',
      url: 'https://oss.example.com/下雨天_20261027.mp3',
    });
    expect(doc.speech).toEqual({
      name: '诺诺朗读',
      url: 'https://oss.example.com/read_01.mp3',
    });
    expect(doc.play).toBe('/game/cosmic-roam/');
    expect(doc.cover).toBe('https://oss.example.com/cover.webp');
    expect(doc.body).toBe('正文第一段内容。');
  });

  it('preserves tags line inside fenced code blocks while stripping trailing tags', () => {
    const md = [
      '# 示例文档',
      '',
      '正文开始。',
      '',
      '```markdown',
      'tags: [示例标签]',
      '```',
      '',
      'tags: [文末标签]',
    ].join('\n');

    const doc = parseDoc(md, 'fallback');
    expect(doc.body).toContain('tags: [示例标签]');
    expect(doc.body).not.toContain('tags: [文末标签]');
    expect(doc.summary).toBe('正文开始。');
  });

  it('skips YAML frontmatter silently and falls back to body first image and title', () => {
    const md = [
      '---',
      'title: ignored',
      '---',
      '',
      '这是正文第一段，用来测试摘要回退。',
      '',
      '![alt](https://oss.example.com/body-img.webp)',
    ].join('\n');

    const doc = parseDoc(md, 'my-file-name');
    expect(doc.title).toBe('my-file-name');
    expect(doc.summary).toBe('这是正文第一段，用来测试摘要回退。');
    expect(doc.cover).toBe('https://oss.example.com/body-img.webp');
  });
});

describe('parseProfileDoc', () => {
  it('extracts skills from tags line and removes it from body', () => {
    const md = '# 关于诺诺\n> tags: [TypeScript, Astro, Three.js]\n你好呀。';
    const res = parseProfileDoc(md, 'about');
    expect(res.title).toBe('关于诺诺');
    expect(res.skills).toEqual(['TypeScript', 'Astro', 'Three.js']);
    expect(res.body).toBe('# 关于诺诺\n你好呀。');
  });
});

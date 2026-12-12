import { describe, expect, it } from 'vitest';
import { OSS_ORIGIN, ossUrl, thumbUrl } from './oss';

describe('shared/assets/oss', () => {
  it('builds versioned and unversioned OSS URLs cleanly', () => {
    expect(ossUrl('/personal_website/a.webp')).toBe(`${OSS_ORIGIN}/personal_website/a.webp`);
    expect(ossUrl('personal_website/a.webp', '20261212')).toBe(
      `${OSS_ORIGIN}/personal_website/a.webp?v=20261212`,
    );
  });

  it('appends OSS thumb style only to Aliyun OSS URLs without existing process param', () => {
    const raw = `${OSS_ORIGIN}/a.webp`;
    expect(thumbUrl(raw)).toBe(`${raw}?x-oss-process=style/thumb`);
    expect(thumbUrl(`${raw}?v=1`)).toBe(`${raw}?v=1&x-oss-process=style/thumb`);
    expect(thumbUrl(`${raw}?x-oss-process=style/custom`)).toBe(`${raw}?x-oss-process=style/custom`);
    expect(thumbUrl('https://example.com/a.webp')).toBe('https://example.com/a.webp');
    expect(thumbUrl(undefined)).toBeUndefined();
  });
});

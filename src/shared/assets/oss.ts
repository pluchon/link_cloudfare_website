/**
 * Centralized Aliyun OSS asset URL helper.
 * Keeps bucket host, thumbnail style, and cache-busting query params in one place.
 */
export const OSS_ORIGIN = 'https://zlhimage.oss-cn-guangzhou.aliyuncs.com';
export const OSS_HOST_SUFFIX = '.oss-cn-guangzhou.aliyuncs.com';
export const OSS_THUMB_STYLE = 'thumb';

export function ossUrl(path: string, version?: string): string {
  const cleanPath = path.replace(/^\/+/, '');
  const base = `${OSS_ORIGIN}/${cleanPath}`;
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export function thumbUrl(url?: string): string | undefined {
  if (!url?.includes(OSS_HOST_SUFFIX)) return url;
  if (url.includes('x-oss-process=')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}x-oss-process=style/${OSS_THUMB_STYLE}`;
}

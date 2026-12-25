import assets from '@/room/assets.json';

const OSS_ROOM_PREFIX =
  'https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_other/room/';
const resolveRoomAssetUrl = (url: string | undefined): string | undefined => {
  if (!url) return url;
  // In local `astro dev`, serve room GLB/lightmaps from local Blender output so LAN phone previews never hit OSS Referer/CORS rules
  if (import.meta.env.DEV && url.startsWith(OSS_ROOM_PREFIX)) {
    return `/__room_dev/${url.slice(OSS_ROOM_PREFIX.length)}`;
  }
  return url;
};

export const roomAssets = Object.fromEntries(
  Object.entries(assets).map(([key, url]) => [key, resolveRoomAssetUrl(url)]),
) as typeof assets;

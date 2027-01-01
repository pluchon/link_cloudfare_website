import fs from 'node:fs';
import path from 'node:path';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import glsl from 'vite-plugin-glsl';
import { remarkEmbed } from './src/plugins/remark-embed.mjs';
import { remarkFigure } from './src/plugins/remark-figure.mjs';
import { remarkMermaid } from './src/plugins/remark-mermaid.mjs';

function createDevAssetsPlugin(name, prefix, relativeOutDir) {
  return {
    name,
    configureServer(server) {
      const outDir = path.resolve(relativeOutDir);
      server.middlewares.use(prefix, (req, res, next) => {
        const clean = (req.url || '').split('?')[0].replace(/^\/+/, '');
        if (!clean || clean.includes('..') || clean.includes('/') || clean.includes('\\')) {
          return next();
        }
        const filePath = path.join(outDir, clean);
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next();
        const mime = clean.endsWith('.glb')
          ? 'model/gltf-binary'
          : clean.endsWith('.webp')
            ? 'image/webp'
            : clean.endsWith('.mp3')
              ? 'audio/mpeg'
              : clean.endsWith('.wav')
                ? 'audio/wav'
                : clean.endsWith('.json')
                  ? 'application/json; charset=utf-8'
                  : 'application/octet-stream';
        res.setHeader('Content-Type', mime);
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

const devRoomAssetsPlugin = createDevAssetsPlugin(
  'dev-room-assets',
  '/__room_dev',
  'scripts/room-blender/out',
);

const devPelicanAssetsPlugin = createDevAssetsPlugin(
  'dev-pelican-assets',
  '/__pelican_dev',
  'scripts/pelican-blender/out',
);

const devPelicanAudioPlugin = createDevAssetsPlugin(
  'dev-pelican-audio',
  '/__pelican_audio_dev',
  'scripts/game-audio/out',
);

export default defineConfig({
  site: 'https://www.nuonuoya.cn',
  output: 'static',
  devToolbar: { enabled: false },
  trailingSlash: 'ignore',
  integrations: [
    preact(),
    sitemap({
      filter: (page) => !page.includes('/gate/') && !page.includes('/game/pelican-earth-preview/'),
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 4321,
  },
  vite: {
    plugins: [tailwindcss(), glsl(), devRoomAssetsPlugin, devPelicanAssetsPlugin, devPelicanAudioPlugin],
    optimizeDeps: {
      include: [
        'three',
        'three-mesh-bvh',
        'three/addons/controls/OrbitControls.js',
        'three/addons/environments/RoomEnvironment.js',
        'three/addons/loaders/DRACOLoader.js',
        'three/addons/loaders/GLTFLoader.js',
        'three/addons/postprocessing/EffectComposer.js',
        'three/addons/postprocessing/OutputPass.js',
        'three/addons/postprocessing/RenderPass.js',
        'three/addons/postprocessing/ShaderPass.js',
        'three/addons/postprocessing/UnrealBloomPass.js',
        'three/addons/utils/BufferGeometryUtils.js',
      ],
    },
  },
  markdown: {
    remarkPlugins: [remarkMermaid, remarkEmbed, remarkFigure],
    shikiConfig: {
      theme: 'css-variables',
      wrap: false,
    },
  },
});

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

const devRoomAssetsPlugin = {
  name: 'dev-room-assets',
  configureServer(server) {
    const outDir = path.resolve('scripts/room-blender/out');
    server.middlewares.use('/__room_dev', (req, res, next) => {
      const clean = (req.url || '').split('?')[0].replace(/^\/+/, '');
      if (!clean || clean.includes('..') || clean.includes('/') || clean.includes('\\')) {
        return next();
      }
      const filePath = path.join(outDir, clean);
      if (!fs.existsSync(filePath)) return next();
      const mime = clean.endsWith('.glb')
        ? 'model/gltf-binary'
        : clean.endsWith('.webp')
          ? 'image/webp'
          : 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      fs.createReadStream(filePath).pipe(res);
    });
  },
};

export default defineConfig({
  site: 'https://www.nuonuoya.cn',
  output: 'static',
  devToolbar: { enabled: false },
  trailingSlash: 'ignore',
  integrations: [
    preact(),
    sitemap({
      filter: (page) => !page.includes('/gate/'),
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 4321,
  },
  vite: {
    plugins: [tailwindcss(), glsl(), devRoomAssetsPlugin],
    optimizeDeps: {
      include: [
        'three',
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

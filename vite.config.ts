import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
        devOptions: {
          enabled: true,
          type: 'module',
        },
        manifest: {
          id: '/',
          name: 'Cut And Grave — Controle Laser',
          short_name: 'CutAndGrave',
          description:
            'Acompanhe cortes laser em tempo real, envie arquivos para estações remotas e receba alertas no iPhone.',
          theme_color: '#0b101b',
          background_color: '#0b101b',
          display: 'standalone',
          orientation: 'any',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        injectManifest: {
          globPatterns: [
            'index.html',
            'manifest.webmanifest',
            'icon.svg',
            'apple-touch-icon.png',
            'pwa-*.png',
            'assets/index-*.{js,css}',
          ],
          globIgnores: ['assets/aistudio/**'],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
            if (id.includes('node_modules/three')) return 'vendor-three';
            if (id.includes('node_modules/firebase')) return 'vendor-firebase';
            if (
              id.includes('node_modules/jszip') ||
              id.includes('node_modules/polygon-clipping') ||
              id.includes('node_modules/opentype.js')
            ) {
              return 'vendor-geom';
            }
            if (id.includes('/src/engine/patternEngine')) return 'engine-patterns';
            if (
              id.includes('/src/engine/modelsGenerator') ||
              id.includes('/src/engine/extendedModelsCatalog') ||
              id.includes('/src/engine/modelGeometryHelpers')
            ) {
              return 'engine-models';
            }
            if (
              id.includes('/src/engine/universalImporter') ||
              id.includes('/src/engine/cadParsers') ||
              id.includes('/src/engine/lacParser') ||
              id.includes('/src/engine/threeMfParser')
            ) {
              return 'engine-importers';
            }
            return undefined;
          },
        },
      },
    },
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

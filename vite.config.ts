import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { welcomeDataPlugin } from './scripts/welcome-data-plugin.mjs';

// Single place for the deployed subfolder path (currently /quran-scribed/ on GitHub Pages).
const rawBase = process.env.APP_BASE || process.env.VITE_BASE || '/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

/** Amiri Quran is no longer used anywhere in the v2 app; keep it out of the product build. */
function omitUnusedAmiriFont(): Plugin {
  let outDir = 'dist';
  return {
    name: 'omit-unused-amiri-font',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const fontsDir = join(outDir, 'fonts');
      try {
        for (const name of readdirSync(fontsDir)) {
          if (name.toLowerCase().startsWith('amiri')) {
            rmSync(join(fontsDir, name), { recursive: true, force: true });
          }
        }
      } catch {
        // Font directory may not exist for an empty build.
      }
    },
  };
}

/** One version for web and Android: the name set in the Android build file. */
const appVersion =
  readFileSync(resolve(__dirname, 'android/app/build.gradle'), 'utf8').match(/versionName\s+"([^"]+)"/)?.[1] ?? 'dev';

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [
    react(),
    welcomeDataPlugin(resolve(__dirname)),
    omitUnusedAmiriFont(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'icons/*.svg', 'icons/*.png'],
      manifest: {
        id: base,
        name: 'Quran Scribe',
        short_name: 'Quran Scribe',
        description:
          'Practise Quran ayahs from memory with a letters keyboard, handwriting, or paper photos, check them word by word, and revise on a calm spaced schedule.',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'any',
        theme_color: '#111111',
        background_color: '#ffffff',
        categories: ['education', 'books', 'lifestyle'],
        lang: 'en',
        dir: 'ltr',
        icons: [
          {
            src: `${base}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512-maskable.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: `${base}icons/icon-192.svg`,
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512.svg`,
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
        screenshots: [
          {
            src: `${base}screenshots/install-narrow.png`,
            sizes: '390x844',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Home and revision queue on a phone',
          },
          {
            src: `${base}screenshots/install-wide.png`,
            sizes: '1440x900',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Home on a larger screen',
          },
        ],
        shortcuts: [
          {
            name: 'Revise now',
            short_name: 'Revise',
            description: 'Start a due revision or open practice',
            url: `${base}?action=revise`,
            icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Mushaf',
            short_name: 'Mushaf',
            description: 'Open the 604-page Madani mushaf',
            url: `${base}?action=mushaf`,
            icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/\/privacy(?:\/|$)/, /\/welcome(?:\/|$)/, /\/welcome\/index\.html$/],
        globPatterns: [
          '**/*.{js,css,html,svg,png,woff2,ttf,otf,wasm}',
          'data/surahs.json',
        ],
        globIgnores: [
          '**/fonts/quran/hafs/v1/**',
          '**/models/**',
          '**/screenshots/**',
          '**/welcome/**',
          '**/assets/welcome*',
          '**/welcome-og.png',
        ],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/fonts/quran/hafs/v1/'),
            handler: 'CacheFirst',
            options: {
              // Keep existing cache name so returning users keep offline mushaf fonts.
              cacheName: 'quran-scribed-mushaf-v1-fonts',
              expiration: {
                maxEntries: 650,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/models/') && url.pathname.endsWith('.mjs'),
            handler: 'CacheFirst',
            options: {
              // Keep existing cache name so returning users keep the downloaded handwriting model.
              cacheName: 'quran-scribed-recognition-v1',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/data/') || url.pathname.includes('/fonts/'),
            handler: 'CacheFirst',
            options: {
              // Keep existing cache name so returning users keep cached Quran data and fonts.
              cacheName: 'quran-scribed-assets',
              expiration: {
                maxEntries: 700,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        welcome: resolve(__dirname, 'welcome/index.html'),
      },
    },
  },
});

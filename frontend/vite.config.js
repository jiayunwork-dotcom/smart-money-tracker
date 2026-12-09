import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { VitePWA } from 'vite-plugin-pwa';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Source maps are generated for Sentry but must never ship in the published
// bundle. The Sentry plugin injects debug ids and uploads the maps during
// `writeBundle`; this plugin then runs in `closeBundle` (which Rollup only
// invokes after every output's `writeBundle` hooks have finished) and
// removes every standalone .map file plus any lingering sourceMappingURL
// comment from the emitted JS/CSS, whether or not the upload was enabled.
const stripSourceMapsFromDist = () => {
  let outDir;

  const walk = async (dir, visit) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // dist may not exist if the build failed earlier
    }
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(path, visit);
        } else if (entry.isFile()) {
          await visit(path);
        }
      }),
    );
  };

  return {
    name: 'strip-source-maps-from-dist',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    async closeBundle() {
      if (!outDir) return;
      await walk(outDir, async (path) => {
        if (path.endsWith('.map')) {
          await rm(path, { force: true });
          return;
        }
        if (path.endsWith('.js') || path.endsWith('.css')) {
          const code = await readFile(path, 'utf8');
          const stripped = code
            .replace(/^[ \t]*\/\/# sourceMappingURL=\S+[ \t]*(\r?\n|$)/gm, '')
            .replace(/^[ \t]*\/\*# sourceMappingURL=[^*]*\*\/[ \t]*(\r?\n|$)/gm, '');
          if (stripped !== code) {
            await writeFile(path, stripped);
          }
        }
      });
    },
  };
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
      manifest: {
        name: 'Smart Money Tracker',
        short_name: 'Money Tracker',
        description: 'Track your finances smartly with bill management and spendability calculator',
        theme_color: '#1a1a1a',
        background_color: '#ffffff',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        orientation: 'portrait',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          // Same icon reused for maskable - allows adaptive icons on Android
          // In production, create a separate maskable icon with safe zone padding
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        // Never emit service-worker source maps or sourceMappingURL comments
        // into the published bundle.
        sourcemap: false,
        // Remove precache entries from previous deployments so old chunk names
        // are not kept around after a new release becomes active.
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365 // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          },
          {
            urlPattern: /^https:\/\/firebasestorage\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'firebase-storage-cache',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 60 * 24 * 7 // 1 week
              }
            }
          }
        ]
      },
      devOptions: {
        enabled: true
      }
    }),
    // Upload source maps to Sentry in production builds
    process.env.NODE_ENV === 'production' &&
      sentryVitePlugin({
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        authToken: process.env.SENTRY_AUTH_TOKEN,
        // Disable if no auth token provided
        disable: !process.env.SENTRY_AUTH_TOKEN,
        // Don't phone home plugin usage stats; keeps builds hermetic
        telemetry: false,
      }),
    // Must run after the Sentry plugin: it deletes the uploaded .map files
    // and strips sourceMappingURL comments from the published JS/CSS.
    stripSourceMapsFromDist(),
  ].filter(Boolean),
  envDir: '../',
  build: {
    // Generate source maps for Sentry. They are uploaded during the build
    // and then removed from dist by stripSourceMapsFromDist, so the
    // published bundle never contains them.
    sourcemap: true,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name].[hash].v2.js',
        chunkFileNames: 'assets/[name].[hash].v2.js',
        assetFileNames: 'assets/[name].[hash].v2.[ext]',
        manualChunks: {
          // Vendor chunks
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'firebase-vendor': ['firebase/app', 'firebase/auth', 'firebase/firestore'],
          
          // Feature chunks
          'bills': ['./src/pages/Bills.jsx', './src/utils/RecurringBillManager.js'],
          'spendability': ['./src/pages/Spendability.jsx'],
          'transactions': ['./src/pages/Transactions.jsx'],
          'dashboard': ['./src/pages/Dashboard.jsx'],
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
});

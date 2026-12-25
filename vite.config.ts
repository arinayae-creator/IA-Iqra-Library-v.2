import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function copyPublicExcludingAistudio(): Plugin {
  let publicDir = '';
  let outDir = '';
  return {
    name: 'copy-public-excluding-aistudio',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      if (!publicDir || !fs.existsSync(publicDir)) return;
      const copyFiltered = (srcDir: string, destDir: string) => {
        fs.mkdirSync(destDir, { recursive: true });
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
          const srcPath = path.join(srcDir, entry.name);
          const relFromPublic = path.relative(publicDir, srcPath).replace(/\\/g, '/');
          if (relFromPublic === 'assets/aistudio' || relFromPublic.startsWith('assets/aistudio/')) {
            continue;
          }
          const destPath = path.join(destDir, entry.name);
          if (entry.isDirectory()) {
            copyFiltered(srcPath, destPath);
          } else if (entry.isFile() && !fs.existsSync(destPath)) {
            fs.copyFileSync(srcPath, destPath);
          }
        }
      };
      copyFiltered(publicDir, outDir);
    },
  };
}

export default defineConfig(({ command }) => {
  const isBuild = command === 'build';
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isBuild
        ? [
            copyPublicExcludingAistudio(),
            VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'manifest.json',
        includeAssets: [
          'favicon.ico',
          'favicon-32x32.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'push-sw.js',
        ],
        manifest: {
          id: '/',
          name: 'IAB IQRA LIBRARY',
          short_name: 'IAB Library',
          description:
            'ระบบห้องสมุดอัจฉริยะ สืบค้นทรัพยากร ยืม-คืน อีบุ๊ก และบริการสมาชิกออนไลน์ - IAB IQRA LIBRARY',
          theme_color: '#2b52a7',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          lang: 'th',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['/push-sw.js'],
          globPatterns: ['**/*.{ico,png,svg,woff,woff2}'],
          globIgnores: ['**/assets/aistudio/**', '**/pdfjs/**'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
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
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
          ]
        : []),
    ],
    build: {
      copyPublicDir: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 3000,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
              { name: 'vendor-export', test: /node_modules[\\/](xlsx|exceljs|jspdf|html2canvas|canvg|dompurify|fflate|pako)[\\/]/, priority: 25 },
              { name: 'vendor-barcode', test: /node_modules[\\/](@zxing)[\\/]/, priority: 25 },
              { name: 'vendor-charts', test: /node_modules[\\/](chart\.js|@kurkle)[\\/]/, priority: 25 },
              { name: 'vendor-firebase', test: /node_modules[\\/](firebase|@firebase)[\\/]/, priority: 25 },
              { name: 'vendor-supabase', test: /node_modules[\\/](@supabase)[\\/]/, priority: 25 },
              { name: 'vendor-icons', test: /node_modules[\\/](lucide-react)[\\/]/, priority: 20 },
              { name: 'vendor-misc', test: /node_modules[\\/]/, priority: 10 },
              { name: 'app-data', test: /src[\\/]data[\\/]/, priority: 18 },
              { name: 'app-cataloging', test: /src[\\/]components[\\/]CatalogingModulePanel\./, priority: 16 },
              { name: 'app-marc21', test: /src[\\/]components[\\/]Marc21Generator\./, priority: 16 },
              { name: 'app-circulation', test: /src[\\/]components[\\/]CirculationMemberPanel\./, priority: 15 },
              { name: 'app-acquisition', test: /src[\\/]components[\\/]acquisition[\\/]/, priority: 15 },
              { name: 'app-system-admin', test: /src[\\/]components[\\/]SystemAdminPanel\./, priority: 15 },
              { name: 'app-reports', test: /src[\\/]components[\\/]ReportsModulePanel\./, priority: 15 },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname ?? process.cwd(), '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio; disable Chokidar watcher to avoid CPU/memory spikes on large workspaces and builds.
      hmr: false as const,
      ws: false as const,
      watch: null,
    },
  };
});

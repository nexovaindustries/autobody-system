import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

export default defineConfig({
  base: './',
  define: { __VERSION_APP__: JSON.stringify(new Intl.DateTimeFormat('es-PE', { dateStyle: 'short', timeStyle: 'short', hour12: false, timeZone: 'America/Lima' }).format(new Date())) },
  plugins: [
    react(),
    VitePWA({
      // Se actualiza sola en segundo plano; la versión nueva se usa al volver a abrir
      // (no recarga la página: no se pierde una proforma a medio llenar).
      registerType: 'autoUpdate',
      injectRegister: 'script',
      includeAssets: ['favicon-32.png', 'apple-touch-icon.png', 'logo-autobody.png', 'manifest-portal.webmanifest'],
      manifest: {
        id: './',
        name: 'M & T Auto Body — Sistema de Gestión',
        short_name: 'Autobody',
        description: 'Proformas, órdenes de trabajo y seguimiento de vehículos del taller Autobody SAC.',
        lang: 'es-PE',
        start_url: './#/app/dashboard',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#ffffff',
        theme_color: '#0e9be6',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Proformas', short_name: 'Proformas', url: './#/app/cotizaciones', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Órdenes', short_name: 'Órdenes', url: './#/app/ordenes', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Fuentes de Google: no cambian, se guardan un año
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'fuentes', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
          {
            // Datos, sesión y fotos de Supabase: siempre en línea, nunca desde caché
            urlPattern: /^https:\/\/[a-z0-9]+\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@autobody/shared': path.resolve(__dirname, '../shared/src'),
    },
  },
  server: {
    port: 5200,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});

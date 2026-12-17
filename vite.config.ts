import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Installable app (PWA): works offline after the first visit.
// Version shown in the app (status bar and sign-in) so you can see when a new update is live.
const BUILD = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Modern Stationers – Inventory',
        short_name: 'Modern Stationers',
        description: 'Stock, sales and customer accounts – works offline',
        theme_color: '#1E4FA8',
        background_color: '#F4F6F9',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'], navigateFallback: '/index.html', skipWaiting: true, clientsClaim: true, cleanupOutdatedCaches: true },
    }),
  ],
})

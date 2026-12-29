import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  cacheDir: mode === 'storefront' ? 'node_modules/.vite-storefront' : 'node_modules/.vite-dashboard',
  plugins: [
    react(),
    {
      name: 'shopreply-widget-frame-policy',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = (req.url || '/').split('?')[0]
          const widgetSurface = pathname.startsWith('/embed/')
          res.setHeader('Content-Security-Policy', `frame-ancestors ${widgetSurface ? '*' : "'self'"}`)
          if (widgetSurface) res.removeHeader('X-Frame-Options')
          else res.setHeader('X-Frame-Options', 'SAMEORIGIN')
          next()
        })
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        dashboard: 'index.html',
        demo: 'demo.html',
      },
    },
  },
}))

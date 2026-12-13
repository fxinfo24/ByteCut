import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      // Restore Vite's default deny list (replaced lists leak .env) plus .bytecut.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '.bytecut',
        '**/.bytecut/**',
      ],
    },
    proxy: {
      '/api': {
        target: process.env.BYTECUT_API_PROXY_TARGET || 'http://127.0.0.1:8795',
        changeOrigin: false,
      },
    },
  },
})

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss()],
  build: isSsrBuild ? { copyPublicDir: false } : { outDir: 'dist/web' },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
}))

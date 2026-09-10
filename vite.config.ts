import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { questionAdminMiddleware } from './scripts/question-admin-server'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'qface-question-admin',
      configureServer(server) {
        server.middlewares.use(questionAdminMiddleware)
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})

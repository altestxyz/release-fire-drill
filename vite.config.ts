import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In local dev, /api goes to the server started with `npm run dev:api`.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8787' } },
})

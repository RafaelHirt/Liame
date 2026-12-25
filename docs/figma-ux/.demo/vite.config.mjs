import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { allowedHosts: process.env.FIGMA_PREVIEW_HOST ? [process.env.FIGMA_PREVIEW_HOST] : [] },
})

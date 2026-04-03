import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Single-file app is large — raise the warning threshold
    chunkSizeWarningLimit: 1200,
  },
})

// Builds renderer.html into one self-contained file for the National Day
// Calendar app's WebView (see scripts/export-renderer.mjs).
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
export default defineConfig({
  plugins: [viteSingleFile()],
  define: { global: 'globalThis' },
  publicDir: false,
  build: { outDir: 'dist-renderer', rollupOptions: { input: 'renderer.html' } },
})

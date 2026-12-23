import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  server: { port: 5185, strictPort: true },
  build: { rollupOptions: { input: ['index.html', 'about.html'] }, target: 'es2022', chunkSizeWarningLimit: 900 },
});

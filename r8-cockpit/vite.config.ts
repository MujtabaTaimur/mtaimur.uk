import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built straight into the website, which serves it from /r8/.
export default defineConfig({
  plugins: [react()],
  base: '/r8/',
  build: { outDir: '../site/r8', emptyOutDir: true },
  server: { port: 5175 },
});

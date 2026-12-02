import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Lets us write JSX inside normal .js files
export default defineConfig({
  plugins: [react({ include: /\.(js|jsx)$/ })],
  esbuild: { loader: 'jsx', include: /src\/.*\.js$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
  server: {
    // in development, the server (port 8000) answers these addresses
    proxy: { '/api': 'http://localhost:8000', '/ingest': 'http://localhost:8000', '/detect': 'http://localhost:8000' },
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const BACKEND_TARGET = 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/agents': { target: BACKEND_TARGET, changeOrigin: true },
      '/city': { target: BACKEND_TARGET, changeOrigin: true },
      '/route': { target: BACKEND_TARGET, changeOrigin: true },
      '/close': { target: BACKEND_TARGET, changeOrigin: true },
      '/open': { target: BACKEND_TARGET, changeOrigin: true },
      '/traffic': { target: BACKEND_TARGET, changeOrigin: true },
      '/power': { target: BACKEND_TARGET, changeOrigin: true },
      '/reset': { target: BACKEND_TARGET, changeOrigin: true },
      '/decision': { target: BACKEND_TARGET, changeOrigin: true },
      '/ws': {
        target: BACKEND_TARGET,
        ws: true,
        changeOrigin: true,
      },
    },
  },
});

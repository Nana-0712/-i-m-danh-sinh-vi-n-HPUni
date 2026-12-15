import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        // Trang chính + trang chuyển dữ liệu Firebase (migrate.html, chỉ admin gốc dùng được)
        input: {
          main: path.resolve(__dirname, 'index.html'),
          migrate: path.resolve(__dirname, 'migrate.html'),
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify, file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      // Chuyen tiep cac request nhan dien khuon mat (Python FastAPI backend)
      // sang Face Server chay tai cong 8787 (backend/app/main.py).
      proxy: {
        '/api': {
          target: `http://localhost:${process.env.FACE_SERVER_PORT || 8787}`,
          changeOrigin: true,
        },
        '/uploads': {
          target: `http://localhost:${process.env.FACE_SERVER_PORT || 8787}`,
          changeOrigin: true,
        },
      },
    },
  };
});

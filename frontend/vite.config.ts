import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Vite 配置。dev 时跑 `npm run dev` 会读这个文件。
export default defineConfig({
  plugins: [react()],
  server: {
    // 开发时前端在 5173，后端 Python 在 8080。
    // 配 proxy：浏览器请求 /api/* → Vite 转发给 8080，避免跨域(CORS)。
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/health': 'http://localhost:8080',
      '/ready': 'http://localhost:8080',
    },
  },
})

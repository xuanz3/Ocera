import { translationPlugin } from './localize.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [translationPlugin, react()],
  build: {
    rollupOptions: {
      input: { app: 'index.html', download: 'download/index.html' },
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/prosemirror-') || id.includes('/node_modules/orderedmap/'))
            return 'editor'
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
        },
      },
    },
  },
})

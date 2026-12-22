import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Two pages: the new home at / and the old board at /classic/.
    rolldownOptions: {
      input: {
        home: fileURLToPath(new URL('./index.html', import.meta.url)),
        classic: fileURLToPath(new URL('./classic/index.html', import.meta.url)),
      },
    },
  },
  test: {
    // The agent package (agent/) has its own vitest run: `npm run agent:test`.
    exclude: [...configDefaults.exclude, 'agent/**'],
  },
  // This machine only: the dev server and the preview hold a live board, and
  // neither has a login. Nothing on the network can reach them.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1' },
})

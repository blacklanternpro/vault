import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // The agent package (agent/) has its own vitest run: `npm run agent:test`.
    exclude: [...configDefaults.exclude, 'agent/**'],
  },
  // This machine only: the dev server and the preview hold a live board, and
  // neither has a login. Nothing on the network can reach them.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1' },
})

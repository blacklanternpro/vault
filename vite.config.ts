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
  server: {
    // Bind on all interfaces (not just localhost) so the dev server is
    // reachable from outside the container/VM, e.g. via Cloud Agent port
    // forwarding.
    host: true,
    port: 5173,
    strictPort: true,
  },
})

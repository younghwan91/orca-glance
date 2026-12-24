import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const dist = fileURLToPath(new URL('./dist', import.meta.url))
const git = fileURLToPath(new URL('../.git', import.meta.url))

export default defineConfig({
  server: {
    host: true,
    port: 5174,
    // Vite serves any file under plugin/, and a packed build holds the bridge token.
    // Setting `deny` replaces Vite's own list, so its entries are repeated here.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '*.ehpk', `${dist}/**`, `${git}/**`] },
  },
  build: { target: 'esnext' },
})

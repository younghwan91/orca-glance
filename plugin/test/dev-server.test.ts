// The dev server listens on every interface: files that can hold the bridge token must not be served.
import { it, expect, afterEach } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'

const root = fileURLToPath(new URL('..', import.meta.url))
const name = `deny-test-${process.pid}`
const hadDist = existsSync(`${root}dist`)
const files = [`${name}.ehpk`, `dist/${name}.js`]
let server: ViteDevServer | undefined

afterEach(async () => {
  await server?.close()
  for (const f of files) rmSync(root + f, { force: true })
  if (!hadDist) rmSync(`${root}dist`, { recursive: true, force: true })
})

it('does not serve packed builds', async () => {
  mkdirSync(`${root}dist`, { recursive: true })
  for (const f of files) writeFileSync(root + f, 'export const t = "BAKED"')
  server = await createServer({ root, configFile: `${root}vite.config.ts`, logLevel: 'silent', optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } })
  await server.listen()
  const base = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`
  expect((await fetch(`${base}/src/api.ts`)).status).toBe(200)
  for (const f of files) {
    for (const path of [`/${f}`, `/${f}?raw`, `/${f}?import&raw`, `/${f}?url`, `/@fs${root}${f}`]) {
      const r = await fetch(base + path)
      expect(await r.text(), path).not.toContain('BAKED')
    }
  }
}, 30_000)

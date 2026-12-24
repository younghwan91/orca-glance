// Build and package the plugin for your own bridge, already connected:
//   npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net
// The bridge token from ~/.config/orca-glance/config.json is built in, so the
// .ehpk is yours alone: don't share it. Rebuild after rotating the token.
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { manifestFor, buildEnv } from './manifest.mjs'

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const origin = arg('--origin') ?? process.env.BRIDGE_ORIGIN
if (!origin) { console.error('usage: npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net [--config <path>]'); process.exit(1) }
const configPath = arg('--config') ?? process.env.ORCA_GLANCE_CONFIG
  ?? join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'orca-glance', 'config.json')

const app = JSON.parse(readFileSync('app.json', 'utf8'))
let configText = ''
try { configText = readFileSync(configPath, 'utf8') } catch { /* buildEnv says what to do */ }
let env
try { env = buildEnv(origin, configText) } catch (e) { console.error(e.message); process.exit(1) }
// The build holds the token, so it goes to a private temp folder that is removed: only the .ehpk keeps it.
const work = mkdtempSync(join(tmpdir(), 'orca-glance-'))
try {
  const manifest = join(work, 'app.json')
  const out = join(work, 'dist')
  writeFileSync(manifest, JSON.stringify(manifestFor(app, origin), null, 2))
  execFileSync('npm', ['run', 'build', '--', '--outDir', out], { stdio: 'inherit', env: { ...process.env, ...env } })
  execFileSync('npx', ['evenhub', 'pack', manifest, out, '-o', 'orca-glance.ehpk'], { stdio: 'inherit' })
  chmodSync('orca-glance.ehpk', 0o600)
} finally {
  rmSync(work, { recursive: true, force: true })
}
console.log('wrote orca-glance.ehpk (bridge token built in: keep it to yourself)')

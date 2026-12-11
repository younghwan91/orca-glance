// Build and package the plugin for your own bridge:
//   npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { manifestFor } from './manifest.mjs'

const i = process.argv.indexOf('--origin')
const origin = i > 0 ? process.argv[i + 1] : process.env.BRIDGE_ORIGIN
if (!origin) { console.error('usage: npm run pack -- --origin https://<host>.<tailnet>.ts.net'); process.exit(1) }

const app = JSON.parse(readFileSync('app.json', 'utf8'))
const manifest = join(mkdtempSync(join(tmpdir(), 'orca-glance-')), 'app.json')
writeFileSync(manifest, JSON.stringify(manifestFor(app, origin), null, 2))
execFileSync('npm', ['run', 'build'], { stdio: 'inherit' })
execFileSync('npx', ['evenhub', 'pack', manifest, 'dist', '-o', 'orca-glance.ehpk'], { stdio: 'inherit' })
console.log('wrote orca-glance.ehpk')

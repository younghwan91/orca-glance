// Live check against the running bridge and Orca.
//   node bridge/scripts/smoke.mjs                      -> GET /status must answer
//   node bridge/scripts/smoke.mjs --answer <sessionId>  -> answer the pending single-choice question
//                                                         with its first option, wait until it leaves waiting
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const cfgPath = process.env.ORCA_GLANCE_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'orca-glance', 'config.json')
const fail = msg => { console.error('FAIL', msg); process.exit(1) }
const readConfig = () => { try { return JSON.parse(readFileSync(cfgPath, 'utf8')) } catch { return fail(`cannot read ${cfgPath}: start the bridge once to create it`) } }
const { token, port } = readConfig()
const base = process.env.ORCA_GLANCE_URL || `http://127.0.0.1:${port || 8765}`
const api = async (path, init = {}) => {
  const r = await fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
    .catch(() => fail(`no answer from ${base}: is the bridge running?`))
  return { status: r.status, body: await r.json() }
}

const s = await api('/status')
if (s.status !== 200 || !s.body.counts) fail(`/status ${s.status} ${JSON.stringify(s.body)}`)
console.log('status ok', JSON.stringify(s.body.counts))

const i = process.argv.indexOf('--answer')
if (i > 0) {
  const id = process.argv[i + 1]
  const it = await api(`/items/${encodeURIComponent(id)}`)
  const p = it.body.prompt
  if (!p || p.kind !== 'question' || p.readOnly) fail(`no answerable question on ${id}: ${JSON.stringify(it.body).slice(0, 200)}`)
  const opt = p.options.find(o => !o.phoneOnly)
  const a = await api(`/items/${encodeURIComponent(id)}/answer`, { method: 'POST', body: JSON.stringify({ itemId: p.itemId, revision: p.revision, optionId: opt.id }) })
  if (a.status !== 200) fail(`answer ${a.status} ${JSON.stringify(a.body)}`)
  console.log(`answered ${p.kind} with "${opt.label}"`)
  const until = Date.now() + 60_000
  for (;;) {
    const now = await api(`/items/${encodeURIComponent(id)}`)
    if (now.status !== 200) fail(`/items ${now.status} ${JSON.stringify(now.body)}`)
    if (!now.body.prompt || now.body.prompt.itemId !== p.itemId) break
    if (Date.now() > until) fail('prompt still pending after 60 s')
    await new Promise(r => setTimeout(r, 2000))
  }
  console.log('prompt resolved')
}

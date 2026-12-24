import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findSecrets } from './secret-check.mjs'

test('scans files with non-ASCII names', t => {
  const dir = mkdtempSync(join(tmpdir(), 'og-secret-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', dir])
  writeFileSync(join(dir, '메모.md'), 'https://box.' + 'cat-fish.ts.net\n')
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./secret-check.mjs', import.meta.url))], { cwd: dir, encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /메모\.md:1/)
})

test('flags tailnet hostnames', () => {
  const hits = findSecrets('a.txt', 'url = https://simnode.' + 'tail' + '1234ab.ts.net/status\n')
  assert.equal(hits.length, 1)
  assert.match(hits[0], /a\.txt:1/)
})

test('flags 64-hex tokens', () => {
  const hits = findSecrets('b.txt', 'x\ntoken: ' + 'ab'.repeat(32) + '\n')
  assert.equal(hits.length, 1)
  assert.match(hits[0], /b\.txt:2/)
})

test('allows the placeholder origin', () => {
  assert.deepEqual(findSecrets('c.txt', 'https://YOUR-HOST.YOUR-TAILNET.ts.net'), [])
})

test('flags a bare tailnet name, tailnet IPv6 and a token after an underscore', () => {
  assert.equal(findSecrets('j.txt', 'tailnet: tail' + '12ab34.ts.net').length, 1)
  assert.equal(findSecrets('k.txt', 'http://[fd7a:115c:' + 'a1e0::1]:5174').length, 1)
  assert.equal(findSecrets('l.txt', 'token_' + 'ab'.repeat(32)).length, 1)
  assert.deepEqual(findSecrets('m.txt', 'ab'.repeat(64)), []) // a 128-hex digest is not a token
})

test('flags word-style tailnet names', () => {
  assert.equal(findSecrets('d.txt', 'https://box.' + 'cat-fish.ts.net').length, 1)
})

test('flags tailnet and private IPs but not loopback', () => {
  assert.equal(findSecrets('e.txt', 'http://100.' + '88.34.6:5174').length, 1)
  assert.equal(findSecrets('f.txt', 'http://192.' + '168.45.5').length, 1)
  assert.equal(findSecrets('g.txt', 'http://10.' + '1.2.3').length, 1)
  assert.equal(findSecrets('i.txt', 'http://172.' + '20.1.2').length, 1)
  assert.deepEqual(findSecrets('h.txt', 'http://127.0.0.1:8765'), [])
})

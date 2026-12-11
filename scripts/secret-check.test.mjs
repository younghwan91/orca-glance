import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findSecrets } from './secret-check.mjs'

test('flags tailnet hostnames', () => {
  const hits = findSecrets('a.txt', 'url = https://simnode.' + 'tail1234ab.ts.net/status\n')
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

test('flags word-style tailnet names', () => {
  assert.equal(findSecrets('d.txt', 'https://box.' + 'cat-fish.ts.net').length, 1)
})

test('flags tailnet and private IPs but not loopback', () => {
  assert.equal(findSecrets('e.txt', 'http://100.' + '88.34.6:5174').length, 1)
  assert.equal(findSecrets('f.txt', 'http://192.' + '168.45.5').length, 1)
  assert.equal(findSecrets('g.txt', 'http://10.' + '1.2.3').length, 1)
  assert.deepEqual(findSecrets('h.txt', 'http://127.0.0.1:8765'), [])
})

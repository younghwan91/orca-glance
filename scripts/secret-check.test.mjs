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

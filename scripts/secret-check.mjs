// Fails when a tracked file contains a tailnet hostname or a 64-hex token.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PATTERNS = [/[a-z0-9-]+\.tail[0-9a-f]+\.ts\.net/, /\b[0-9a-f]{64}\b/]
const SKIP = new Set(['package-lock.json'])

export function findSecrets(file, text) {
  const hits = []
  text.split('\n').forEach((line, i) => {
    if (PATTERNS.some(p => p.test(line))) hits.push(`${file}:${i + 1}`)
  })
  return hits
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' })
    .split('\n').filter(f => f && !SKIP.has(f.split('/').pop()))
  const hits = files.flatMap(f => {
    let text
    try { text = readFileSync(f, 'utf8') } catch { return [] }
    return findSecrets(f, text)
  })
  if (hits.length) {
    console.error('Possible secret or private host in:\n  ' + hits.join('\n  '))
    process.exit(1)
  }
}

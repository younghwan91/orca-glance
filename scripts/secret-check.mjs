// Fails when a tracked or new unignored file contains a tailnet hostname, a tailnet or private IP, or a 64-hex token.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PLACEHOLDER = /YOUR-HOST\.YOUR-TAILNET\.ts\.net/gi
const PATTERNS = [
  /[a-z0-9-]+\.[a-z0-9-]+\.ts\.net/i, // tailnet hostnames
  /\btail[0-9a-f]{4,}\.ts\.net/i, // default tailnet name without a host
  /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/, // bearer-token-like hex, also after _
  /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/, // tailnet IPs (100.64/10)
  /\bfd7a:115c:a1e0:/i, // tailnet IPv6
  /\b(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/, // RFC1918
]
const SKIP = new Set(['package-lock.json'])

export function findSecrets(file, text) {
  const hits = []
  text.split('\n').forEach((line, i) => {
    const l = line.replace(PLACEHOLDER, '')
    if (PATTERNS.some(p => p.test(l))) hits.push(`${file}:${i + 1}`)
  })
  return hits
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { encoding: 'utf8' })
    .split('\0').filter(f => f && !SKIP.has(f.split('/').pop()))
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

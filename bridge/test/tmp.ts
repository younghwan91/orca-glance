import { afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })

/** A temp folder that is removed after the test. */
export function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'og-'))
  made.push(d)
  return d
}

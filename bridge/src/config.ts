import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export type Config = { token: string; port: number; allowedOrigins: string[] }

export const DEFAULT_PORT = 8765
export const defaultConfigPath = () =>
  process.env.ORCA_GLANCE_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'orca-glance', 'config.json')

/** Reads the config, creating it with a fresh token (mode 0600) on first run. */
export function loadConfig(path = defaultConfigPath()): Config & { created: boolean } {
  if (existsSync(path)) {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof raw.token !== 'string' || raw.token.length < 32) throw new Error(`config ${path}: token missing or too short`)
    // Ignoring a mistyped list would silently allow every origin.
    if (raw.allowedOrigins !== undefined && !(Array.isArray(raw.allowedOrigins) && raw.allowedOrigins.every((o: unknown) => typeof o === 'string'))) {
      throw new Error(`config ${path}: allowedOrigins must be a list of strings`)
    }
    return {
      token: raw.token,
      port: Number(raw.port) || DEFAULT_PORT,
      allowedOrigins: raw.allowedOrigins ?? [],
      created: false,
    }
  }
  const cfg: Config = { token: randomBytes(32).toString('hex'), port: DEFAULT_PORT, allowedOrigins: [] }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
  chmodSync(path, 0o600)
  return { ...cfg, created: true }
}

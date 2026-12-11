/** Returns a copy of app.json whose network whitelist is the user's own bridge origin. */
export function manifestFor(app, origin) {
  const url = new URL(origin)
  if (url.protocol !== 'https:') throw new Error('bridge origin must be https (tailscale serve gives you one)')
  const m = structuredClone(app)
  for (const p of m.permissions ?? []) if (p.name === 'network') p.whitelist = [url.origin]
  return m
}

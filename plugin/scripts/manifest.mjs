function bridgeUrl(origin) {
  let url
  try { url = new URL(origin) } catch { /* reported below */ }
  if (url?.protocol !== 'https:') throw new Error('bridge origin must be an https:// address (tailscale serve prints yours)')
  if (/^your-host\./i.test(url.hostname)) throw new Error('replace YOUR-HOST.YOUR-TAILNET with your own address (tailscale serve prints it)')
  return url
}

/** Returns a copy of app.json whose network whitelist is the user's own bridge origin. */
export function manifestFor(app, origin) {
  const url = bridgeUrl(origin)
  const m = structuredClone(app)
  for (const p of m.permissions ?? []) if (p.name === 'network') p.whitelist = [url.origin]
  return m
}

/** Build-time env so the plugin starts connected: no typing on the phone. */
export function buildEnv(origin, configText) {
  const url = bridgeUrl(origin)
  let token
  try { token = JSON.parse(configText).token } catch { /* reported below */ }
  if (typeof token !== 'string' || token.length < 32) throw new Error('no bridge token found: run the bridge once to create ~/.config/orca-glance/config.json')
  return { VITE_BRIDGE_ORIGIN: url.origin, VITE_BRIDGE_TOKEN: token }
}

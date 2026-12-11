export function manifestFor<T extends { permissions?: { name: string; whitelist?: string[] }[] }>(app: T, origin: string): T
export function buildEnv(origin: string, configText: string): { VITE_BRIDGE_ORIGIN: string; VITE_BRIDGE_TOKEN: string }

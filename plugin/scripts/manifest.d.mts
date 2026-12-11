export function manifestFor<T extends { permissions?: { name: string; whitelist?: string[] }[] }>(app: T, origin: string): T

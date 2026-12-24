import { loadConfig, defaultConfigPath } from './config.js'
import { OrcaRpc, readRuntime } from './orca-rpc.js'
import { createServer } from './server.js'

const path = defaultConfigPath()
const die = (message: string): never => { console.error(message); process.exit(1) }
let config: ReturnType<typeof loadConfig>
try { config = loadConfig(path) } catch (e) { config = die((e as Error).message) }
if (config.created) {
  // The token goes to an interactive terminal only, never to a service log.
  console.log(process.stdout.isTTY ? `Created ${path}\norca-glance token: ${config.token}` : `Created ${path} (token inside)`)
}
try { readRuntime() } catch (e) { console.warn(`Orca not found yet: ${(e as Error).message}`) }
const server = createServer({ rpc: new OrcaRpc(), config })
server.on('error', (e: NodeJS.ErrnoException) =>
  die(e.code === 'EADDRINUSE' ? `port ${config.port} is in use: is another bridge running? ("port" in ${path} changes it)` : `bridge: ${e.message}`))
server.listen(config.port, '127.0.0.1', () => {
  console.log(`orca-glance bridge on http://127.0.0.1:${config.port}`)
})

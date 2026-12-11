import { loadConfig, defaultConfigPath } from './config.js'
import { OrcaRpc } from './orca-rpc.js'
import { createServer } from './server.js'

const path = defaultConfigPath()
const config = loadConfig(path)
if (config.created) {
  // The token goes to an interactive terminal only, never to a service log.
  console.log(process.stdout.isTTY ? `Created ${path}\norca-glance token: ${config.token}` : `Created ${path} (token inside)`)
}
createServer({ rpc: new OrcaRpc(), config }).listen(config.port, '127.0.0.1', () => {
  console.log(`orca-glance bridge on http://127.0.0.1:${config.port}`)
})

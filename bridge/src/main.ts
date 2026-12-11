import { loadConfig, defaultConfigPath } from './config.js'
import { OrcaRpc } from './orca-rpc.js'
import { createServer } from './server.js'

const path = defaultConfigPath()
const config = loadConfig(path)
if (config.created) {
  // Printed once, on first run only, so the user can paste it into the phone page.
  console.log(`Created ${path}\norca-glance token: ${config.token}`)
}
createServer({ rpc: new OrcaRpc(), config }).listen(config.port, '127.0.0.1', () => {
  console.log(`orca-glance bridge on http://127.0.0.1:${config.port}`)
})

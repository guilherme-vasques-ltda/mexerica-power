// Entry of the page's server: `bun run src/mexerica/web-server/index.ts`. It takes nothing from the
// backend's configuration or database.
import { webServerConfig } from '@/config/web'
import { bool } from '@/config/env'

import { createWebApp } from './app'

// Off unless the person who runs the server asks for it.
if (!bool('MEXERICA_WEB', false)) {
  console.error('The web client is off. Set MEXERICA_WEB=true to start it.')
  process.exit(1)
}
const config = webServerConfig()
const app = createWebApp(config)
const server = Bun.serve({ port: config.port, fetch: (request, self) => app.fetch(request, self) })

console.log(`Mexerica web: port ${String(server.port)}`)

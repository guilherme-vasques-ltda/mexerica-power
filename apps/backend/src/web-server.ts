// Entry of the web client's page server (mexerica/web-server): `bun run src/web-server.ts`. It takes
// nothing from the backend's configuration or database.
import { bool } from '@/config/env'
import { webServerConfig } from '@/config/web'
import { createWebApp } from '@/mexerica/web-server/app'
import declared from '@/routes/route-access.json'

// Off unless the person who runs the server asks for it.
if (!bool('MEXERICA_WEB', false)) {
  console.error('The web client is off. Set MEXERICA_WEB=true to start it.')
  process.exit(1)
}
const config = webServerConfig()
// Every route of the API: one the page's list does not name wins over a listed one that fits it.
const app = createWebApp(config, Object.keys(declared))
const server = Bun.serve({ port: config.port, fetch: (request, self) => app.fetch(request, self) })

console.log(`Mexerica web: port ${String(server.port)}`)

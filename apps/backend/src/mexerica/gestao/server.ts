// Starts the management area's private entry on its own port, only when the server turns it on.
import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { createGestaoApp } from './app'

export function startGestaoServer(listen: { hostname?: string; idleTimeout?: number }) {
  const settings = config.mexericaGestao

  if (!settings.enabled) return
  const app = createGestaoApp({ settings: () => config.mexericaGestao.access })
  const server = Bun.serve({
    hostname: listen.hostname,
    idleTimeout: listen.idleTimeout,
    port: settings.port,
    fetch: (req) => app.fetch(req),
  })

  logEvent('info', 'gestao.server.listening', {
    port: settings.port,
    access_configured: settings.access !== null,
  })

  return server
}

// Starts the management area's private entry on its own port and its own address, only when the
// server turns it on. The address is a name of a network only the tunnel shares with the backend,
// so nothing else in the stack (the runtime that runs agents included) can reach the port.
import { config } from '@/config'
import { logError, logEvent } from '@/lib/observability'

import { moderationOperator, setModerationListener } from '../moderation/readiness'
import { publicationReviewEnabled } from '../publication-review/names'

import { createGestaoApp } from './app'

export function startGestaoServer(listen: { idleTimeout?: number } = {}) {
  const settings = config.mexericaGestao

  if (!settings.enabled) return
  if (config.mexericaModeration.privateMode && !moderationOperator()) return
  if (!settings.listenHost || !settings.entry) {
    // On but not ready: no address of its own, or no valid origin and channel key.
    logEvent('error', 'gestao.server.not_started', {
      reason: settings.listenHost ? 'origin-or-key-missing' : 'listen-host-missing',
    })

    return
  }
  if (settings.entry && config.webauthn.origins.includes(settings.entry.origin)) {
    // A passkey answer made for the panel must never count for the app, nor the other way round.
    logEvent('error', 'gestao.server.not_started', { reason: 'origin-shared-with-app-passkeys' })

    return
  }
  const { app } = createGestaoApp({
    settings: () => config.mexericaGestao.entry,
    moderationOperator,
    publicationReview: publicationReviewEnabled,
  })

  try {
    const server = Bun.serve({
      hostname: settings.listenHost,
      idleTimeout: listen.idleTimeout,
      port: settings.port,
      fetch: (req) => app.fetch(req),
    })

    logEvent('info', 'gestao.server.listening', { port: server.port })
    setModerationListener(Boolean(config.mexericaModeration.operator))

    return server
  } catch (error) {
    // The rest of the server keeps running: the management area just stays closed.
    logError('gestao.server.not_started', error)
  }
}

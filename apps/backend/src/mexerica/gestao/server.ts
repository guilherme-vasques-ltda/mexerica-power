// Starts the management area's private entry on its own port and its own address, only when the
// server turns it on. The address is a name of a network only the tunnel shares with the backend,
// so nothing else in the stack (the runtime that runs agents included) can reach the port.
import { config } from '@/config'
import { logError, logEvent } from '@/lib/observability'

import {
  moderationOperator,
  publicationReviewReady,
  setModerationListener,
} from '../moderation/readiness'
import { publicationReviewEnabled } from '../publication-review/names'
import { startSupportRetention } from '../support-chat/retention'

import { createGestaoApp } from './app'
import { reclaimServerDeps } from './stock-reclaim-confirmation'

export function startGestaoServer(listen: { idleTimeout?: number } = {}) {
  const settings = config.mexericaGestao
  const checksReview = publicationReviewEnabled()
  const reviewUnavailable = (reason: string) => {
    if (checksReview) logEvent('error', 'publication_review.unavailable', { reason })
  }

  if (!settings.enabled) return reviewUnavailable('management-disabled')
  if (config.mexericaModeration.privateMode && !moderationOperator())
    return reviewUnavailable('designated-operator-missing')
  if (!settings.listenHost || !settings.entry) {
    // On but not ready: no address of its own, or no valid origin and channel key.
    logEvent('error', 'gestao.server.not_started', {
      reason: settings.listenHost ? 'origin-or-key-missing' : 'listen-host-missing',
    })
    reviewUnavailable('management-not-configured')

    return
  }
  if (settings.entry && config.webauthn.origins.includes(settings.entry.origin)) {
    // A passkey answer made for the panel must never count for the app, nor the other way round.
    logEvent('error', 'gestao.server.not_started', { reason: 'origin-shared-with-app-passkeys' })
    reviewUnavailable('management-origin-invalid')

    return
  }
  const { app } = createGestaoApp({
    settings: () => config.mexericaGestao.entry,
    peopleEnabled: () => settings.peopleEnabled,
    pagesEnabled: () => settings.pagesEnabled && Boolean(config.mexericaPages),
    moderationOperator,
    publicationReview: publicationReviewEnabled,
    data: { stock: reclaimServerDeps() },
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
    if (checksReview)
      void publicationReviewReady()
        .then((ready) => {
          if (!ready) reviewUnavailable('operator-grant-or-passkey-missing')
        })
        .catch(() => reviewUnavailable('operator-check-failed'))

    const stopSupportRetention = startSupportRetention()

    return {
      hostname: server.hostname,
      port: server.port,
      stop: (force?: boolean) => {
        stopSupportRetention()

        return server.stop(force)
      },
    }
  } catch (error) {
    // The rest of the server keeps running: the management area just stays closed.
    logError('gestao.server.not_started', error)
    reviewUnavailable('management-not-listening')
  }
}

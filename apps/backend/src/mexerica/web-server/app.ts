// The page's own server: the built files, and `/api` passed on to the backend.
import { passedBy } from './allowed'
import { createApi } from './api'
import { visitorOf } from './client-ip'
import { refusal } from './headers'
import { createSessions } from './sessions'
import { pageFiles } from './static'
import { createStore, StoreUnavailable } from './store'

import type { WebServerConfig } from '@/config/web'

const RETRY_MS = 30_000

export function createWebApp(config: WebServerConfig, routes: string[]) {
  const files = pageFiles(config.files, config)
  const store = createStore(config.redisUrl, config.secret)
  const sessions = createSessions(store, config.apiUrl)
  const api = createApi({ config, sessions, store, isPassed: passedBy(routes) })
  const retry = setInterval(() => {
    void sessions.retryPending().catch(() => {})
  }, RETRY_MS)

  return {
    async fetch(request: Request, server?: Bun.Server<unknown>): Promise<Response> {
      const url = new URL(request.url)

      if (url.pathname !== '/api' && !url.pathname.startsWith('/api/'))
        return files(request, url.pathname)
      // An answer arriving piece by piece may be silent for longer than the server waits.
      server?.timeout(request, 0)
      try {
        const peer = server?.requestIP(request)?.address

        return await api(request, url, visitorOf(request.headers, peer, config.clientIpSource))
      } catch (error) {
        if (error instanceof StoreUnavailable)
          return refusal(503, 'try_again', 'Try again in a moment', { 'retry-after': '5' })
        console.error(`web: request failed (${error instanceof Error ? error.name : 'unknown'})`)

        return refusal(500, 'internal_error', 'Try again in a moment')
      }
    },
    close() {
      clearInterval(retry)
      store.close()
    },
  }
}

// The page's own server: the built files, and `/api` passed on to the backend.
import { refusal } from './headers'
import { pageFiles } from './static'

import type { WebServerConfig } from '@/config/web'

export function createWebApp(config: WebServerConfig) {
  const files = pageFiles(config.files)

  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)

    if (pathname === '/api' || pathname.startsWith('/api/'))
      return refusal(404, 'not_found', 'Not found')

    return files(request, pathname)
  }
}

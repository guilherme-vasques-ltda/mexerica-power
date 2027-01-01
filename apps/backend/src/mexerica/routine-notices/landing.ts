import { Hono } from 'hono'

import { config } from '@/config'

import { appLink } from '../app-link'
import { browserCopy } from '../browser-brand'
import { openAppPage } from '../open-app-page'
import { WEB_APP_URL } from '../product-urls'

const conversationPath = (teamId: string, sessionId: string) =>
  `/teams/${teamId}/agent/${encodeURIComponent(sessionId)}`

/** Mail readers drop `mexerica://` links, so the message carries this page, which opens the app. */
export const conversationPageUrl = (teamId: string, sessionId: string) =>
  `${config.auth.publicBaseUrl}/open${conversationPath(teamId, sessionId)}`

export const conversationLandingRoutes = new Hono()

/** Public and blind: it repeats the address it was given and never says if the chat exists. */
conversationLandingRoutes.get(
  '/teams/:teamId{[a-f0-9]{24}}/agent/:sessionId{[A-Za-z0-9][A-Za-z0-9_-]{0,127}}',
  (c) => {
    const path = conversationPath(c.req.param('teamId'), c.req.param('sessionId'))
    // The phones read `url`; the Desktop, which may belong to another server, reads `path`.
    const target = new URLSearchParams({ url: `${WEB_APP_URL}${path}`, path })

    return c.html(openAppPage({ ...browserCopy.conversation, url: `${appLink('open')}?${target}` }))
  },
)

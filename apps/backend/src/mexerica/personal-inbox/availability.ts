import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { callbackUri } from '../google-calendar/availability'
import { sealAvailable } from '../google-calendar/seal'

import { teamHasInbox } from './pilot'
import { providerOf } from './providers'

import type { InboxProvider, InboxSource } from './types'

export const INBOX_CALLBACK_PATH = '/mexerica/personal-inbox/oauth/callback'

export const inboxCallbackUri = () => callbackUri(INBOX_CALLBACK_PATH)

/** Whether this server can offer it at all, to whichever teams have it. */
export function inboxConfigured(): boolean {
  return config.mexericaPersonalInbox.enabled && sealAvailable() && inboxCallbackUri() !== null
}

export const inboxAvailable = (teamId: string) => inboxConfigured() && teamHasInbox(teamId)

export function configuredProvider(source: InboxSource): InboxProvider | null {
  const provider = providerOf(source)

  return provider && inboxConfigured() && provider.available() ? provider : null
}

/** The source, when people of this team may connect and read it now. */
export const availableProvider = (source: InboxSource, teamId: string) =>
  teamHasInbox(teamId) ? configuredProvider(source) : null

export const inboxUnavailable = () =>
  new AppError(404, 'personal_inbox_unavailable', 'This source is not available on this server')

export function requireProvider(source: InboxSource, teamId: string): InboxProvider {
  const provider = availableProvider(source, teamId)

  if (!provider) throw inboxUnavailable()

  return provider
}

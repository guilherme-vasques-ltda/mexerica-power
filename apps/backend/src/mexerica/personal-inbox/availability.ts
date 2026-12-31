import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { callbackUri } from '../google-calendar/availability'
import { sealAvailable } from '../google-calendar/seal'

import { providerOf } from './providers'

import type { InboxProvider, InboxSource } from './types'

export const INBOX_CALLBACK_PATH = '/mexerica/personal-inbox/oauth/callback'

export const inboxCallbackUri = () => callbackUri(INBOX_CALLBACK_PATH)

export function inboxAvailable(): boolean {
  return config.mexericaPersonalInbox.enabled && sealAvailable() && inboxCallbackUri() !== null
}

/** The source, when people on this server may connect and read it now. */
export function availableProvider(source: InboxSource): InboxProvider | null {
  const provider = providerOf(source)

  return provider && inboxAvailable() && provider.available() ? provider : null
}

export const inboxUnavailable = () =>
  new AppError(404, 'personal_inbox_unavailable', 'This source is not available on this server')

export function requireProvider(source: InboxSource): InboxProvider {
  const provider = availableProvider(source)

  if (!provider) throw inboxUnavailable()

  return provider
}

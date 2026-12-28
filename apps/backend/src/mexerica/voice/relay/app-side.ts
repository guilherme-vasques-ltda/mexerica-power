import { AppError } from '@/lib/errors'

import type { Sent, VoiceCall } from './chat'
import type { Dispatch } from '@/mexerica/chat-settings/outcome'

/** The names of what a Bot may use, and of what its owner could give it and did not. */
export type Connected = {
  connections: string[]
  missing: string[]
  /** The Mexerica Plugins could not be read, so either list may lack some. */
  pluginsUnread?: true
}

/**
 * What a call uses of the app's own routes. The server hands it over where it puts its routes
 * together (index-app.ts), so this area imports none of them.
 */
export type VoiceApp = {
  /** One of the app's routes, called with the headers given. */
  dispatch: Dispatch
  /** What the person said, sent as a message they typed; null when the chat did not take it. */
  send: (call: VoiceCall, text: string) => Promise<Sent | null>
  connected: (call: VoiceCall, teamId: string) => Promise<Connected>
}

let app: VoiceApp | undefined

export const setVoiceApp = (given: VoiceApp) => {
  app = given
}

export function voiceApp(): VoiceApp {
  if (!app) throw new AppError(503, 'voice_relay_unready', 'The server is starting')

  return app
}

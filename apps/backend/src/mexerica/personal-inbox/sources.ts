// Where each source of this server is registered.
import { registerInboxProvider } from './providers'
import { slackInboxProvider } from './slack/provider'

registerInboxProvider(slackInboxProvider)

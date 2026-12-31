// Where each source of this server is registered.
import { asanaProvider } from './asana/provider'
import { registerInboxProvider } from './providers'
import { slackInboxProvider } from './slack/provider'

registerInboxProvider(slackInboxProvider)
registerInboxProvider(asanaProvider)

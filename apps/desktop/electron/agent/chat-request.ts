// What every chat POST from this app carries, whether its answer is read as a stream
// (chat-attempt.ts) or the message was kept while offline (mexerica/offline-delivery.ts).
import { DESKTOP_UI_CATALOG } from '../../shared/mexerica/chat-ui-catalog.ts'
import { DECISION_UI } from '../../shared/mexerica/project-decisions.ts'
import { FOLLOW_UP_UI } from '../../shared/mexerica/mail-follow-ups'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version'
import { readDeviceIdentity } from '../main/device-identity.ts'

import type { SignedIn } from '../account-request.ts'

export const chatHeaders = (account: SignedIn): Record<string, string> => ({
  'content-type': 'application/json',
  authorization: `Bearer ${account.token}`,
  accept: 'text/event-stream',
  'accept-encoding': 'identity',
  [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
  'x-mexerica-device-id': readDeviceIdentity().deviceId,
  'x-nuphos-device-id': readDeviceIdentity().deviceId,
})

// Sent as `clientCapabilities`. A busy session queues the message on the server (202); a refusal
// mid-start puts it back at the head of that queue (message_queued).
export const CLIENT_CAPABILITIES = {
  localTools: true,
  serverQueue: true,
  actionUndo: true,
  taskUndo: true,
  chartTypes: ['area', 'bar', 'line', 'pie', 'donut'],
  uiCatalog: [...DESKTOP_UI_CATALOG, FOLLOW_UP_UI, DECISION_UI],
  // The card of a paused turn, with Continue, Reassign and Cancel (MEP-1574).
  turnPause: true,
}

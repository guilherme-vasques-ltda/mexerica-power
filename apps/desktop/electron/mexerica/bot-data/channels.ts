// The person's own view of what their Bots keep on this computer (MEP-825), for Settings.
import { authSession } from '../../auth-session.ts'

import { BotDataDeviceStream } from './device.ts'
import { botDataHost } from './host.ts'

import type { BotDataOp } from '../../../src/mexerica/bot-data/records.ts'
import type { Account } from './host.ts'

const account = (): Account => {
  const { api, userId, token } = authSession.context()

  return token && userId ? { server: api, owner: userId } : null
}
const host = botDataHost(account)

export const connectBotData = () => new BotDataDeviceStream(host, account)

export const botDataChannels = {
  'mexerica:botData': (_e: unknown, op: BotDataOp) => {
    if (op?.kind === 'view') return host.view()
    if (op?.kind === 'preview' && typeof op.id === 'string') return host.preview(op.id)
    if (op?.kind === 'confirm' && typeof op.token === 'string') return host.confirm(op.token)
    throw new Error('Invalid request')
  },
}

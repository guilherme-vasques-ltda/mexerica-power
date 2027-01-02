import { randomUUID } from 'node:crypto'

import { fillTemplate } from '@/mexerica/push-copy'

import { postAgentNote } from '../agent-note'

import copy from './copy.json'

/** Says in a chat which model the Agent is on now, and why it is not the one it had. */
export const sayModelChanged = (
  channelId: string,
  agentId: string,
  change: { from: string; to: string },
) =>
  postAgentNote(channelId, agentId, `model-closed-${randomUUID()}`, (language) =>
    fillTemplate(copy[language], change),
  )

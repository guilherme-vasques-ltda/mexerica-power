// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { vaultMasker } from '../../../runtime/image/mexerica/vault-mask.mjs'

import type { MaskOutput } from './process-manager.ts'

export function commandOutputMask(file: string): MaskOutput {
  const masker = vaultMasker(file) as ReturnType<typeof vaultMasker> & {
    messages: (message: unknown) => { params?: { update: { content: { text: string } } } }[]
  }

  return (_stream, text) => {
    const message =
      text === null
        ? { id: 1 }
        : {
            method: 'session/update',
            params: {
              sessionId: 'command',
              update: { sessionUpdate: 'agent_message_chunk', content: { text } },
            },
          }

    return masker
      .messages(message)
      .map((entry) => entry.params?.update.content.text ?? '')
      .join('')
  }
}

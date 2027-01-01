// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who may use the settings channels: the bar, and the app's own window also with no session open.
import { authSession } from '../../../auth-session.ts'
import { getLocalRuntimeState } from '../../local-runtime/index.ts'

import type { TrustedFrame } from './ipc.ts'
import type { WebContents } from 'electron'

export function settingsTrust(
  trusted: (sender: WebContents) => TrustedFrame | undefined,
  bar: () => WebContents | undefined,
) {
  return (sender: WebContents): TrustedFrame | undefined => {
    const frame = trusted(sender)

    if (!frame || sender === bar()) return frame

    return {
      ...frame,
      owner: () => {
        const { userId, token } = authSession.context()

        if (!userId || !token) return null

        return (
          frame.owner() ?? { userId, deviceId: getLocalRuntimeState().deviceId, conversationId: '' }
        )
      },
    }
  }
}

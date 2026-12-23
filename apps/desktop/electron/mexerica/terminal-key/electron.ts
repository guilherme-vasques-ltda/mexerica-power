// The terminal's AI key (MEP-1735) wired to the app: its data folder, the signed-in account and what
// the server says it can tell.
import path from 'node:path'

import { app } from 'electron'

import { callJson } from '../../agent/http.ts'
import { authSession } from '../../auth-session.ts'

import { createTerminalKey } from './service.ts'

let marks: { epoch: number; said: boolean } | undefined

export const terminalKey = createTerminalKey({
  dataDir: () => path.join(app.getPath('userData'), 'local-runtime'),
  account: () => {
    const { token, userId } = authSession.context()

    return token ? userId : null
  },
  async serverMarks() {
    const { epoch, token } = authSession.context()

    if (!token) return false
    if (marks?.epoch === epoch) return marks.said
    try {
      const features = await callJson<{ ownRequest?: unknown }>(
        'GET',
        '/agent/bots/capabilities',
        undefined,
        5000,
      )

      marks = { epoch, said: features?.ownRequest === 1 }

      return marks.said
    } catch {
      return false
    }
  },
})

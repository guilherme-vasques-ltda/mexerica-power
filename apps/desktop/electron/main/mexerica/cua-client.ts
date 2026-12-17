import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { CUA_CLIENT } from '../local-runtime/agent-home.ts'

export function codexHome(env: NodeJS.ProcessEnv): string {
  return env.CODEX_HOME ?? path.join(env.HOME ?? os.homedir(), '.codex')
}

export function notifyTurnEnd(env: NodeJS.ProcessEnv, session: string, turn: string) {
  const home = codexHome(env)
  const client = path.join(home, CUA_CLIENT)

  if (existsSync(client))
    execFile(
      client,
      [
        'turn-ended',
        JSON.stringify({
          type: 'agent-turn-complete',
          'thread-id': session,
          'turn-id': turn,
        }),
      ],
      { env: { ...env, CODEX_HOME: home } },
      () => {},
    )
}

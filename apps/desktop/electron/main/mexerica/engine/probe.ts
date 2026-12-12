import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { agentCliEnv } from '../../local-runtime/config.ts'

type Launch = Parameters<typeof agentCliEnv>[0]

/** A version check needs neither a personal home nor a working sign-in. */
export async function withVersionEnv(
  launch: Omit<Launch, 'agentHome'>,
  read: (env: NodeJS.ProcessEnv) => Promise<string>,
) {
  if (launch.provider !== 'pi' && launch.provider !== 'opencode') return read(launch.env)
  const agentHome = mkdtempSync(path.join(tmpdir(), 'mexerica-version-'))

  try {
    return await read(agentCliEnv({ ...launch, agentHome }))
  } finally {
    rmSync(agentHome, { recursive: true, force: true })
  }
}

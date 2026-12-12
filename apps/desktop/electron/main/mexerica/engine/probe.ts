import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { agentCliEnv } from '../../local-runtime/config.ts'

import type { LocalAgentProvider } from '../../local-runtime/providers.ts'

type Launch = Parameters<typeof agentCliEnv>[0]

const isolated = (provider: LocalAgentProvider) => provider === 'pi' || provider === 'opencode'

/** Start with the filtered CLI environment, keeping Windows profile paths in the same home. */
export function probeCliEnv(launch: Launch) {
  const env = agentCliEnv(launch)

  if (!isolated(launch.provider)) return env

  return {
    ...env,
    USERPROFILE: launch.agentHome,
    APPDATA: path.join(launch.agentHome, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(launch.agentHome, 'AppData', 'Local'),
  }
}

/** A version check needs neither a personal home nor a working sign-in. */
export async function withVersionEnv(
  launch: Omit<Launch, 'agentHome'>,
  read: (env: NodeJS.ProcessEnv) => Promise<string>,
) {
  if (!isolated(launch.provider)) return read(launch.env)
  const agentHome = mkdtempSync(path.join(tmpdir(), 'mexerica-version-'))

  try {
    return await read(probeCliEnv({ ...launch, agentHome }))
  } finally {
    rmSync(agentHome, { recursive: true, force: true })
  }
}

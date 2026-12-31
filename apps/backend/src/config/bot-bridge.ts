// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional } from './env'

import type { coreConfig } from './core'

type PilotCore = Pick<ReturnType<typeof coreConfig>, 'nodeEnv' | 'localStack'> & {
  server: Pick<ReturnType<typeof coreConfig>['server'], 'listenHost'>
}

const objectId = /^[a-f0-9]{24}$/u

export function grokBridgeScopes(
  core: PilotCore,
  enabled?: string,
  allowlist?: string,
  disabled?: string,
) {
  const disabledTeams = disabled ? disabled.split(',').map((id) => id.trim()) : []

  if (disabledTeams.some((id) => !objectId.test(id)))
    throw new Error('Grok bridge has an invalid disabled team list.')
  const production = core.nodeEnv === 'production' && !core.localStack

  if ((enabled ?? (production ? 'true' : 'false')) !== 'true')
    return { global: false, allowed: [], disabledTeams }
  const development =
    core.nodeEnv === 'development' &&
    core.localStack &&
    ['localhost', [127, 0, 0, 1].join('.')].includes(core.server.listenHost ?? '')

  if (!production && !development) throw new Error('Grok bridge cannot run in this environment.')

  if (production && !allowlist) return { global: true, allowed: [], disabledTeams }
  const entries = allowlist?.split(',').map((entry) => entry.trim()) ?? []

  if (
    !entries.length ||
    entries.length > 16 ||
    new Set(entries).size !== entries.length ||
    entries.some((entry) => !/^[a-f0-9]{24}:[a-f0-9]{24}$/u.test(entry))
  )
    throw new Error('Grok bridge requires an explicit list of team and holder pairs.')

  return {
    global: false,
    allowed: entries.map((entry) => ({ teamId: entry.slice(0, 24), userId: entry.slice(25) })),
    disabledTeams,
  }
}

/** Dots (ChatGPT) is on by default; `MEXERICA_BOT_BRIDGE_DOTS=false` switches it off. */
export function offBridgeProviders(dots?: string): 'dots'[] {
  return dots === 'false' ? ['dots'] : []
}
/** The private connector address is on unless `MEXERICA_BOT_BRIDGE_PRIVATE_ADDRESS=false`. */
export const privateAddressOn = (value?: string) => value !== 'false'

export function botBridgeConfig(core: PilotCore) {
  return {
    ...grokBridgeScopes(
      core,
      optional('MEXERICA_GROK_BRIDGE_ENABLED'),
      optional('MEXERICA_GROK_BRIDGE_ALLOWLIST'),
      optional('MEXERICA_GROK_BRIDGE_DISABLED_TEAMS'),
    ),
    offProviders: offBridgeProviders(optional('MEXERICA_BOT_BRIDGE_DOTS')),
    privateAddress: privateAddressOn(optional('MEXERICA_BOT_BRIDGE_PRIVATE_ADDRESS')),
    capyFiles: bool('MEXERICA_CAPY_FILES', true),
  }
}

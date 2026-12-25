import { parseTeamDefaultModel } from '../../shared/mexerica/team-default-model.ts'
import { stillCurrent } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { authSession } from '../auth-session.ts'

import type {
  ModelCatalog,
  ModelResult,
  ModelScope,
  ModelSetting,
  TeamDefaultModel,
} from '../../shared/mexerica/team-default-model'
import type { TeamRole } from '../../src/types/team.ts'
import type { getRuntimeModelConfig } from '../atlas/runtime-instances'

type Options = NonNullable<Parameters<typeof call>[3]>
type SessionConfigState = Awaited<ReturnType<typeof getRuntimeModelConfig>>
type Membership = { id: string; role: TeamRole; removedAt?: string }

async function scoped<T>(
  scope: ModelScope,
  run: (team: string, options: Options) => Promise<T>,
): Promise<T | { state: 'ended' | 'denied' | 'failed' }> {
  const account = authSession.context()

  if (
    !account.token ||
    !account.userId ||
    account.epoch !== scope?.epoch ||
    account.userId !== scope.userId ||
    typeof scope.teamId !== 'string' ||
    !/^[a-f0-9]{24}$/iu.test(scope.teamId)
  )
    return { state: 'ended' }
  let denied = false

  try {
    const result = await run(`/teams/${scope.teamId}`, {
      account: { ...account, token: account.token },
      noRedirect: true,
      retry: false,
      onHttpError: (status) => {
        denied = status === 401 || status === 403
      },
    })

    stillCurrent(account)

    return result
  } catch {
    return { state: account.signal.aborted ? 'ended' : denied ? 'denied' : 'failed' }
  }
}

export function readTeamDefaultModel(scope: ModelScope): Promise<ModelSetting> {
  return scoped<ModelSetting>(scope, async (team, options) => {
    const features = await call<{ teamDefaultModel?: unknown }>(
      'GET',
      '/agent/bots/capabilities',
      undefined,
      { ...options, timeoutMs: 5000 },
    )

    if (features?.teamDefaultModel !== 2) return { state: 'unsupported' }
    const raw = await call<{ version: number; defaultModel: unknown }>(
      'GET',
      `${team}/default-model?version=2`,
      undefined,
      options,
    )
    const setting = parseTeamDefaultModel(raw)

    if (raw?.version !== 2 || !setting.supported || (raw.defaultModel !== null && !setting.value))
      return { state: 'failed' }
    const { member } = await call<{ member: Membership }>(
      'GET',
      `${team}/members/${encodeURIComponent(scope.userId)}`,
      undefined,
      options,
    )

    if (!member || member.removedAt || member.id !== scope.userId) return { state: 'denied' }

    return { state: 'ready', value: setting.value, admin: member.role === 'ADMINISTRATOR' }
  })
}

export function readDefaultModelCatalog(
  scope: ModelScope,
  runtimeId: string,
): Promise<ModelCatalog> {
  return scoped<ModelCatalog>(scope, async (team, options) => {
    const config = await call<SessionConfigState & { version: number }>(
      'GET',
      `${team}/default-model?version=2&catalog=${encodeURIComponent(runtimeId)}`,
      undefined,
      { ...options, timeoutMs: 60_000 },
    )

    if (config.version !== 2 || config.reason === 'undiscovered' || config.reason === 'unreported')
      return { state: 'failed' }
    const available = config.status !== 'offline' && config.reason !== 'signed-out'
    const models = config.options.find((option) => option.kind === 'model')?.options ?? []

    return { state: 'ready', available, models: available ? models : [] }
  })
}

export function saveTeamDefaultModel(scope: ModelScope, defaultModel: TeamDefaultModel | null) {
  return scoped<ModelResult<unknown>>(scope, async (team, options) => {
    await call('PUT', `${team}/default-model`, { version: 2, defaultModel }, options)

    return { state: 'ready' }
  })
}

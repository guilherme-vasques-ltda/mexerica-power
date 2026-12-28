// The E-mail plugin on the plugin platform: one personal instance per person and team (MEP-1587).
import { config } from '@/config'

import { Denied, defaultLifecycle } from '../plugins/platform/lifecycle'

import { clearFollowUps } from './clear-follow-ups'
import { mailErrors } from './errors'
import { MAIL_ID, mailManifest } from './manifest'

import type { PluginModule } from '../plugins/platform/lifecycle'
import type { InstanceKey } from '../plugins/platform/store'

export type MailScope = { teamId: string; userId: string }

/** What a mail operation gets while the plugin is on. */
export type MailRun = {
  /** Aborts when the plugin is switched off. */
  signal: AbortSignal
  /** Throws once the plugin was switched off, in any server process. Call before an outside effect. */
  guard: () => Promise<void>
}
type Operation = (run: MailRun) => Promise<unknown>

const mailModule: PluginModule = {
  activate(host) {
    host.handler('run', (operation, guard) =>
      (operation as Operation)({ signal: host.signal, guard }),
    )
  },
}

const lifecycle = defaultLifecycle(
  (id) => (id === MAIL_ID ? mailManifest : undefined),
  (id) => (id === MAIL_ID ? mailModule : undefined),
)

/** Personal on purpose: a team or a Bot has no instance here, so neither has any access. */
export const mailKey = ({ teamId, userId }: MailScope): InstanceKey => ({
  teamId,
  pluginId: MAIL_ID,
  instanceId: 'default',
  subjectKind: 'user',
  subjectId: userId,
})

export const mailEnabled = () => config.mexericaMail.enabled

export const mailActive = async (scope: MailScope) =>
  (await lifecycle.state(mailKey(scope))) === 'active'

const operation = (scope: MailScope) => ({
  key: mailKey(scope),
  operationId: crypto.randomUUID(),
  actor: scope.userId,
})

export async function activateMail(scope: MailScope): Promise<boolean> {
  const activate = () => lifecycle.activate(operation(scope), { by: scope.userId })

  await lifecycle.install(operation(scope))
  let result = await activate()

  // A switch the server did not get to finish: clear what it left, then switch on.
  if (result.reason === 'conflict' && result.state !== 'active') {
    await lifecycle.deactivate(operation(scope))
    result = await activate()
  }

  return result.state === 'active'
}

export async function deactivateMail(scope: MailScope) {
  const state = await lifecycle.deactivate(operation(scope))

  await clearFollowUps(scope)

  return state
}

/** Runs one mail operation while the plugin is on; switched off meanwhile, its result is dropped. */
export async function runMail<T>(scope: MailScope, work: (run: MailRun) => Promise<T>): Promise<T> {
  try {
    return (await lifecycle.invoke(mailKey(scope), 'run', work, { adopt: true })) as T
  } catch (error) {
    if (error instanceof Denied) throw mailErrors.inactive()
    throw error
  }
}

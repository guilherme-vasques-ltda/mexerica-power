// The E-mail plugin on the plugin platform: one personal instance per person and team (MEP-1587).
import { config } from '@/config'

import { definePlugin } from '@mexerica/plugin-sdk'

import { Denied, defaultLifecycle } from '../plugins/platform/lifecycle'

import { mailErrors } from './errors'

import type { PluginModule } from '../plugins/platform/lifecycle'
import type { InstanceKey } from '../plugins/platform/store'

export const MAIL_ID = 'mexerica.mail'
export type MailScope = { teamId: string; userId: string }

export const mailManifest = definePlugin({
  schemaVersion: 1,
  apiVersion: 1,
  id: MAIL_ID,
  name: 'E-mail',
  description: 'Read and answer mail from the accounts you connect.',
  version: '1.0.0',
  origin: 'builtin',
  kind: ['page'],
  entry: { backend: MAIL_ID, client: MAIL_ID },
  permissions: [
    {
      operation: 'read',
      resource: 'mail message',
      scopes: ['user'],
      purpose: 'Show the mail of the accounts the person connected.',
    },
    {
      operation: 'edit',
      resource: 'mail message',
      scopes: ['user'],
      purpose: 'Mark, archive and move to the trash what the person selected.',
    },
    {
      operation: 'send',
      resource: 'mail message',
      scopes: ['user'],
      purpose: 'Send the exact draft the person confirmed.',
    },
  ],
})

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

export const deactivateMail = (scope: MailScope) => lifecycle.deactivate(operation(scope))

/** Runs one mail operation while the plugin is on; switched off meanwhile, its result is dropped. */
export async function runMail<T>(scope: MailScope, work: (run: MailRun) => Promise<T>): Promise<T> {
  try {
    return (await lifecycle.invoke(mailKey(scope), 'run', work, { adopt: true })) as T
  } catch (error) {
    if (error instanceof Denied) throw mailErrors.inactive()
    throw error
  }
}

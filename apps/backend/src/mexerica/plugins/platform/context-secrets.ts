import { sealers } from '@/lib/byos/secrets'
import { PluginDenied } from '@mexerica/plugin-sdk'

import { QUOTA, SECRETS, defaultDeps, nsOf } from './context-model'
import { getValue, putValue } from './context-storage'

import type { ActivityEntry } from './activity'
import type { ContextDeps, Namespace, SecretSealer } from './context-model'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { FetchRequest, PluginManifest, SecretRequest } from '@mexerica/plugin-sdk'

const bound = (ns: Namespace, name: string) => ({ ...nsOf(ns), name })

export type SecretsStatus = 'ok' | 'key_unavailable' | 'secret_missing'

/** What activation checks: the key must work, and every required secret must already be stored. */
export async function secretsStatus(
  ns: Namespace,
  manifest: PluginManifest,
  sealer: Pick<SecretSealer, 'available'> = sealers.linear,
): Promise<SecretsStatus> {
  if (!manifest.secrets.length) return 'ok'
  if (!sealer.available()) return 'key_unavailable'
  for (const secret of manifest.secrets.filter((s) => s.required)) {
    if (!(await getValue(ns, SECRETS, secret.name))) return 'secret_missing'
  }

  return 'ok'
}

/** The only way a secret is stored. It is for the authenticated owner's channel, never the plugin's ctx. */
export async function writeSecret(
  ns: Namespace,
  manifest: PluginManifest,
  name: string,
  value: string,
  deps: Pick<ContextDeps, 'sealer' | 'activity'> = defaultDeps(),
  actor?: string,
) {
  const audit = (outcome: ActivityEntry['outcome'], reason: ActivityEntry['reason']) =>
    deps.activity.record({
      ...nsOf(ns),
      actor,
      operation: 'secret_write',
      outcome,
      reason,
      revision: 0,
    })

  if (!manifest.secrets.some((s) => s.name === name)) {
    await audit('denied', 'not_declared')
    throw new PluginDenied('not_declared')
  }
  if (!deps.sealer.available()) {
    await audit('denied', 'key_unavailable')
    throw new PluginDenied('key_unavailable')
  }
  if (!value || Buffer.byteLength(value) > QUOTA.secretBytes)
    throw new PluginDenied('invalid_input')
  await putValue(ns, SECRETS, name, deps.sealer.seal(JSON.stringify({ ...bound(ns, name), value })))
  await audit('ok', 'ok')
}

export function openSecret(
  deps: ContextDeps,
  ns: Namespace,
  name: string,
  envelope: EncryptedSecret,
) {
  const data = JSON.parse(deps.sealer.open(envelope)) as Namespace & { name: string; value: string }

  if (
    data.teamId !== ns.teamId ||
    data.pluginId !== ns.pluginId ||
    data.instanceId !== ns.instanceId ||
    data.name !== name ||
    typeof data.value !== 'string'
  )
    throw new PluginDenied('secret_missing')

  return data.value
}

export function withSecret({ request, attach }: SecretRequest, secret: string): FetchRequest {
  return {
    ...request,
    headers: {
      ...Object.fromEntries(
        Object.entries(request.headers ?? {}).filter(
          ([key]) => key.toLowerCase() !== attach.header.toLowerCase(),
        ),
      ),
      [attach.header]: attach.scheme === 'bearer' ? `Bearer ${secret}` : secret,
    },
  }
}

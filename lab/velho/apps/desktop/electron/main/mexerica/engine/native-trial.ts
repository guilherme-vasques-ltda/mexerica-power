import { isDeepStrictEqual } from 'node:util'

import { publishedProfile } from '../../../../shared/mexerica/model-profile/index.ts'

import { unavailable } from './bindings.ts'
import { nativeScope } from './native-observations.ts'
import { nativeProvider } from './native-provider-selection.ts'
import { proveNativeTool } from './native-tool-proof.ts'

import type { NativeReady } from './native-conversation.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'

export type NativeTrial = {
  instanceId: string
  team: string
  chat: string
  conversation: string
  sessionEpoch: string
  bindingRevision: string
  model: string
  signal: AbortSignal
  check: () => void
  confirm: (model: string, host: string) => Promise<boolean>
}

export async function nativeTrial(
  source: NativeProviderSource,
  ready: NativeReady,
  request: NativeTrial,
  currentBinding: () => Promise<{ revision: string }>,
) {
  const { instanceId: id, conversation, model, signal } = request
  const { binding, connection, identity, session } = ready
  const route = nativeProvider(source, { id, connection })
  const existing = session.nativeTurns.get(conversation)

  if (
    !source.record ||
    !route ||
    binding.kind !== undefined ||
    binding.revision !== request.bindingRevision ||
    existing?.mode === 'blocked' ||
    existing?.mode === 'unsafe'
  )
    return 'route'
  const selected = { provider: route.provider, channel: route.channel, model }

  if (
    publishedProfile({ ...selected, operation: 'chat' })?.published.status !== 'yes' ||
    publishedProfile({ ...selected, operation: 'tools' })?.published.status !== 'yes'
  )
    return 'route'
  const check = () => {
    signal.throwIfAborted()
    request.check()
    ready.check()
    if (!nativeProvider(source, { id, connection }) || session.active.has(conversation))
      throw unavailable()
  }
  const scope = nativeScope(identity, request, request, binding.revision, route.revision)
  const googleAuthority = () =>
    source.googleAuthority?.(
      { owner: identity.owner, server: identity.server, teamId: request.team, guard: check },
      id,
    )
  const grant = route.provider === 'google' ? await googleAuthority() : undefined

  if (route.provider === 'google' && grant?.credentialRevision !== binding.revision) return 'route'
  check()
  if (!(await request.confirm(model, new URL(connection.baseUrl).host))) return 'cancelled'
  const result = await proveNativeTool({
    provider: route.provider,
    model,
    signal,
    check,
    key: async () => {
      check()
      const saved = await currentBinding()

      check()
      if (saved.revision !== binding.revision) return null
      if (grant && !isDeepStrictEqual(await googleAuthority(), grant)) return null
      check()

      return connection.key()
    },
  })

  check()
  if (!result) return 'unsupported'

  return source.record(
    scope,
    selected,
    grant
      ? {
          termsRevision: grant.termsRevision,
          project: grant.projectId,
          region: grant.countryCode,
        }
      : { termsRevision: 'desktop-native-test-v1' },
    result,
  )
    ? 'ok'
    : 'unsupported'
}

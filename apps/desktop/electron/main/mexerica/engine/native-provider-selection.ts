import { isDeepStrictEqual } from 'node:util'

import { unavailable } from './bindings.ts'
import { GEMINI_NATIVE_REVISION } from './gemini-native-access.ts'
import { createGeminiNativeTurn } from './gemini-native.ts'
import { authorizedObservation, nativeScope } from './native-observations.ts'
import {
  createGrokResponses,
  GROK_RESPONSES_REVISION,
  isDirectGrokResponses,
} from './grok-responses.ts'
import { checkedTools } from './policy.ts'
import { TOOL_EXCHANGE_VERSION } from './tool-exchange-contract.ts'

import type {
  CapabilityInput,
  ModelIdentity,
} from '../../../../shared/mexerica/model-profile/index.ts'
import type { Profile } from '../../../../src/mexerica/engine/contract'
import type { createGoogleAccess } from '../google-access.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { nativeObservations } from './native-observations.ts'
import type { Identity } from './profile.ts'
import type { EngineTool, Turn } from './turn.ts'

export type NativeScope = Readonly<{
  owner: string
  device: string
  server: string
  team: string
  chat: string
  instanceId: string
  bindingRevision: string
  conversation: string
  sessionEpoch?: string
  adapterRevision: string
}>

type Access = Omit<CapabilityInput, 'identity' | 'now' | 'request'>

/** Desktop main-process inputs only. Neither ACP metadata nor the model catalog is evidence. */
export type NativeProviderSource = Readonly<{
  card: (
    id: string,
  ) =>
    | Pick<Profile, 'instanceId' | 'card' | 'kind' | 'primary' | 'imported' | 'sourceInstanceId'>
    | undefined
  observe?: (context: NativeScope, identity: ModelIdentity) => Access | undefined
  authorize?: (
    context: NativeScope,
    definition: Parameters<NativeToolAdapter['authorizeTool']>[0],
    key: Parameters<NativeToolAdapter['authorizeTool']>[1],
    original: EngineTool | undefined,
  ) => unknown
  approval?: (
    context: NativeScope,
    call: Parameters<NonNullable<NativeToolAdapter['approval']>>[0],
    signal?: AbortSignal,
  ) => ReturnType<NonNullable<NativeToolAdapter['approval']>>
  googleAuthority?: ReturnType<typeof createGoogleAccess>['authority']
  record?: ReturnType<typeof nativeObservations>['record']
}>

type Input = Readonly<{
  id: string
  identity: Identity
  revision: string
  connection: { model: string; baseUrl: string; protocol: string }
  turn: Turn & { access: NonNullable<Turn['access']> }
  tools: readonly EngineTool[]
  check: () => void
}>

export function nativeProvider(
  source: NativeProviderSource,
  { id, connection }: Pick<Input, 'id' | 'connection'>,
) {
  if (connection.protocol !== 'openai-chat') return
  const card = source.card(id)

  if (
    card?.instanceId !== id ||
    card.kind !== 'card' ||
    card.primary !== true ||
    card.imported ||
    card.sourceInstanceId
  )
    return
  if (card.card === 'xai' && isDirectGrokResponses(connection.baseUrl))
    return { provider: 'xai', channel: 'responses', revision: GROK_RESPONSES_REVISION } as const
  if (
    card.card === 'google' &&
    connection.baseUrl === 'https://generativelanguage.googleapis.com/v1beta/openai'
  )
    return {
      provider: 'google',
      channel: 'generate-content',
      revision: GEMINI_NATIVE_REVISION,
    } as const
}

function nativeTools(tools: readonly EngineTool[]): NativeToolAdapter['tools'] {
  return checkedTools(tools).map((tool) => ({
    definition: {
      name: tool.name,
      inputSchema: { ...tool.parameters, description: tool.description },
      libraryRevision: '1',
      consentRequired: true,
      output: 'text',
      outputSchema: { type: 'string', maxLength: 100_000 },
    },
    async run(call, signal) {
      const value = await tool.run(call.arguments, signal)

      return {
        version: call.version,
        key: call.key,
        name: call.name,
        outcome: 'returned',
        output: 'text',
        value,
      }
    },
  }))
}

export async function nativeProviderAdapter(source: NativeProviderSource, input: Input) {
  const route = nativeProvider(source, input)

  if (!route) return
  const {
    turn,
    revision,
    id,
    identity: local,
    connection: { model },
  } = input
  const { team } = turn.access
  const context = nativeScope(local, turn, turn.access, revision, route.revision)
  const stillCurrent = () => {
    input.check()
    turn.access.token()
    if (!nativeProvider(source, input)) throw unavailable()
  }
  const identity = Object.freeze({ provider: route.provider, channel: route.channel, model })
  let authority: Pick<Access, 'scope' | 'delivery'> | undefined
  const read = (operation: ModelIdentity['operation']) => {
    stillCurrent()
    const access = authorizedObservation(source, context, { ...identity, operation })

    if (!access) return
    const current = { scope: access.scope, delivery: access.delivery }

    if (authority && !isDeepStrictEqual(authority, current)) return
    authority ??= structuredClone(current)

    return access
  }
  const chatAccess = read('chat')

  if (!chatAccess) return
  const tools = nativeTools(input.tools)
  const authorizeTool: NativeToolAdapter['authorizeTool'] = (definition, key) => {
    stillCurrent()

    return (
      source.authorize?.(
        context,
        definition,
        key,
        input.tools.find(({ name }) => name === definition.name),
      ) === true
    )
  }

  if (
    tools.length &&
    (!source.approval ||
      !read('tools') ||
      tools.some(({ definition }) => !authorizeTool(definition)))
  )
    return
  const approval: NativeToolAdapter['approval'] = (call) => {
    stillCurrent()

    return source.approval?.(context, call, turn.signal)
  }

  if (route.provider === 'xai') {
    return createGrokResponses({
      peerVersion: TOOL_EXCHANGE_VERSION,
      profile: read,
      authority: () => {
        const access = read('chat')

        if (!access) return null
        const { credentialRevision, termsRevision } = access.scope

        return { team: access.scope.team, credentialRevision, termsRevision }
      },
      tools,
      authorizeTool,
      approval,
      reportUsage: (usage) =>
        turn.onModelCall?.({ ...usage, pricingContext: 'xai-text-local-tools-only' }),
    }).start
  }

  const googleAuthority = () =>
    source.googleAuthority?.(
      { owner: local.owner, server: local.server, teamId: team, guard: stillCurrent },
      id,
    )
  const grant = await googleAuthority()

  if (!grant) return
  stillCurrent()

  const native = createGeminiNativeTurn({
    model,
    access: ({ operation }) => {
      const access = read(operation)

      if (
        access?.scope.credentialRevision !== grant.credentialRevision ||
        access.scope.termsRevision !== grant.termsRevision ||
        access.observation?.access?.project !== grant.projectId ||
        access.observation.access.region !== grant.countryCode
      )
        return null

      return {
        ...access,
        eligible: { professional: true, adult: true, region: true },
        billing: { state: 'active', project: grant.projectId },
      }
    },
    tools,
    authorizeTool,
    approval,
    transport: fetch,
    onUsage: turn.onModelCall,
  }).adapter

  if (!native.authority()) return

  return {
    ...native,
    run: (run) =>
      native.run({
        ...run,
        connection: {
          ...run.connection,
          async key() {
            const key = await run.connection.key()

            if (!key || !isDeepStrictEqual(await googleAuthority(), grant)) return null
            stillCurrent()

            return key
          },
        },
      }),
  } satisfies NativeToolAdapter
}

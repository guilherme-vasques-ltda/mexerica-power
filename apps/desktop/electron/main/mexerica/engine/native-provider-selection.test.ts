import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'
import { MODEL_PROFILE_SCHEMA_VERSION } from '../../../../shared/mexerica/model-profile/index.ts'
import { createGoogleAccess } from '../google-access.ts'

import { originalChatTool } from './chat-tools.ts'
import { frame, stream } from './gemini-native-fixtures.ts'
import { nativeObservations } from './native-observations.ts'
import { responsesAttachmentMeta } from './responses-attachment-host.ts'
import { setup } from './test-host.ts'
import { connect, legacyPlanReply, message, metadata } from './test-transport.ts'
import { topicRelayMeta } from './topic-relay.ts'

import type { CapabilityClaim } from '../../../../shared/mexerica/model-profile/index.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { AttachmentIntent } from './responses-attachment-host.ts'
import type { ModelCallUsage } from './responses-turn-usage.ts'
import type { TopicRelayScope } from './topic-relay.ts'
import type { TestContext } from 'node:test'

const { engineTransport } = await import('./transport.ts')
const { selectionCatalog } = await import('./catalog.ts')
const { directGoogleAccess } = await import('./google-access-binding.ts')

const channelId = '00000000-0000-4000-8000-000000000000'
const grok = { card: 'xai', model: 'grok-4.7', baseUrl: 'https://api.grok.com/v1' } as const
const google = {
  card: 'google',
  model: 'gemini-3.6-flash',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
} as const

type Route = typeof grok | typeof google
type Observe = NonNullable<NativeProviderSource['observe']>
type Mode = 'missing' | 'expired' | 'other-binding' | 'compat-route' | 'no-approval' | 'no-google'

type ProviderCall = { name: string; id: string; args: Record<string, unknown> }
const toolCall = { name: 'channel_post', id: 'provider-call', args: { channelId, text: 'answer' } }

function fixtureEvidence(
  context: Parameters<Observe>[0],
  identity: Parameters<Observe>[1],
  termsRevision: string,
  mode?: Mode,
): ReturnType<Observe> {
  if (mode === 'missing') return
  const observedAt = new Date(Date.now() - 60_000).toISOString()
  const expiresAt = new Date(Date.now() + (mode === 'expired' ? -1 : 60_000)).toISOString()
  const claim = (kind: CapabilityClaim['evidence'][number]['kind']): CapabilityClaim => ({
    status: 'yes',
    evidence: [{ kind, reference: `fixture:${kind}`, observedAt }],
  })
  const scope = {
    team: context.team,
    person: context.owner,
    target: { kind: 'device', reference: context.device } as const,
    binding: context.instanceId,
    bindingRevision: mode === 'other-binding' ? 'another' : context.bindingRevision,
    credentialRevision: context.bindingRevision,
    termsRevision,
  }
  const delivery = {
    client: 'fixture',
    adapter: context.adapterRevision,
    session: context.conversation,
  }

  return {
    scope,
    delivery,
    implementation: claim('implementation'),
    policy: claim('policy'),
    choice: claim('choice'),
    observation: {
      identity,
      schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
      scope,
      observedAt,
      expiresAt,
      authorization: claim('authorization'),
      access: { type: 'api-key', region: 'BR', project: 'fixture-project' },
      proofs: [
        {
          identity:
            mode === 'compat-route' ? { ...identity, channel: 'chat-completions' } : identity,
          schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
          scope,
          delivery,
          kind: identity.operation === 'tools' ? 'tool-call' : 'operation',
          outcome: 'supported',
          cost: 'paid',
          consent: 'granted',
          reference: 'fixture-proof',
          observedAt,
          expiresAt,
        },
      ],
    },
  }
}

function grokReply(call: false | ProviderCall, text = 'done') {
  return Response.json({
    model: grok.model,
    status: 'completed',
    usage: { input_tokens: 10, cost_in_usd_ticks: 0 },
    output: call
      ? [
          {
            type: 'function_call',
            call_id: call.id,
            name: call.name,
            arguments: JSON.stringify(call.args),
          },
        ]
      : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }],
  })
}

async function fixture(
  t: TestContext,
  route: Route,
  options: {
    mode?: Mode
    repeat?: boolean
    baseUrl?: string
    card?: 'other'
    revoke?: boolean
    voluntary?: boolean
    invalidSample?: boolean
    credential?: string
    replies?: readonly (string | { post: string })[]
    scopedCall?: { scope: TopicRelayScope; call: ProviderCall; deny?: boolean }
  } = {},
) {
  let evidenceMode = options.mode
  let termsRevision = 'fixture-terms'
  let offersPlan = false
  let planRequests = 0
  const observations = nativeObservations()
  const approvals: string[] = []
  const source: NativeProviderSource = {
    card: (id) => catalog.current()?.profiles.find((row) => row.instanceId === id && row.ready),
    observe: options.voluntary
      ? observations.observe
      : (context, identity) => fixtureEvidence(context, identity, termsRevision, evidenceMode),
    record: observations.record,
    authorize: (_context, _definition, _key, tool) => originalChatTool(tool),
    approval:
      options.mode === 'no-approval'
        ? undefined
        : (_context, { version, name, key }) => {
            approvals.push(name)

            return {
              version,
              name,
              key,
              decision: options.scopedCall?.deny ? 'refused' : 'granted',
            }
          },
    googleAuthority: (context, id) => access.authority(context, id),
  }
  const local = setup(t, { nativeProviders: source })
  const { host, identity, keys } = local
  const catalog = selectionCatalog({ ...local, identity: () => identity, notify: t.mock.fn() })
  const access = createGoogleAccess({
    store: keys,
    currentConnection: directGoogleAccess({
      ...local,
      identity: () => identity,
      catalog: catalog.current,
    }),
  })
  const googleContext = {
    owner: identity.owner,
    teamId: 'team',
    server: identity.server,
    guard: () => null,
  }
  const key = options.credential ?? randomUUID()
  const posts: Record<string, unknown>[] = []
  const samples: Record<string, unknown>[] = []
  const toolRequests: unknown[] = []
  const meta = metadata({ NUPHOS_TOKEN: randomUUID() })
  const promptMeta = options.scopedCall
    ? { ...meta, [topicRelayMeta]: { version: 1, scope: options.scopedCall.scope } }
    : meta
  const transport = engineTransport(host)

  t.after(() => transport.close())
  const { instanceId: id } = await catalog.connect(
    {
      label: route.card,
      card: options.card ?? route.card,
      value: {
        models: [route.model],
        baseUrl: options.baseUrl ?? route.baseUrl,
        type: 'openai-chat',
        apiKey: key,
      },
    },
    route.model,
  )

  if (route.card === 'google' && options.mode !== 'no-google') {
    const { revision } = await access.read(googleContext, id)

    assert.ok(revision)
    const added = await access.declare(googleContext, id, {
      revision,
      termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
      projectId: 'fixture-project',
      countryCode: 'BR',
      professional: true,
      adult: true,
      regionEligible: true,
      billingActive: true,
    })
    const grant = await access.authority(googleContext, id)

    assert.ok(added.privateAllowed && grant)
    termsRevision = grant.termsRevision
  }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'error')
    const body: Record<string, unknown> = JSON.parse(String(init.body))
    const headers = new Headers(init.headers)

    if (url === 'https://example.invalid/agent-sessions/bot/teams/team/mcp-tools') {
      const legacy = legacyPlanReply(body.params)

      if (legacy) {
        planRequests++
        if (!offersPlan) return legacy

        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [{ type: 'text', text: '{"planTurn":1}' }],
            structuredContent: {
              planTurn: 1,
              sessionId: 'bot',
              turnKey: 'turn-fixture',
              proposalId: '11111111-1111-4111-8111-111111111111',
              targets: [{ id: '22222222-2222-4222-8222-222222222222', project: 'Fixture' }],
            },
          },
        })
      }
      toolRequests.push(body.params)
      assert.notEqual(headers.get('authorization'), `Bearer ${key}`)
      if (options.revoke) {
        if (route.card === 'google') {
          const { revision } = await access.read(googleContext, id)

          await access.revoke(googleContext, id, { revision })
        } else evidenceMode = 'other-binding'
      }

      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: { content: [{ type: 'text', text: '{"posted":true}' }] },
      })
    }
    const sample = /\btest-ok-([a-f0-9]{16})\b/u.exec(JSON.stringify(body))

    if (sample) {
      samples.push(body)
      const text = options.invalidSample ? 'wrong' : sample[0]
      const args = { code: sample[1] }

      if (route.card === 'xai') {
        assert.equal(url, `${grok.baseUrl}/responses`)
        assert.equal(headers.get('authorization'), `Bearer ${key}`)
        assert.equal(body.store, false)

        return Response.json({
          model: route.model,
          status: 'completed',
          output: [
            { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
            {
              type: 'function_call',
              call_id: 'synthetic',
              name: 'confirm_sample',
              arguments: JSON.stringify(args),
            },
          ],
        })
      }
      assert.equal(
        url,
        `https://generativelanguage.googleapis.com/v1beta/models/${google.model}:streamGenerateContent?alt=sse`,
      )
      assert.equal(headers.get('x-goog-api-key'), key)

      return stream(
        frame(
          [
            { text },
            {
              functionCall: { name: 'confirm_sample', args },
              thoughtSignature: 'fixture-signature',
            },
          ],
          true,
        ),
      )
    }
    posts.push(body)
    const index = posts.length - 1
    const reply = options.replies?.[index]
    const text = typeof reply === 'string' ? reply : 'done'
    const call =
      reply && typeof reply !== 'string'
        ? { ...toolCall, id: `fixture-post-${index}`, args: { channelId, text: reply.post } }
        : reply === undefined &&
          (posts.length === 1 || options.repeat === true) &&
          (options.scopedCall?.call ?? toolCall)

    if (route.card === 'xai') {
      assert.equal(url, `${grok.baseUrl}/responses`)
      assert.equal(headers.get('authorization'), `Bearer ${key}`)
      assert.equal(body.store, false)

      return grokReply(call, text)
    }
    assert.equal(
      url,
      `https://generativelanguage.googleapis.com/v1beta/models/${google.model}:streamGenerateContent?alt=sse`,
    )
    assert.equal(headers.get('x-goog-api-key'), key)

    return stream(
      frame(
        call ? [{ functionCall: call, thoughtSignature: 'fixture-signature' }] : [{ text }],
        true,
        {
          usageMetadata: {
            promptTokenCount: 10,
            cachedContentTokenCount: 3,
            toolUsePromptTokenCount: 2,
          },
        },
      ),
    )
  })
  const client = await connect(transport, id)
  const { sessionId } = await client.get('session/new', { _meta: meta })

  assert.equal(typeof sessionId, 'string')
  const prompt = (value = 'prompt', attachments?: AttachmentIntent) => {
    const request = message(String(sessionId), value, promptMeta)

    return client.call('session/prompt', {
      ...request,
      _meta: { ...request._meta, [responsesAttachmentMeta]: attachments },
    })
  }
  const anotherPrompt = async (value: string) => {
    const other = await client.get('session/new', { _meta: meta })

    assert.equal(typeof other.sessionId, 'string')

    return client.call('session/prompt', message(String(other.sessionId), value, meta))
  }
  const text = () => client.updates.flatMap(({ params }) => params.update?.content?.text ?? [])
  const usage = () =>
    client.updates.flatMap(({ params }) => (params.update?.usage ? [params.update.usage] : []))

  const prove = async (confirmed: boolean) => {
    const target = await transport.nativeTestTarget(id, 'team', 'bot', route.model)

    assert.ok(target)

    return host.nativeToolTest({
      ...target,
      instanceId: id,
      team: 'team',
      chat: 'bot',
      model: route.model,
      signal: new AbortController().signal,
      confirm: async (model, address) => {
        assert.equal(model, route.model)
        assert.equal(address, new URL(route.baseUrl).host)

        return confirmed
      },
    })
  }

  return {
    prompt,
    anotherPrompt,
    text,
    usage,
    prove,
    posts,
    samples,
    toolRequests,
    approvals,
    offerPlan: () => {
      offersPlan = true
    },
    planRequests: () => planRequests,
  }
}

test('real ACP prompts select the native adapter and run an authorized app tool once', async (t) => {
  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route)
      const start = Date.now()

      assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
      assert.deepEqual(f.text(), ['done'])
      assert.equal(f.posts.length, 2)
      assert.deepEqual(f.toolRequests, [{ name: toolCall.name, arguments: toolCall.args }])
      const [meter] = f.usage()
      const calls = meter?.modelCalls as ModelCallUsage[]

      assert.deepEqual(Object.keys(meter ?? {}), ['modelCalls'])
      assert.equal(calls.length, 2)
      assert.notEqual(calls[0].id, calls[1].id)
      for (const call of calls) {
        assert.equal(call.modelId, route.model)
        assert.ok(Number.isInteger(call.dispatchedAt))
        assert.ok(call.dispatchedAt >= start && call.dispatchedAt <= Date.now())
        assert.equal(call.inputTokens, 10)
        if (route.card === 'xai') {
          assert.equal(call.costInUsdTicks, 0)
          assert.equal(call.pricingContext, 'xai-text-local-tools-only')
        } else {
          assert.equal(call.newInputTokens, 7)
          assert.equal(call.toolInputTokens, 2)
          assert.equal(call.pricingContext, undefined)
        }
      }
      assert.deepEqual((await f.prompt('follow up')).result, { stopReason: 'end_turn' })
      assert.equal(f.posts.length, 3)
      assert.equal(f.toolRequests.length, 1)
      const followup = f.posts[2]
      const history = route.card === 'xai' ? followup.input : followup.contents

      assert.ok(Array.isArray(history))
      assert.equal(history.length, 3)
      assert.match(JSON.stringify(history[0]), /prompt/u)
      assert.match(JSON.stringify(history[1]), /"answer"/u)
      assert.match(JSON.stringify(history[2]), /follow up/u)
    })
})

test('an ACP topic reply reaches the live chat endpoint only after native consent', async (t) => {
  const call = {
    name: 'answer_bot_topic_question',
    id: 'topic-reply',
    args: { label: 'Reply', questionId: `topic-note-${'a'.repeat(64)}`, text: 'The first one.' },
  }

  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      for (const deny of [true, false])
        await child.test(deny ? 'denied' : 'allowed', async (fixtureTest) => {
          const f = await fixture(fixtureTest, route, {
            scopedCall: { scope: 'answer', call, deny },
          })

          assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
          assert.deepEqual(f.approvals, [call.name])
          assert.deepEqual(f.toolRequests, deny ? [] : [{ name: call.name, arguments: call.args }])
          const declaration = JSON.stringify(f.posts[0]?.tools)

          assert.match(declaration, /answer_bot_topic_question/u)
          assert.doesNotMatch(
            declaration,
            /channel_read|channel_post|update_self|request_user_decision/u,
          )
        })
    })
})

test('voluntary native tests admit only a verified response and do not run a tool', async (t) => {
  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route, { voluntary: true })

      assert.equal(await f.prove(false), 'cancelled')
      assert.equal(f.samples.length, 0)
      assert.deepEqual((await f.prompt('before opt-in')).result, { stopReason: 'end_turn' })
      assert.equal(f.posts.length, 0)
      assert.equal(await f.prove(true), 'ok')
      assert.equal(f.samples.length, 1)
      assert.equal(f.toolRequests.length, 0)
      assert.doesNotMatch(JSON.stringify(f.samples), /before opt-in/u)
      assert.deepEqual((await f.anotherPrompt('another session')).result, {
        stopReason: 'end_turn',
      })
      assert.equal(f.posts.length, 0)
      assert.deepEqual((await f.prompt('after opt-in')).result, { stopReason: 'end_turn' })
      assert.match(JSON.stringify(f.posts[0]), /before opt-in/u)
      assert.doesNotMatch(JSON.stringify(f.posts[0]), /another session/u)
      assert.equal(f.posts.length, 2)
      assert.equal(f.toolRequests.length, 1)

      const bad = await fixture(child, route, { voluntary: true, invalidSample: true })

      assert.equal(await bad.prove(true), 'unsupported')
      assert.equal(bad.samples.length, 1)
      assert.deepEqual((await bad.prompt()).result, { stopReason: 'end_turn' })
      assert.equal(bad.posts.length, 0)
      assert.equal(bad.toolRequests.length, 0)
    })
})

test('opted-in native adapters do not negotiate a compatible-worker plan offer', async (t) => {
  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route, { voluntary: true })

      assert.equal(await f.prove(true), 'ok')
      assert.deepEqual((await f.prompt('before the plan offer')).result, { stopReason: 'end_turn' })
      f.offerPlan()
      assert.deepEqual((await f.prompt('after the plan offer')).result, { stopReason: 'end_turn' })
      assert.equal(f.posts.length, 3)
      assert.equal(f.planRequests(), 0)
      assert.deepEqual(f.toolRequests, [{ name: toolCall.name, arguments: toolCall.args }])
      const [first, , followup] = f.posts
      const history = route.card === 'xai' ? followup.input : followup.contents

      assert.match(JSON.stringify(history), /before the plan offer/u)
      const fresh = await fixture(child, route, { voluntary: true })

      assert.equal(await fresh.prove(true), 'ok')
      fresh.offerPlan()
      assert.deepEqual((await fresh.prompt('first turn with an offer')).result, {
        stopReason: 'end_turn',
      })
      assert.equal(fresh.posts.length, 2)
      assert.equal(fresh.planRequests(), 0)
      for (const post of [followup, fresh.posts[0]]) {
        assert.deepEqual(post.tools, first.tools)
        const definitions = JSON.stringify(post.tools)
        const names = [...definitions.matchAll(/"name":"([^"]+)"/gu)].map((match) => match[1])

        assert.deepEqual(names.sort(), [
          'channel_post',
          'channel_read',
          'request_user_decision',
          'update_self',
        ])
      }
    })
})

test('without a Google declaration, even current operation proof leaves chat on the existing route', async (t) => {
  const f = await fixture(t, google, { mode: 'no-google' })

  assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
  assert.deepEqual(f.text(), ['[]', 'prompt'])
  assert.equal(f.posts.length, 0)
})

test('native output refuses significant fragments before display or a follow-up', async (t) => {
  const ordinary = 'Review the fixture-key-for-two-turns example.'
  const credential = 'fixture-key-for-two-turns-Q7z8w0RcJ4n6v3ByPx2t'

  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route, {
        credential,
        replies: [ordinary, credential.slice(-20)],
      })

      assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
      assert.ok((await f.prompt('follow up')).error)
      assert.deepEqual(f.text(), [ordinary])
      assert.equal(f.posts.length, 2)
      assert.ok(JSON.stringify(f.posts[1]).includes(ordinary))
      assert.equal(f.toolRequests.length, 0)
    })
})

test('native output checks assistant history before displaying a follow-up', async (t) => {
  const credential = 'J2r5Cp9x7Kq4sT8g3Rk6jN0w'
  const first = credential.slice(0, 12)

  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route, {
        credential,
        replies: [first, credential.slice(first.length)],
      })

      assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
      assert.ok((await f.prompt('follow up')).error)
      assert.deepEqual(f.text(), [first])
      assert.equal(f.posts.length, 2)
      assert.equal(f.toolRequests.length, 0)
    })
})

test('native output checks previously posted messages before approving a new post', async (t) => {
  const credential = 'J2r5Cp9x7Kq4sT8g3Rk6jN0w'
  const first = credential.slice(0, 12)

  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route, {
        credential,
        replies: [{ post: first }, 'done', { post: credential.slice(first.length) }],
      })

      assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
      assert.ok((await f.prompt('follow up')).error)
      assert.equal(f.posts.length, 3)
      assert.deepEqual(f.toolRequests, [
        { name: toolCall.name, arguments: { channelId, text: first } },
      ])
    })
})

test('selected media receipts do not downgrade native conversations or change their history', async (t) => {
  const attachments = { version: 1, receipt: randomUUID(), turnId: randomUUID() } as const

  for (const route of [grok, google])
    await t.test(route.card, async (child) => {
      const f = await fixture(child, route, { replies: ['a normal reply', 'another normal reply'] })

      assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
      assert.ok((await f.prompt('selected media', attachments)).error)
      assert.equal(f.posts.length, 1)
      assert.deepEqual((await f.prompt('ordinary follow-up')).result, { stopReason: 'end_turn' })
      assert.equal(f.posts.length, 2)
      assert.doesNotMatch(JSON.stringify(f.posts[1]), /selected media/u)
      assert.equal(f.toolRequests.length, 0)
    })
})

test('neither a duplicate provider call nor revocation can rerun the tool or fall back', async (t) => {
  for (const route of [grok, google])
    for (const options of [{ repeat: true }, { revoke: true }])
      await t.test(`${route.card}: ${Object.keys(options)[0]}`, async (child) => {
        const f = await fixture(child, route, options)

        assert.ok((await f.prompt()).error)
        assert.deepEqual(f.text(), [])
        assert.equal(f.toolRequests.length, 1)
        const posts = options.repeat ? 2 : 1

        assert.equal(f.posts.length, posts)
        assert.equal((f.usage()[0]?.modelCalls as ModelCallUsage[])?.length, posts)
        assert.ok((await f.prompt()).error)
        assert.equal(f.posts.length, posts)
        assert.equal(f.toolRequests.length, 1)
      })
})

test('a gateway, own address, missing or stale evidence uses the existing compatible path', async (t) => {
  for (const options of [
    { baseUrl: 'https://example.invalid/gateway' },
    { card: 'other' },
    { mode: 'missing' },
    { mode: 'expired' },
    { mode: 'other-binding' },
    { mode: 'compat-route' },
    { mode: 'no-approval' },
  ] as const)
    await t.test(JSON.stringify(options), async (child) => {
      const f = await fixture(child, grok, options)

      assert.deepEqual((await f.prompt()).result, { stopReason: 'end_turn' })
      assert.deepEqual(f.text(), ['[]', 'prompt'])
      assert.equal(f.posts.length, 0)
      assert.equal(f.toolRequests.length, 0)
    })
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createDecisionClient, OPENROUTER_KEY_ACCOUNT } from './decision-client.ts'
import type { DecisionQuery } from './decision-client.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

import { createDecisionCredentials } from './decision-credentials.ts'
import { testTypeSafeConnection } from './decision-providers.ts'

const scope = {
  sessionId: 'session',
  generation: 1,
  userId: 'person',
  deviceId: 'device',
  conversationId: 'chat',
  mode: 'background',
} as const
const query: DecisionQuery = {
  grant: scope,
  requestId: 'request',
  action: 'click',
  role: 'AXButton',
  label: 'Save',
  floor: 'approval',
  candidates: [
    {
      id: 'c1',
      role: 'AXButton',
      label: 'Save',
      description: 'José@example.test',
      title: 'Rua São Bento 12',
    },
    { id: 'c2', role: 'AXButton', label: 'Cancel', description: '', title: '' },
  ],
}
const data = {
  model: 'typesafe/jev-1.14-20261014',
  answers: {
    candidate: { type: 'choice', choice: 'c1', confidence: 0.9 },
    must_abstain: { type: 'noul', noul: 0.1 },
    needs_approval: { type: 'noul', noul: 0.1 },
  },
}

test('OpenRouter Decisions uses its own key, redacts outbound candidates and preserves the risk floor', async () => {
  let calls = 0
  const client = createDecisionClient({
    current: () => true,
    settings: () => ({ source: 'openrouter', consent: true, availability: 'available' }),
    keychain: {
      get: async (account) => {
        assert.equal(account, OPENROUTER_KEY_ACCOUNT)

        return 'fixture-key'
      },
    },
    cloud: async () => assert.fail('cloud fallback'),
    fetch: async (url, init) => {
      calls++
      assert.equal(url, 'https://openrouter.ai/api/v1/decisions')
      const body = JSON.parse(String(init?.body))

      assert.equal(body.model, JEV_MODELS.openrouter)
      assert.equal(body.state.candidates[0].description, '[redacted]')
      assert.equal(body.state.candidates[0].title, '[redacted]')
      assert.equal(body.state.candidates[0].label, 'save')

      return Response.json(data)
    },
  })

  assert.deepEqual(await client(query, new AbortController().signal), {
    ok: true,
    candidateId: 'c1',
    risk: 'approval',
  })
  assert.equal(calls, 1)
})

test('revoking then regranting consent discards a late OpenRouter answer', async () => {
  let revision = 0
  const config: DecisionConfig = { source: 'openrouter', consent: true, availability: 'available' }
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  let started!: () => void
  const requested = new Promise<void>((resolve) => {
    started = resolve
  })
  const client = createDecisionClient({
    current: () => true,
    settings: () => config,
    consentRevision: () => revision,
    keychain: { get: async () => 'fixture-key' },
    cloud: async () => assert.fail('cloud fallback'),
    fetch: async () => {
      started()
      await wait

      return Response.json(data)
    },
  })
  const pending = client(query, new AbortController().signal)

  await requested
  config.consent = false
  revision++
  config.consent = true
  release()
  assert.deepEqual(await pending, { ok: false, reason: 'offline' })
})

test('an absent and then invalid OpenRouter key never probes another source', async () => {
  let key: string | null = null
  let calls = 0
  const client = createDecisionClient({
    current: () => true,
    settings: () => ({ source: 'openrouter', consent: true, availability: 'available' }),
    keychain: { get: async () => key },
    cloud: async () => assert.fail('cloud fallback'),
    fetch: async (url) => {
      calls++
      assert.equal(url, 'https://openrouter.ai/api/v1/decisions')

      return new Response(null, { status: 401 })
    },
  })
  const signal = new AbortController().signal

  assert.deepEqual(await client(query, signal), { ok: false, reason: 'missing_key' })
  key = 'invalid'
  assert.deepEqual(await client(query, signal), { ok: false, reason: 'invalid_key' })
  assert.equal(calls, 1)
})

const freshSignal = () => new AbortController().signal

function directResponse(
  source: 'gemini' | 'openai',
  probabilities = { c1: 0.9, c2: 0.05, none: 0.05 },
) {
  const choice = { type: 'choice', choice: 'c1', confidence: 0.95 }

  return source === 'gemini'
    ? {
        answers: {
          candidate: { ...choice, probabilities },
          must_abstain: { type: 'noul', noul: 0.1 },
          needs_approval: { type: 'noul', noul: 0.1 },
        },
      }
    : {
        model: JEV_MODELS.openai,
        answers: [
          {
            ...choice,
            name: 'candidate',
            probabilities: Object.entries(probabilities).map(([value, probability]) => ({
              value,
              probability,
            })),
          },
          { type: 'predicate', name: 'must_abstain', probability: 0.1 },
          { type: 'predicate', name: 'needs_approval', probability: 0.1 },
        ],
      }
}

for (const source of ['gemini', 'openai'] as const) {
  function client(send: typeof fetch, key: string | null = 'native-test-secret') {
    return createDecisionClient({
      settings: () => ({ source, consent: true, availability: 'available' }),
      current: () => true,
      cloud: async () => assert.fail('cloud fallback'),
      keychain: {
        get: async (account) => {
          assert.equal(
            account,
            source === 'gemini' ? 'SKYBERGA_GEMINI_API_KEY' : 'SKYBERGA_OPENAI_API_KEY',
          )

          return key
        },
      },
      fetch: send,
    })
  }
  test(source + ' rejects a distribution whose total is 2.70', async () => {
    const run = client(async () =>
      Response.json(
        directResponse(source, {
          c1: 0.91,
          c2: 0.9,
          none: 0.89,
        }),
      ),
    )

    assert.deepEqual(await run({ ...query, floor: 'allow' }, freshSignal()), {
      ok: false,
      reason: source + '_failed',
    })
  })

  test(
    source + ' accepts the inclusive probability limits and rejects values just outside',
    async () => {
      for (const none of [0.04499, 0.045, 0.055, 0.05501]) {
        const run = client(async () =>
          Response.json(directResponse(source, { c1: 0.91, c2: 0.04, none })),
        )
        const result = await run({ ...query, floor: 'allow' }, freshSignal())

        assert.deepEqual(
          result,
          none >= 0.045 && none <= 0.055
            ? { ok: true, candidateId: 'c1', risk: 'allow' }
            : { ok: false, reason: source + '_failed' },
        )
      }
    },
  )

  test(source + ' retains small probability rounding and allows a valid choice', async () => {
    const run = client(async () =>
      Response.json(
        directResponse(source, {
          c1: 0.91,
          c2: 0.04,
          none: 0.049,
        }),
      ),
    )

    assert.deepEqual(await run({ ...query, floor: 'allow' }, freshSignal()), {
      ok: true,
      candidateId: 'c1',
      risk: 'allow',
    })
  })

  test(source + ' reports missing_key if the selected Mexerica key disappears', async () => {
    const dedicated = {
      get: async () => assert.fail('dedicated key fallback'),
      has: async () => true,
    }
    const keys = createDecisionCredentials(dedicated, {
      at: () => ({
        account: source,
        saved: {
          baseUrl:
            source === 'gemini'
              ? 'https://generativelanguage.googleapis.com'
              : 'https://api.openai.com',
        },
        oauth: false,
      }),
      store: { has: async () => false, get: async () => assert.fail('missing key read') },
    })
    const run = createDecisionClient({
      settings: () => ({ source, consent: true, availability: 'available' }),
      current: () => true,
      cloud: async () => assert.fail('cloud fallback'),
      fetch: async () => assert.fail('request without selected key'),
      keychain: dedicated,
      readKey: (provider, current) =>
        keys.read(provider, { source, consent: true, reuseMexericaKey: true }, current),
    })

    assert.deepEqual(await run(query, freshSignal()), {
      ok: false,
      reason: source + '_missing_key',
    })
  })

  test(
    source + ' sends only redacted AX metadata and normalizes calibrated decisions',
    async () => {
      const run = client(async (url, init) => {
        const expected =
          source === 'gemini'
            ? 'https://generativelanguage.googleapis.com/v1beta/decisions'
            : 'https://api.openai.com/v1/decisions'

        assert.equal(url, expected)
        assert.equal(init?.method, 'POST')
        assert.equal(init?.redirect, 'error')
        const headers = new Headers(init.headers)
        const body = JSON.parse(String(init.body))

        assert.equal(body.model, JEV_MODELS[source])
        assert.equal(
          headers.get('x-goog-api-key'),
          source === 'gemini' ? 'native-test-secret' : null,
        )
        assert.equal(
          headers.get('authorization'),
          source === 'openai' ? 'Bearer native-test-secret' : null,
        )
        assert.deepEqual(Object.keys(body), ['model', 'input', 'questions'])
        const input = JSON.parse(body.input)

        assert.equal(input.role, 'AXButton')
        assert.equal(input.candidates[0].label, 'save')
        assert.equal(input.candidates[0].description, '[redacted]')
        assert.equal(input.candidates[0].title, '[redacted]')
        assert.equal(input.grant, undefined)
        if (source === 'gemini') {
          assert.deepEqual(
            Object.values<{ type: string }>(body.questions).map((question) => question.type),
            ['choice', 'noul', 'noul'],
          )
        } else {
          assert.deepEqual(
            body.questions.map((question: { type: string }) => question.type),
            ['choice', 'predicate', 'predicate'],
          )
          assert.deepEqual(
            body.questions[0].choices.map((choice: { value: string }) => choice.value),
            ['c1', 'c2', 'none'],
          )
        }

        return Response.json(directResponse(source))
      })

      assert.deepEqual(await run(query, freshSignal()), {
        ok: true,
        candidateId: 'c1',
        risk: 'approval',
      })
    },
  )

  test(source + ' maps a missing dedicated key without a request', async () => {
    const run = client(async () => assert.fail('request without key'), null)

    assert.deepEqual(await run(query, freshSignal()), {
      ok: false,
      reason: source + '_missing_key',
    })
  })
  for (const [status, code] of [
    [401, 'invalid_key'],
    [503, 'unavailable'],
  ] as const) {
    test(source + ' maps HTTP ' + status + ' without trying another source', async () => {
      let calls = 0
      const run = client(async () => {
        calls++

        return new Response(null, { status })
      })

      assert.deepEqual(await run(query, freshSignal()), { ok: false, reason: source + '_' + code })
      assert.equal(calls, 1)
    })
  }
  test(source + ' maps a timed-out request to source-specific unavailability', async () => {
    const run = createDecisionClient({
      settings: () => ({ source, consent: true, availability: 'available' }),
      current: () => true,
      cloud: async () => assert.fail('cloud fallback'),
      keychain: { get: async () => 'fixture' },
      timeoutMs: 10,
      fetch: async (_url, init) => {
        const deadline = init?.signal

        assert.ok(deadline)
        const guard = setTimeout(() => assert.fail('timeout failed'), 500)

        try {
          await new Promise<void>((resolve) =>
            deadline.addEventListener('abort', () => resolve(), { once: true }),
          )

          return Response.json(directResponse(source))
        } finally {
          clearTimeout(guard)
        }
      },
    })

    assert.deepEqual(await run(query, freshSignal()), {
      ok: false,
      reason: source + '_unavailable',
    })
  })
  test(source + ' rejects a valid response shape from the wrong model', async () => {
    const other = source === 'gemini' ? JEV_MODELS.openai : JEV_MODELS.gemini
    const run = client(async () => Response.json({ ...directResponse(source), model: other }))

    assert.deepEqual(await run(query, freshSignal()), { ok: false, reason: source + '_failed' })
  })
  test(source + ' discards a late result after revoke and regrant', async () => {
    const sending = deferred<void>()
    const release = deferred<void>()
    let revision = 0
    const run = createDecisionClient({
      settings: () => ({ source, consent: true, availability: 'available' }),
      current: () => true,
      consentRevision: () => revision,
      cloud: async () => assert.fail('cloud fallback'),
      keychain: { get: async () => 'fixture' },
      fetch: async () => {
        sending.resolve()
        await release.promise

        return Response.json(directResponse(source))
      },
    })
    const pending = run(query, freshSignal())

    await sending.promise
    revision += 2
    release.resolve()
    assert.deepEqual(await pending, { ok: false, reason: source + '_unavailable' })
  })
}

test('Gemini restricts a configured base before retrieving a key or sending metadata', async () => {
  for (const base of [
    'http://generativelanguage.googleapis.com',
    'https://127.0.0.1:443',
    'https://169.254.169.254',
    'https://generativelanguage.googleapis.com@host.test',
    'https://generativelanguage.googleapis.com.host.test',
    'https://generativelanguage.googleapis.com/?forward=host.test',
  ]) {
    const run = createDecisionClient({
      settings: () => ({ source: 'gemini', consent: true, availability: 'available' }),
      current: () => true,
      geminiBase: () => base,
      cloud: async () => assert.fail('cloud fallback'),
      keychain: { get: async () => assert.fail('key read for a refused endpoint') },
      fetch: async () => assert.fail('request to untrusted endpoint'),
    })

    assert.deepEqual(await run(query, freshSignal()), { ok: false, reason: 'gemini_unavailable' })
  }
})

test('all five origins make one isolated request on provider failure', async () => {
  for (const [source, expected] of [
    ['cloud', 'cloud'],
    ['byok', 'https://api.typesafe.ai/v1/systemone'],
    ['openrouter', 'https://openrouter.ai/api/v1/decisions'],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta/decisions'],
    ['openai', 'https://api.openai.com/v1/decisions'],
  ] as const) {
    const calls: string[] = []
    const config: DecisionConfig = { source, consent: true, availability: 'available' }
    const run = createDecisionClient({
      settings: () => config,
      current: () => true,
      geminiBase: () => 'https://generativelanguage.googleapis.com/v1beta/',
      cloud: async () => {
        calls.push('cloud')

        return new Response(null, { status: 503 })
      },
      keychain: { get: async () => 'fixture' },
      fetch: async (url) => {
        calls.push(String(url))

        return new Response(null, { status: 503 })
      },
    })

    assert.equal((await run(query, freshSignal())).ok, false)
    assert.deepEqual(calls, [expected])
  }
})

test('Gemini HTTP 400 API_KEY_INVALID is classified in the decision client and connection probe', async () => {
  const fetchInvalid: typeof fetch = async () =>
    Response.json(
      {
        error: { details: [{ reason: 'API_KEY_INVALID' }] },
      },
      { status: 400 },
    )
  const run = createDecisionClient({
    settings: () => ({ source: 'gemini', consent: true, availability: 'available' }),
    current: () => true,
    cloud: async () => assert.fail('cloud fallback'),
    keychain: { get: async () => 'fixture' },
    fetch: fetchInvalid,
  })

  assert.deepEqual(await run(query, freshSignal()), { ok: false, reason: 'gemini_invalid_key' })
  assert.deepEqual(await testTypeSafeConnection('fixture', fetchInvalid, 'gemini'), {
    ok: false,
    reason: 'gemini_invalid_key',
    status: 400,
  })
})

test('Gemini Decision 2 pins gemini-decision-2 and accepts inclusive 0.0 and 1.0 probabilities', async () => {
  let requestedModel = ''
  const fetchDecision2: typeof fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}')) as { model?: string }

    requestedModel = parsed.model ?? ''

    return Response.json({
      answers: {
        candidate: {
          type: 'choice',
          choice: 'c1',
          confidence: 1.0,
          probabilities: { c1: 1.0, c2: 0.0, none: 0.0 },
        },
        must_abstain: { type: 'noul', noul: 0.0 },
        needs_approval: { type: 'noul', noul: 0.0 },
      },
    })
  }
  const run = createDecisionClient({
    settings: () => ({ source: 'gemini', consent: true, availability: 'available' }),
    current: () => true,
    cloud: async () => assert.fail('cloud fallback'),
    keychain: { get: async () => 'fixture' },
    fetch: fetchDecision2,
  })
  const reply = await run(query, freshSignal())

  assert.equal(requestedModel, 'gemini-decision-2')
  assert.deepEqual(reply, { ok: true, candidateId: 'c1', risk: 'approval' })
})

test('OpenRouter sends Gemini Decision 2 with state and pinned questions, rejects swapped models and malformed probabilities', async () => {
  const model = 'google/gemini-decision-2'
  let returned: string | undefined = model
  let probabilities: unknown = { c1: 1, c2: 0, none: 0 }
  const sent: unknown[] = []
  const client = createDecisionClient({
    current: () => true,
    settings: () => ({ source: 'openrouter', model, consent: true, availability: 'available' }),
    keychain: { get: async () => 'fixture' },
    cloud: async () => assert.fail('cloud fallback'),
    fetch: async (url, init) => {
      const body = JSON.parse(String(init?.body))

      sent.push([
        url,
        init?.method,
        body.model,
        body.state.role,
        body.questions.candidate.type,
        body.questions.must_abstain.type,
      ])

      return Response.json({
        model: returned,
        answers: {
          candidate: { ...data.answers.candidate, confidence: 1, probabilities },
          must_abstain: { type: 'noul', noul: 0 },
          needs_approval: { type: 'noul', noul: 1 },
        },
      })
    },
  })
  const run = () => client(query, new AbortController().signal)
  const success = { ok: true, candidateId: 'c1', risk: 'approval' }

  assert.deepEqual(await run(), success)
  assert.deepEqual(sent, [
    ['https://openrouter.ai/api/v1/decisions', 'POST', model, 'AXButton', 'choice', 'noul'],
  ])
  returned = model + '-20261216'
  for (probabilities of [undefined, { c1: 0.995, c2: 0, none: 0 }, { c1: 1, c2: 0.005, none: 0 }])
    assert.deepEqual(await run(), success)
  for (probabilities of [
    null,
    { c1: 1, c2: 0.006, none: 0 },
    { c1: 0.994, c2: 0, none: 0 },
    { c1: 1, c2: 0 },
  ])
    assert.deepEqual(await run(), { ok: false, reason: 'offline' })
  probabilities = undefined
  for (returned of [
    undefined,
    data.model,
    JEV_MODELS.openrouter,
    JEV_MODELS.gemini,
    model + '-latest',
  ])
    assert.deepEqual(await run(), { ok: false, reason: 'offline' })
  assert.equal(sent.length, 13)
})

test('OpenRouter probe requires the selected model, including on dated answers', async () => {
  const openrouterModel = 'google/gemini-decision-2'
  const probe = (model: string) =>
    testTypeSafeConnection(
      'fixture',
      async (_url, init) => {
        const body = JSON.parse(String(init?.body))

        assert.equal(body.model, openrouterModel)

        return Response.json({ model, answers: { probe: { type: 'noul', noul: 1 } } })
      },
      'openrouter',
      { openrouterModel },
    )
  const good = await probe(openrouterModel + '-20261216')

  assert.ok(good.ok && good.model === openrouterModel)
  assert.equal((await probe(data.model)).ok, false)
})

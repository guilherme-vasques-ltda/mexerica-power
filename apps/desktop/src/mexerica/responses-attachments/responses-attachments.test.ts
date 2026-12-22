import assert from 'node:assert/strict'
import { test } from 'node:test'

import { offerFor, PrepareError, prepareConsent, resetConnectionTests } from './consent-flow.ts'
import { parseCapability, parseInspected, parseProof, SEND_META_KEY } from './contract.ts'
import {
  formatClock,
  isCandidatePath,
  parseClock,
  rangeIssue,
  sentBytes,
  totalIssue,
} from './selection.ts'

import type { ConsentContext } from './consent-flow.ts'
import type { InspectedAttachment, Limits, ResponsesAttachmentsWindowApi } from './contract.ts'
import type { Picked } from './selection.ts'

const limits: Limits = { count: 4, bytes: 25_000_000, audioMs: 1_200_000 }
const context: ConsentContext = {
  instanceId: 'inst-1',
  teamId: 'team-1',
  conversationId: 'conv-1',
  model: 'gpt-6.3-astra',
  modelLabel: 'GPT-6.3 Astra',
  provider: 'OpenAI',
}
const pdf: InspectedAttachment = {
  id: 'a',
  version: 'v1',
  name: 'contrato.pdf',
  size: 2_000_000,
  kind: 'pdf',
  pageCount: 40,
}
const wav: InspectedAttachment = {
  id: 'b',
  version: 'v1',
  name: 'reuniao.wav',
  size: 40_000_000,
  kind: 'audio',
  durationMs: 3_600_000,
}
const pick = (file: InspectedAttachment, range: Picked['range']): Picked => ({
  path: `/tmp/${file.name}`,
  file,
  range,
})

test('capability: only version 1 with sane limits, never looser than the host seam', () => {
  assert.equal(parseCapability(undefined), null)
  assert.equal(parseCapability({ version: 2, limits }), null)
  assert.equal(parseCapability({ version: 1 }), null)
  assert.equal(parseCapability({ version: 1, limits: { ...limits, count: 0 } }), null)
  assert.equal(parseCapability({ version: 1, limits: { ...limits, bytes: '25' } }), null)
  assert.deepEqual(
    parseCapability({ version: 1, limits: { count: 9, bytes: 9e9, audioMs: 9e9 } }),
    {
      version: 1,
      limits,
    },
  )
})

test('inspection: PDF and audio pass, anything odd stays out', () => {
  assert.deepEqual(parseInspected({ ok: true, ...pdf }), { ok: true, file: pdf })
  assert.deepEqual(parseInspected({ ok: true, ...wav }), { ok: true, file: wav })
  assert.deepEqual(parseInspected({ ok: false, issue: 'invalid_media' }), {
    ok: false,
    issue: 'invalid_media',
  })
  assert.deepEqual(parseInspected({ ok: false, issue: 'boom' }), {
    ok: false,
    issue: 'unavailable',
  })
  assert.deepEqual(parseInspected({ ...pdf, size: 0 }), { ok: false, issue: 'invalid_media' })
  assert.deepEqual(parseInspected({ ...pdf, pageCount: 0 }), { ok: false, issue: 'unsupported' })
  assert.deepEqual(parseInspected({ ...wav, kind: 'video' }), { ok: false, issue: 'unsupported' })
  assert.deepEqual(parseInspected(null), { ok: false, issue: 'unavailable' })
})

test('ranges: a PDF goes whole, times stay in the original, clips up to 20 minutes', () => {
  assert.equal(rangeIssue({ kind: 'pdf', firstPage: 1, lastPage: 40, pageCount: 40 }, limits), null)
  for (const [firstPage, lastPage] of [
    [0, 3],
    [1, 39],
    [3, 40],
    [5, 41],
    [6, 5],
  ])
    assert.equal(rangeIssue({ kind: 'pdf', firstPage, lastPage, pageCount: 40 }, limits), 'pages')
  const audio = { kind: 'audio', durationMs: 3_600_000 } as const

  assert.equal(rangeIssue({ ...audio, startMs: 600_000, endMs: 1_800_000 }, limits), null)
  assert.equal(rangeIssue({ ...audio, startMs: 0, endMs: 1_200_001 }, limits), 'clip')
  assert.equal(rangeIssue({ ...audio, startMs: 10, endMs: 10 }, limits), 'time')
  assert.equal(rangeIssue({ ...audio, startMs: -1, endMs: 10 }, limits), 'time')
  assert.equal(rangeIssue({ ...audio, startMs: 0, endMs: 3_600_001 }, limits), 'time')
})

test('totals: up to 4 attachments and 25 MB, a clip counts only its part', () => {
  const whole = { kind: 'pdf', firstPage: 1, lastPage: 40, pageCount: 40 } as const
  const clip = { kind: 'audio', startMs: 0, endMs: 1_200_000, durationMs: 3_600_000 } as const

  assert.equal(sentBytes(pick(wav, clip)), Math.ceil(40_000_000 / 3))
  assert.equal(totalIssue([pick(pdf, whole), pick(wav, clip)], limits), null)
  assert.equal(
    totalIssue(
      Array.from({ length: 5 }, () => pick(pdf, whole)),
      limits,
    ),
    'count',
  )
  assert.equal(totalIssue([pick({ ...pdf, size: 25_000_001 }, whole)], limits), 'bytes')
})

test('clock text: m:ss and h:mm:ss in both directions', () => {
  assert.equal(parseClock('12:30'), 750_000)
  assert.equal(parseClock('1:02:03'), 3_723_000)
  assert.equal(parseClock('1:60'), null)
  assert.equal(parseClock('abc'), null)
  assert.equal(parseClock('5'), null)
  assert.equal(formatClock(750_000), '12:30')
  assert.equal(formatClock(3_723_400, true), '1:02:04')
  assert.ok(
    isCandidatePath('/x/Relatório.PDF') && isCandidatePath('a.wav') && !isCandidatePath('a.mp3'),
  )
})

function fakeApi(
  over: Partial<Record<keyof ResponsesAttachmentsWindowApi, (...a: never[]) => unknown>> = {},
) {
  const calls: { name: string; args: unknown[] }[] = []
  const record =
    (name: keyof ResponsesAttachmentsWindowApi, fn: (...a: never[]) => unknown) =>
    async (...args: unknown[]) => {
      calls.push({ name, args })

      return fn(...(args as never[]))
    }
  const inspectFake = (path: string) => {
    if (path.endsWith('.pdf')) return { ok: true, ...pdf }

    return path.includes('stereo') ? { ok: false, issue: 'invalid_media' } : { ok: true, ...wav }
  }
  const api = {
    mexericaResponsesAttachmentsCapability: record(
      'mexericaResponsesAttachmentsCapability',
      over.mexericaResponsesAttachmentsCapability ?? (() => ({ version: 1, limits })),
    ),
    mexericaInspectResponsesAttachments: record(
      'mexericaInspectResponsesAttachments',
      over.mexericaInspectResponsesAttachments ?? ((paths: string[]) => paths.map(inspectFake)),
    ),
    mexericaPrepareResponsesAttachments: record(
      'mexericaPrepareResponsesAttachments',
      over.mexericaPrepareResponsesAttachments ?? (() => ({ receipt: 'r-123', expiresAt: 1 })),
    ),
    ...(over.mexericaProveOriginalPdf && {
      mexericaProveOriginalPdf: record('mexericaProveOriginalPdf', over.mexericaProveOriginalPdf),
    }),
  } as ResponsesAttachmentsWindowApi

  return { api, calls }
}

test('offer: an old host or no PDF/WAV keeps the old flow without asking', async () => {
  const { api, calls } = fakeApi()

  assert.equal(await offerFor(['/a.png', '/b.txt'], context, api), null)
  assert.equal(calls.length, 0)
  assert.equal(await offerFor(['/a.pdf'], context, null), null)
  assert.equal(await offerFor(['/a.pdf'], context, {}), null)
  assert.equal(
    await offerFor(
      ['/a.pdf'],
      context,
      fakeApi({ mexericaResponsesAttachmentsCapability: () => null }).api,
    ),
    null,
  )
  assert.equal(
    await offerFor(
      ['/a.pdf'],
      context,
      fakeApi({
        mexericaResponsesAttachmentsCapability: () => {
          throw new Error('x')
        },
      }).api,
    ),
    null,
  )
  const unreadable = await offerFor(['/stereo.wav'], context, api)

  assert.ok(unreadable && unreadable !== 'cancelled')
  assert.deepEqual(unreadable.picked, [])
  assert.equal(unreadable.skipped[0]?.issue, 'invalid_media')
})

test('refusing native inspection cancels instead of offering the old upload', async () => {
  const { api } = fakeApi({ mexericaInspectResponsesAttachments: () => null })

  assert.equal(await offerFor(['/a.pdf'], context, api), 'cancelled')
})

test('offer: reads only through the host and starts with whole PDF and first 20 minutes', async () => {
  const { api, calls } = fakeApi()
  const offer = await offerFor(['/doc.pdf', '/photo.png', '/talk.wav', '/stereo.wav'], context, api)

  assert.ok(offer && offer !== 'cancelled')
  assert.deepEqual(calls[0], {
    name: 'mexericaResponsesAttachmentsCapability',
    args: ['inst-1', 'gpt-6.3-astra', { teamId: 'team-1', chatId: 'conv-1' }],
  })
  assert.deepEqual(calls[1], {
    name: 'mexericaInspectResponsesAttachments',
    args: [['/doc.pdf', '/talk.wav', '/stereo.wav']],
  })
  assert.deepEqual(
    offer.picked.map((p) => p.range),
    [
      { kind: 'pdf', firstPage: 1, lastPage: 40, pageCount: 40 },
      { kind: 'audio', startMs: 0, endMs: 1_200_000, durationMs: 3_600_000 },
    ],
  )
  // Any other file is listed too: a turn with a receipt carries no other attachment.
  assert.deepEqual(offer.skipped, [
    { path: '/photo.png', name: 'photo.png', issue: 'unsupported' },
    { path: '/stereo.wav', name: 'stereo.wav', issue: 'invalid_media' },
  ])
})

test('prepare: sends the message and selected ids, versions and ranges, but no file data', async () => {
  const { api, calls } = fakeApi()
  const range = { kind: 'pdf', firstPage: 1, lastPage: 40, pageCount: 40 } as const
  const meta = await prepareConsent(
    [pick(pdf, range)],
    context,
    'This question',
    api,
    () => 'turn-9',
  )

  assert.equal(SEND_META_KEY, 'mexerica/responsesAttachments')
  assert.deepEqual(meta, { version: 1, receipt: 'r-123', turnId: 'turn-9' })
  assert.deepEqual(calls.at(-1)?.args, [
    {
      instanceId: 'inst-1',
      teamId: 'team-1',
      conversationId: 'conv-1',
      turnId: 'turn-9',
      model: 'gpt-6.3-astra',
      prompt: 'This question',
      selections: [{ id: 'a', version: 'v1', range }],
    },
  ])
  assert.ok(!JSON.stringify(calls).includes('contrato.pdf'))
})

test('prepare: host refusals become plain issues, never a silent send', async () => {
  const refuse = (code: unknown) =>
    fakeApi({
      mexericaPrepareResponsesAttachments: () => {
        throw Object.assign(new Error('x'), { code })
      },
    }).api
  const one = [pick(pdf, { kind: 'pdf', firstPage: 1, lastPage: 40, pageCount: 40 })]

  for (const [code, issue] of [
    ['consent_required', 'consent_required'],
    ['limit', 'limit'],
    ['weird', 'unavailable'],
  ])
    await assert.rejects(
      prepareConsent(one, context, 'Question', refuse(code)),
      (err: unknown) => err instanceof PrepareError && err.issue === issue,
    )
  await assert.rejects(
    prepareConsent(
      one,
      context,
      'Question',
      fakeApi({ mexericaPrepareResponsesAttachments: () => ({}) }).api,
    ),
    PrepareError,
  )
  await assert.rejects(
    prepareConsent(one, context, 'Question', {}),
    (err: unknown) => err instanceof PrepareError && err.issue === 'unsupported',
  )
  const { api, calls } = fakeApi()
  const pages = [pick(pdf, { kind: 'pdf', firstPage: 3, lastPage: 7, pageCount: 40 })]

  await assert.rejects(
    prepareConsent(pages, context, 'Question', api),
    (err: unknown) => err instanceof PrepareError && err.issue === 'unsupported',
  )
  assert.equal(calls.filter((c) => c.name === 'mexericaPrepareResponsesAttachments').length, 0)
})

const claude: ConsentContext = {
  ...context,
  model: 'claude-opus-5-5',
  modelLabel: 'Claude Opus 5.5',
  provider: 'Anthropic',
}
const pdfLimits = { count: 1, bytes: 32_000_000, audioMs: 0, pages: 100 }
const originalPdf = (over: Record<string, unknown> = {}) => ({
  version: 2,
  mimeTypes: ['application/pdf'],
  limits: pdfLimits,
  destination: { provider: 'anthropic', model: 'claude-opus-5-5', payer: 'connected-account' },
  ...over,
})

test('capability v2: one whole PDF to the named provider, model and paying account', () => {
  assert.deepEqual(parseCapability(originalPdf(), 'claude-opus-5-5'), {
    version: 2,
    limits: { ...pdfLimits, bytes: 25_000_000 },
    destination: { provider: 'anthropic', model: 'claude-opus-5-5', payer: 'connected-account' },
  })
  for (const bad of [
    { mimeTypes: ['application/pdf', 'audio/wav'] },
    { mimeTypes: undefined },
    { limits: { ...pdfLimits, count: 2 } },
    { limits: { ...pdfLimits, audioMs: 1 } },
    { limits: { ...pdfLimits, pages: 0 } },
    { limits: { ...pdfLimits, pages: undefined } },
    { destination: { provider: 'openai', model: 'claude-opus-5-5', payer: 'connected-account' } },
    { destination: { provider: 'google', model: 'claude-opus-5-5', payer: 'mexerica' } },
    { destination: undefined },
  ])
    assert.equal(parseCapability(originalPdf(bad), 'claude-opus-5-5'), null)
  assert.equal(parseCapability(originalPdf(), 'gemini-3-pro'), null)
  assert.deepEqual(
    ['ok', 'cancelled', 'route', 'unsupported', 'boom'].map((status) => parseProof({ status })),
    ['ok', 'cancelled', 'route', 'unsupported', 'unsupported'],
  )
  assert.equal(parseProof('ok'), 'unsupported')
})

test('ranges v2: a PDF past the connection page limit stays out', () => {
  const v2 = { ...pdfLimits, bytes: 25_000_000 }

  assert.equal(rangeIssue({ kind: 'pdf', firstPage: 1, lastPage: 100, pageCount: 100 }, v2), null)
  assert.equal(
    rangeIssue({ kind: 'pdf', firstPage: 1, lastPage: 101, pageCount: 101 }, v2),
    'page_limit',
  )
  assert.equal(rangeIssue({ kind: 'pdf', firstPage: 1, lastPage: 9, pageCount: 101 }, v2), 'pages')
})

function provingApi(statuses: unknown[], afterProof: unknown = originalPdf()) {
  let proved = false
  const fake = fakeApi({
    mexericaResponsesAttachmentsCapability: () => (proved ? afterProof : null),
    mexericaProveOriginalPdf: () => {
      const status = statuses.shift()

      proved = status === 'ok'

      return { status }
    },
  })

  return { ...fake, proofs: () => fake.calls.filter((c) => c.name === 'mexericaProveOriginalPdf') }
}

test('offer v2: the test runs once, then the PDF goes to the named connection', async () => {
  resetConnectionTests()
  const { api, calls, proofs } = provingApi(['ok'])
  const offer = await offerFor(['/doc.pdf', '/talk.wav'], claude, api)

  assert.ok(offer && typeof offer === 'object')
  assert.deepEqual(proofs()[0]?.args, [
    { instanceId: 'inst-1', model: 'claude-opus-5-5', teamId: 'team-1', chatId: 'conv-1' },
  ])
  assert.equal(calls.filter((c) => c.name === 'mexericaResponsesAttachmentsCapability').length, 2)
  assert.deepEqual(offer.destination, {
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    payer: 'connected-account',
  })
  assert.equal(offer.limits.pages, 100)
  assert.deepEqual(
    offer.picked.map((p) => p.file.kind),
    ['pdf'],
  )
  assert.deepEqual(offer.skipped, [{ path: '/talk.wav', name: 'reuniao.wav', issue: 'pdf_only' }])
})

test('a private Bot topic offers nothing: no inspection and no connection test', async () => {
  resetConnectionTests()
  const topic = { ...claude, topic: true }
  const readable = fakeApi()

  assert.equal(
    await offerFor(['/doc.pdf'], { ...context, topic: true }, readable.api),
    'topic_unavailable',
  )
  assert.deepEqual(
    readable.calls.map((c) => c.name),
    ['mexericaResponsesAttachmentsCapability'],
  )
  const untested = provingApi(['ok'])

  assert.equal(await offerFor(['/doc.pdf'], topic, untested.api), null)
  assert.equal(untested.proofs().length, 0)
})

test('offer v2: a declined or failed test keeps the draft and is not asked again', async () => {
  resetConnectionTests()
  const declined = provingApi(['cancelled'])

  assert.equal(await offerFor(['/doc.pdf'], claude, declined.api), 'test_declined')
  assert.equal(await offerFor(['/doc.pdf'], claude, declined.api), null)
  assert.equal(declined.proofs().length, 1)

  resetConnectionTests()
  for (const status of ['unsupported', 'boom']) {
    const failed = provingApi([status])

    assert.equal(await offerFor(['/doc.pdf'], claude, failed.api), 'test_failed')
    resetConnectionTests()
  }
  const thrown = fakeApi({
    mexericaResponsesAttachmentsCapability: () => null,
    mexericaProveOriginalPdf: () => {
      throw new Error('x')
    },
  })

  assert.equal(await offerFor(['/doc.pdf'], claude, thrown.api), 'test_failed')

  resetConnectionTests()
  const noV2 = provingApi(['ok'], null)

  assert.equal(await offerFor(['/doc.pdf'], claude, noV2.api), 'test_failed')
  resetConnectionTests()
})

test('offer v2: route and non-PDF sends keep the old flow without a test', async () => {
  resetConnectionTests()
  const routed = provingApi(['route', 'route'])

  assert.equal(await offerFor(['/doc.pdf'], claude, routed.api), null)
  assert.equal(await offerFor(['/doc.pdf'], claude, routed.api), null)
  assert.equal(routed.proofs().length, 2)

  const audio = provingApi(['ok'])

  assert.equal(await offerFor(['/talk.wav'], claude, audio.api), null)
  assert.equal(audio.proofs().length, 0)

  const openai = provingApi(['ok'])
  const v1 = fakeApi({
    mexericaProveOriginalPdf: openai.api.mexericaProveOriginalPdf as never,
  })
  const offer = await offerFor(['/doc.pdf'], context, v1.api)

  assert.ok(offer && typeof offer === 'object')
  assert.equal(offer.destination, undefined)
  assert.equal(openai.proofs().length, 0)
  resetConnectionTests()
})

test('prepare v2: asks the host for version 2, for one PDF on the same model only', async () => {
  const { api, calls } = fakeApi()
  const range = { kind: 'pdf', firstPage: 1, lastPage: 40, pageCount: 40 } as const
  const destination = {
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    payer: 'connected-account',
  } as const

  await prepareConsent([pick(pdf, range)], claude, 'Q', api, () => 'turn-2', destination)
  assert.deepEqual(calls.at(-1)?.args, [
    {
      instanceId: 'inst-1',
      teamId: 'team-1',
      conversationId: 'conv-1',
      turnId: 'turn-2',
      model: 'claude-opus-5-5',
      prompt: 'Q',
      selections: [{ id: 'a', version: 'v1', range }],
      capabilityVersion: 2,
    },
  ])
  const before = calls.length

  await assert.rejects(
    prepareConsent([pick(pdf, range)], context, 'Q', api, undefined, destination),
    (err: unknown) => err instanceof PrepareError && err.issue === 'unsupported',
  )
  await assert.rejects(
    prepareConsent([pick(pdf, range), pick(pdf, range)], claude, 'Q', api, undefined, destination),
    PrepareError,
  )
  assert.equal(calls.length, before)
})

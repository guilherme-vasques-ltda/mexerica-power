// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { messageWrites } from '@/lib/agent/db/transcript-message-writes'
import { captureToolIntent, captureToolResult } from '@/lib/agent/journal-capture/events'
import { mintPreviewMcpToken, redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { redactStreamedUpdates } from '@/lib/claude-code-preview/streamed-token-redaction'
import { mintRuntimeSkillsToken } from '@/lib/claude-code-preview/runtime-skills-token'
import { toolResult } from '@/lib/mcp/protocol'
import { redactTokenShapesSync } from '@/lib/secrets/scan'
import { decodedText } from '@/mexerica/secrets/decoded-text'
import { PROVIDER_STARTS } from '@/mexerica/secrets/provider-shapes'

import type { JournalContext } from '@/lib/agent/journal-capture/events'
import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-updates'

// Split so that no whole key shape is written in this file.
const KEYS: Record<string, string> = {
  aws: ['AKIA', 'QWERTYUIOPASDFGH'].join(''),
  github: ['ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'].join(''),
  nuphos: ['nup_', 'abcdefghijklmnopqrst12'].join(''),
  slack: ['xoxb-', '123456789012-abcdef'].join(''),
  supabase: ['sbp_', '0123456789abcdef'.repeat(2), '01234567'].join(''),
  supabaseOauth: ['sbp_', 'oauth_', '0123456789abcdef'.repeat(2), '01234567'].join(''),
  supabaseSecret: ['sb_', 'secret_', 'Ab1_cD2-eF3gH4iJ5kL6mN', '_7oP8qR9s'].join(''),
  sk: ['sk-', 'abcdefghij1234567890ab'].join(''),
  openai: ['sk-', 'proj-', 'Ab1_cD2-', 'eF3gH4iJ5kL6mN7oP8qR9'].join(''),
  service: ['sk-', 'svcacct-', 'Ab1_cD2-', 'eF3gH4iJ5kL6mN7oP8qR9'].join(''),
  anthropic: ['sk-', 'ant-api03-', 'Ab1_cD2-', 'eF3gH4iJ5kL6mN7oP8qR9-AA'].join(''),
  openrouter: ['sk-', 'or-v1-', '0123456789abcdef'.repeat(4)].join(''),
  google: ['AIza', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'].join(''),
  bearer: ['Bearer ', 'abcDEF123456ghiJKL789012mno'].join(''),
  projectHex: ['sk-', 'proj-', '0123456789abcdef'.repeat(3)].join(''),
  telegram: ['1234567890', ':AA', 'Ab1_cD2-eF3gH4iJ5kL6mN7oP8qR9sT0uV1w'].join(''),
  telegramUrl: ['bot1234567890', '%3AAA', 'Ab1_cD2-eF3gH4iJ5kL6mN7oP8qR9sT0uV1w'].join(''),
  sendgrid: ['SG', 'Ab1_cD2-eF3gH4iJ5kL6mN', 'aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2yZ3aB4c'].join(
    '.',
  ),
  npm: ['npm_', 'aB1cD2'.repeat(6)].join(''),
  githubPat: ['github_', 'pat_', 'a1B2c3D4e5F6g7H8i9J0k1', '_', 'a1B2'.repeat(14), 'c3D'].join(''),
  gitlab: ['glpat-', 'aB1_cD2-eF3gH4iJ5kL6'].join(''),
  linear: ['lin_', 'api_', 'a1B2'.repeat(10)].join(''),
  stripe: ['sk_', 'live_', 'a1B2'.repeat(6)].join(''),
  stripeRestricted: ['rk_', 'test_', 'a1B2'.repeat(24), 'c3D'].join(''),
  shopify: ['shpat_', 'a1b2'.repeat(8)].join(''),
  huggingface: ['hf_', 'aBcD'.repeat(8), 'eF'].join(''),
  groq: ['gsk_', 'a1B2'.repeat(13)].join(''),
  figma: ['figd_', 'a1B2_c-3D4'.repeat(4)].join(''),
  githubApp: [
    'ghs_',
    '12345678_',
    'aB1cD2'.repeat(5),
    '.',
    'eF3g'.repeat(12),
    '.',
    'hI4_j-K5',
  ].join(''),
  slackApp: ['xapp-', '1-', 'A0B1C2D3E4F-', '1234567890123-', 'a1b2'.repeat(8)].join(''),
  slackLegacy: ['xoxo-', '123456789012-', '123456789012-', 'aB1c'.repeat(6)].join(''),
  slackWebhook: [
    'https://hooks.',
    'slack.com/services/',
    'T0A1B2C3D4/',
    'B0A1B2C3D4/',
    'aB1c'.repeat(6),
  ].join(''),
  sendgridOther: ['SG', 'aB1c'.repeat(5), `${'aB1c'.repeat(11)}d`].join('.'),
  notion: ['ntn_', '12345678901', 'aB1cD'.repeat(7)].join(''),
  grafanaCloud: ['glc_', 'eyJ', 'aB1+cD2/'.repeat(6), '=='].join(''),
  grafanaAccount: ['glsa_', 'aB1c'.repeat(8), '_', '0123abcd'].join(''),
  onePassword: ['ops_', 'ey', 'aB1c'.repeat(30), 'fQ=='].join(''),
  vaultService: ['hvs.', 'aB1_c-'.repeat(15), 'aB'].join(''),
  vaultBatch: ['hvb.', 'aB1_c-'.repeat(24)].join(''),
  vaultRecovery: ['hvr.', 'aB1_c-'.repeat(15)].join(''),
  vercel: ['vcp_', 'aB1c'.repeat(10)].join(''),
  vercelGateway: ['vck_', 'aB1c'.repeat(14)].join(''),
  databricks: ['dapi', '0123abcd'.repeat(4)].join(''),
  docker: ['dckr_', 'pat_', 'aB1_c-D2e'.repeat(3)].join(''),
  cloudflareUser: ['cfut_', 'aB1c'.repeat(10), '0123abcd'].join(''),
  cloudflareKey: ['cfk_', 'aB1c'.repeat(10), '0123abcd'].join(''),
  cloudflareAccount: ['cfat_', 'aB1c'.repeat(10), '0123abcd'].join(''),
  tailscale: ['tskey-', 'auth-', 'kaB1cD2eF3', '-', 'gH4i'.repeat(8)].join(''),
  xai: ['xai-', 'aB1c'.repeat(20)].join(''),
  xaiToken: ['xai-', 'token-', 'aB1c'.repeat(20)].join(''),
  googleNew: ['AQ', '.Ab', 'cD1_eF2-'.repeat(6)].join(''),
  jwt: ['eyJhbGciOiJub25l', 'eyJzdWIiOiJ0ZXN0', 'c2lnbmF0dXJl'].join('.'),
}
const BEFORE = [
  '',
  'saída:\n',
  'saída:\r\n',
  'nome\t',
  'saída: ',
  '\u001B[32m',
  '\u001B[1;31m',
  'NOME_',
  'NOME_'.repeat(20),
]
const ORDINARY =
  'Olá 👩‍💻 task-list, risk-free as "skills"\n\tghost gh.\r\nmenus = nu; sk- e AKIA, eyJ? session token = ok\n日本語sk-テキスト fim'

type Metadata = { messageId?: string }

function stream(chunks: string[], metadata: (index: number) => Metadata = () => ({})) {
  const seen: Extract<OpenAbSessionUpdate, { kind: 'text' }>[] = []
  const live = redactStreamedUpdates((update) => {
    if (update.kind === 'text') seen.push(update)
  })

  for (const [index, text] of chunks.entries())
    live.deliver({ kind: 'text', text, ...metadata(index) })
  live.flush()

  return { seen, text: seen.map((update) => update.text).join('') }
}

async function stored(text: string): Promise<string> {
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [{ id: 'm1', role: 'assistant', parts: [{ type: 'text', text }] }],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )

  return JSON.stringify(writes)
}

function toolUpdate(text: string): string {
  const seen: OpenAbSessionUpdate[] = []

  redactStreamedUpdates((update) => seen.push(update)).deliver({
    kind: 'agent',
    update: {
      kind: 'tool',
      toolCallId: 'call-1',
      title: 'Bash',
      status: 'completed',
      rawOutput: { stdout: text },
    },
  } as OpenAbSessionUpdate)

  return JSON.stringify(seen)
}

async function journal(text: string): Promise<string> {
  const payloads: unknown[] = []
  const ctx: JournalContext = {
    appendOpen: async (_type, payload) => {
      payloads.push(payload)
    },
    authorization: async () => null,
  }
  const call = { toolName: 'read_file', toolCallId: 'call-1' }

  await captureToolIntent(ctx, { ...call, input: { text } })
  await captureToolResult(ctx, { ...call, success: true, output: { text }, durationMs: 1 })
  expect(payloads).toHaveLength(2)

  return JSON.stringify(payloads)
}

const PATHS = { 'tool output': toolUpdate, 'stored message': stored, 'activity journal': journal }

describe('a key at the start of a line', () => {
  for (const [path, record] of Object.entries(PATHS)) {
    for (const [kind, key] of Object.entries(KEYS)) {
      test(`${path}: ${kind} is masked after a break, a tab or nothing`, async () => {
        for (const before of BEFORE) {
          const recorded = await record(`${before}${key}\nfim`)

          expect(recorded).not.toContain(key)
          expect(recorded).toContain('[REDACTED:')
          expect(recorded).toContain('fim')
        }
      })
    }
  }

  // Our tools answer with JSON inside a text, so a line break is still `\n` after decoding.
  for (const [kind, key] of Object.entries(KEYS))
    test(`${kind} is masked in a tool result that is JSON inside a text`, async () => {
      for (const before of BEFORE) {
        const [content] = toolResult({ ok: true, stdout: `${before}${key}\nfim` }).content
        const text = content?.type === 'text' ? content.text : ''

        expect(text).toContain(key)
        for (const record of Object.values(PATHS)) expect(await record(text)).not.toContain(key)
        expect(stream(Array.from(text)).text).not.toContain(key)
      }
    })

  test('a deeply nested tool output is still read', () => {
    let nested: unknown = KEYS.aws

    for (let depth = 0; depth < 50_000; depth++) nested = [nested]

    expect(decodedText(nested)).toBe(KEYS.aws ?? '')
  })

  test('a token this server signed is masked in raw JSON', async () => {
    const signed = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: 'u1',
      sessionId: 'conv-1',
      teamId: 't1',
    })

    for (const token of [signed, mintRuntimeSkillsToken('t1', 'u1')])
      for (const before of [...BEFORE, '\u0001']) {
        const frame = JSON.stringify({ text: `${before}${token}\nfim` })

        expect(JSON.parse(redactSignedTokens(frame))).toEqual({ text: `${before}[redacted]\nfim` })
      }
  })
})

describe('text that only begins like a key', () => {
  const PLAIN = [
    'sk-proj-relatorio-de-vendas-2026-versao-final',
    'sk-proj-',
    'sk-ant-design-components-library-v2',
    'sk-ant-api03-curto',
    'sk-or-v1-exemplo',
    'sk-admin-painel-de-controle-interno',
    'sk-learn-pipeline-com-varias-etapas-2026',
    'task-proj-Relatorio-De-Vendas-2026-Versao',
    'sk-SK-lista-de-idiomas-do-aplicativo',
  ]

  test('is left alone in every path', async () => {
    for (const text of PLAIN)
      for (const before of BEFORE) {
        expect(toolUpdate(`${before}${text}\nfim`)).toContain(text)
        expect(await stored(`${before}${text}\nfim`)).toContain(text)
        expect(stream(Array.from(`${before}${text}\nfim`)).text).toBe(`${before}${text}\nfim`)
      }
  })

  test('names that share a beginning with a key are left alone', async () => {
    const names =
      'npm_config_registry npm_lifecycle_event hf_transfer hf_hub_download lin_api_key_name sk_live_example glpat-exemplo github_pat_curto gsk_nome figd_nome shpat_nome pk_live_publica dapi dapier hvs.exemplo ops_eyes vcp_nome vcr_play cfk_nome dckr_pat_nome tskey-auth-nome xapp-nome ntn_nome glc_nome hooks.slack.com/services/ hooks.slack.com/docs secret_access_key: cofre SG.nome.arquivo'

    expect(toolUpdate(names)).toContain(names)
    expect(await stored(names)).toContain(names)
    expect(stream(Array.from(names)).text).toBe(names)
  })

  test('is scanned in linear time', () => {
    const started = performance.now()

    for (const start of ['sk-proj-', 'sk-ant-api03-', 'sk-or-v1-', ...PROVIDER_STARTS, '-ghs_1_a'])
      redactTokenShapesSync(start.repeat(Math.ceil(1_000_000 / start.length)))
    redactTokenShapesSync(`sk-proj-${'a'.repeat(1_000_000)}`)
    expect(performance.now() - started).toBeLessThan(10_000)
  })
})

describe('a key in streamed text', () => {
  for (const [kind, key] of Object.entries(KEYS)) {
    test(`${kind} split at any point is masked as if it came whole`, () => {
      for (const before of BEFORE) {
        const whole = `${before}${key}\nfim`
        const masked = redactTokenShapesSync(whole)

        expect(masked).not.toContain(key)
        expect(stream(Array.from(whole)).text).toBe(masked)
        for (let cut = 0; cut <= whole.length; cut++)
          expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).toBe(masked)
      }
    })
  }

  for (const [kind, key] of Object.entries(KEYS))
    test(`${kind} right after a percent escape is masked wherever it is cut`, () => {
      for (const before of [
        'https://example.com/?a%3D',
        'a%3d',
        '%2F',
        '?a%20',
        '%3D%22',
        '?a%253D',
        '%252f',
      ]) {
        const whole = `${before}${key}%26b%3D1 fim`
        const masked = redactTokenShapesSync(whole)

        expect(masked).not.toContain(key)
        expect(stream(Array.from(whole)).text).toBe(masked)
        for (let cut = 0; cut <= whole.length; cut++)
          expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).toBe(masked)
      }
    })

  for (const [kind, key] of Object.entries({
    aws: ['AKIA', 'QWERTYUIOPASD123'].join(''),
    github: ['ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'].join(''),
    google: ['AIza', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6123'].join('').slice(0, 39),
    sk: ['sk-', 'abcdefghijklmnopqrst123456'].join(''),
    posthog: ['phx_', 'abcdefghijklmnopqrstuvwxyzABCDEF123'].join(''),
    sendgrid: ['SG', 'Ab1_cD2-eF3gH4iJ5kL6mN', 'aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2yZ3a123'].join(
      '.',
    ),
  }))
    test(`${kind} between escapes and ending in a number is not cut at the number`, () => {
      for (const before of ['?a%3D', '%2F', '?a%20', '?a%253D'])
        for (const after of [
          '%3A',
          '%3a',
          '%3A443',
          '%3AA b',
          ':',
          ':443',
          '%',
          '%3Db',
          '%3A%3A',
          '%253A',
          '%253A443',
        ]) {
          const whole = `${before}${key}${after} fim`
          const masked = redactTokenShapesSync(whole)

          expect(masked).not.toContain(key)
          expect(stream(Array.from(whole)).text).toBe(masked)
          for (let cut = 0; cut <= whole.length; cut++)
            expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).toBe(masked)
          for (const size of [2, 3, 5, 7])
            expect(stream(whole.match(new RegExp(`.{1,${size}}`, 'g')) ?? []).text).toBe(masked)
        }
    })

  test('the starts of keys repeated many times are not slow', () => {
    const chunks = Array.from(PROVIDER_STARTS.join('').repeat(50))
    const started = performance.now()

    stream(chunks)
    expect(performance.now() - started).toBeLessThan(10_000)
  }, 20_000)

  test('unfinished escapes repeated many times are neither held nor slow', () => {
    for (const piece of ['%3', '%25', '%253', '1:A1']) {
      const text = piece.repeat(3_000)
      const started = performance.now()

      expect(stream(Array.from(text)).text).toBe(text)
      expect(performance.now() - started).toBeLessThan(1_500)
    }
  })

  test('two keys one after the other, both ending in a number, are not cut', () => {
    const aws = ['AKIA', 'QWERTYUIOPASD123'].join('')
    const github = ['ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'].join('')

    for (const whole of [`%3D${github}%3A${aws}%3 fim`, `%20${aws}%3A${aws}% fim`]) {
      const masked = redactTokenShapesSync(whole)

      expect(stream(Array.from(whole)).text).toBe(masked)
      for (let from = 0; from <= whole.length; from++)
        for (let to = from; to <= whole.length; to += 3)
          expect(stream([whole.slice(0, from), whole.slice(from, to), whole.slice(to)]).text).toBe(
            masked,
          )
    }
  })

  test('a Bearer value right after an escaped percent sign is masked wherever it is cut', async () => {
    const key = (KEYS.bearer ?? '').slice('Bearer '.length)

    for (const before of ['100%25', '100%2525', '%253D', '%2520']) {
      const whole = `${before}Bearer ${key} fim`
      const masked = redactTokenShapesSync(whole)

      expect(masked).toBe(`${before}Bearer [REDACTED:bearer-token] fim`)
      expect(toolUpdate(whole)).not.toContain(key)
      expect(await stored(whole)).not.toContain(key)
      expect(stream(Array.from(whole)).text).toBe(masked)
      for (let from = 0; from <= whole.length; from++)
        for (let to = from; to <= whole.length; to++)
          expect(stream([whole.slice(0, from), whole.slice(from, to), whole.slice(to)]).text).toBe(
            masked,
          )
    }
  })

  for (const [kind, begins] of Object.entries({
    databricks: 'dapi',
    docker: 'dckr_pat_',
    cloudflareKey: 'cfk_',
    cloudflareUser: 'cfut_',
    cloudflareAccount: 'cfat_',
  }))
    test(`${kind} right after an escaped percent sign shows at most how it begins`, async () => {
      const key = KEYS[kind] ?? ''

      for (const before of ['100%25', '100%2525']) {
        const whole = `${before}${key} fim`

        expect(redactTokenShapesSync(whole)).toMatch(/^100%(?:25)+\[REDACTED:[a-z]+\] fim$/)
        expect(toolUpdate(whole)).not.toContain(key)
        expect(await stored(whole)).not.toContain(key)
        const cuts = Array.from(whole, (_, cut) => [whole.slice(0, cut), whole.slice(cut)])

        for (const chunks of [Array.from(whole), ...cuts]) {
          const shown = /^100%(?:25)+(\w*)\[REDACTED:[a-z]+\] fim$/.exec(stream(chunks).text)?.[1]

          expect(begins).toStartWith(shown ?? 'not masked')
        }
      }
    })

  test('an escaped address arrives unchanged wherever it is cut', () => {
    const text =
      'https://example.com/?next=%2Fdocs%2Fstart%3Fpage%3D2%26task%3Dnu%20fim 100% pronto'

    expect(stream(Array.from(text)).text).toBe(text)
    for (let cut = 0; cut <= text.length; cut++)
      expect(stream([text.slice(0, cut), text.slice(cut)]).text).toBe(text)
  })

  test('a key with the start of a server token inside it is not cut in two', () => {
    for (const inside of ['eyJ', 'nup', '-eyJ', '-nup']) {
      const key = ['sk-', 'proj-', 'Ab1cD2eF3gH4iJ5kL6mN7', inside, 'oP8qR9sT0uV1wX2yZ3'].join('')
      const whole = `x\n${key}, fim`

      for (let cut = 0; cut <= whole.length; cut++)
        expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).toBe(
          redactTokenShapesSync(whole),
        )
      expect(stream(Array.from(whole)).text).toBe(redactTokenShapesSync(whole))
    }
  })

  test('a server token right after a number is masked at the end of the turn', async () => {
    const token = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: 'u1',
      sessionId: 'conv-1',
      teamId: 't1',
    })

    for (const before of [
      'a%20',
      '12345',
      '12345:',
      '12345%3A',
      '12345:A',
      'x',
      'S',
      'SG',
      'Bearer%20',
    ])
      expect(stream([before, token]).text).toBe(`${before}[redacted]`)
  })

  test('a number that ends the text before a tool stays before it', () => {
    const seen: string[] = []
    const live = redactStreamedUpdates((update) =>
      seen.push(update.kind === 'text' ? update.text : 'tool'),
    )

    live.deliver({ kind: 'text', text: 'teste 12' })
    live.deliver({
      kind: 'agent',
      update: { kind: 'tool', toolCallId: 'call-1', title: 'Bash', status: 'completed' },
    } as OpenAbSessionUpdate)
    live.deliver({ kind: 'text', text: '345:AA' })
    live.deliver({ kind: 'text', text: `${'Ab1_cD2-eF'.repeat(4)} fim` })
    live.flush()

    expect(seen.slice(0, 3).join('|')).toBe('teste |12|tool')
    expect(seen.join('')).not.toContain('Ab1_cD2-eF')
  })

  test('a word that begins like a key stays before the tool that follows it', () => {
    const key = KEYS.npm ?? ''

    for (const word of ['npm', 'github', 'sk', 'lin', 'hf_']) {
      const seen: string[] = []
      const live = redactStreamedUpdates((update) =>
        seen.push(update.kind === 'text' ? update.text : 'tool'),
      )
      const tool = {
        kind: 'agent',
        update: { kind: 'tool', toolCallId: 'call-1', title: 'Bash', status: 'completed' },
      } as OpenAbSessionUpdate

      live.deliver({ kind: 'text', text: `usa ${word}` })
      live.deliver(tool)
      live.deliver({ kind: 'text', text: ' e segue. npm' })
      live.deliver(tool)
      live.deliver({ kind: 'text', text: `${key.slice(3)} fim` })
      live.flush()

      expect(seen.join('')).toStartWith(`usa ${word}tool e segue. npmtool`)
      expect(seen.join('')).not.toContain(key.slice(3))
      expect(seen.join('')).toEndWith('[REDACTED:npm] fim')
    }
  })

  test('a key split by tools shows nothing but how it begins', () => {
    const tool = {
      kind: 'agent',
      update: { kind: 'tool', toolCallId: 'call-1', title: 'Bash', status: 'completed' },
    } as OpenAbSessionUpdate

    for (const [begins, rest] of [
      ['sbp_', '0123456789abcdef'.repeat(2) + '01234567'],
      ['ntn_', `12345678901${'aB1cD'.repeat(7)}`],
      ['npm_', `12345${'aB1cD2'.repeat(5)}a`],
      ['xoxo-', `123456789012-123456789012-${'aB1c'.repeat(6)}`],
      ['hooks.slack.com/services/', `T0A1B2C3D4/B0A1B2C3D4/${'aB1c'.repeat(6)}`],
      ['SECRET_ACCESS_KEY=', 'Zx9/'.repeat(10)],
    ] as const)
      for (const size of [1, 2, 3, 5, 8]) {
        const seen: string[] = []
        const live = redactStreamedUpdates((update) => {
          if (update.kind === 'text') seen.push(update.text)
        })

        for (const text of [
          'usa ',
          begins,
          ...(rest.match(new RegExp(`.{1,${size}}`, 'g')) ?? []),
        ]) {
          live.deliver({ kind: 'text', text })
          live.deliver(tool)
        }
        live.deliver({ kind: 'text', text: ' fim' })
        live.flush()

        expect(seen.join('')).toStartWith('usa ')
        expect(seen.join('')).toEndWith('] fim')
        expect(seen.join('')).not.toContain(begins + rest.slice(0, 1))
      }
  })

  test('a key that ends in digits is not cut by what follows it', () => {
    const endings: Record<string, string> = {
      awsSecret: `aws_secret_access_key=${'Ab1/cD2+'.repeat(4)}aB345678`,
      sendgrid: ['SG', 'Ab1_cD2-eF3gH4iJ5kL6mN', `${'aB1cD2eF3g'.repeat(4)}123`].join('.'),
      instabox: ['ibk_', 'aB1cD2eF3g'.repeat(5), '12'].join(''),
      google: ['AIza', `Sy${'A1b2C3d4E5'.repeat(3)}678`].join(''),
      github: ['ghp_', 'aB1cD2eF3g'.repeat(3), '123456'].join(''),
      supabase: ['sbp_', '0123456789abcdef'.repeat(2), '01234567'].join(''),
      supabaseSecret: ['sb_', 'secret_', 'aB1cD2eF3g'.repeat(3), '123'].join(''),
    }

    for (const [kind, key] of Object.entries(endings))
      for (const after of [':', '%', '%3A', '%3Ab', ':A b', '%20b', ': b', ':1:2']) {
        const whole = `x ${key}${after}`
        const masked = redactTokenShapesSync(whole)

        expect([kind, masked]).not.toEqual([kind, whole])
        expect(stream(Array.from(whole)).text).toBe(masked)
        for (let cut = 1; cut < whole.length; cut++)
          expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).toBe(masked)
      }
  })

  test('a key that ends the turn is masked', () => {
    for (const key of Object.values(KEYS))
      expect(stream(Array.from(`x\n${key}`)).text).not.toContain(key)
  })

  test('an AWS secret split after its name is masked', () => {
    const secret = 'Zx9'.repeat(14)
    const whole = `[default]\naws_secret_access_key = ${secret}\nregion = x`

    for (let cut = 0; cut <= whole.length; cut++)
      expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).not.toContain(secret)
    expect(stream(Array.from(whole)).text).toBe(redactTokenShapesSync(whole))
  })

  test('an AWS secret is masked whatever its name begins with', async () => {
    const secret = 'Zx9/'.repeat(10)

    for (const name of [
      'SECRET_ACCESS_KEY=',
      'R2_SECRET_ACCESS_KEY: "',
      'AwsSecretAccessKey => ',
    ]) {
      const whole = `x\n${name}${secret}\nfim`
      const masked = `x\n${name}[REDACTED:aws-secret]\nfim`

      expect(redactTokenShapesSync(whole)).toBe(masked)
      expect(toolUpdate(whole)).not.toContain(secret)
      expect(await stored(whole)).not.toContain(secret)
      expect(stream(Array.from(whole)).text).toBe(masked)
      for (let cut = 0; cut <= whole.length; cut++)
        expect(stream([whole.slice(0, cut), whole.slice(cut)]).text).toBe(masked)
    }
  })

  describe('a private key block', () => {
    const line = 'aB1+cD2/eF3g'.repeat(5) + 'hI4j'
    const block = (type: string, head = '', after = '') =>
      [
        `-----BEGIN ${type}PRIVATE KEY${after}-----`,
        ...(head ? [head, ''] : []),
        line,
        line,
        'kL5mN6==',
        `-----END ${type}PRIVATE KEY${after}-----`,
      ].join('\n')
    const encrypted = `Proc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,${'0A1B'.repeat(8)}`
    const tool = {
      kind: 'agent',
      update: { kind: 'tool', toolCallId: 'call-1', title: 'Bash', status: 'completed' },
    } as OpenAbSessionUpdate

    for (const [kind, key] of Object.entries({
      plain: block(''),
      rsa: block('RSA '),
      openssh: block('OPENSSH '),
      encrypted: block('RSA ', encrypted),
      pgp: block('PGP ', 'Version: GnuPG v2', ' BLOCK').replace('kL5mN6==', 'kL5mN6==\n=njUN'),
      'on one line': block('').replaceAll('\n', ' '),
      'with escaped breaks': block('').replaceAll('\n', '\\n'),
      quoted: block('EC ').replaceAll('\n', '\n> '),
    }))
      test(`${kind} is masked in streamed text wherever it is cut`, () => {
        for (const before of ['', 'saída:\n', '```\n', '--']) {
          const whole = `${before}${key}\nfim`
          const pieces = [1, 3, 7, 40].map(
            (size) => whole.match(new RegExp(`[^]{1,${size}}`, 'g')) ?? [],
          )

          for (let cut = 0; cut <= whole.length; cut++)
            pieces.push([whole.slice(0, cut), whole.slice(cut)])
          for (const chunks of pieces) {
            const { text } = stream(chunks)

            expect(text).toMatch(/\[REDACTED:pem-private-key\]\nfim$/)
            expect(text).not.toContain('PRIVATE')
            expect(text).not.toContain('aB1+')
          }
        }
      })

    test('split by tools shows none of the key', () => {
      const seen: string[] = []
      const live = redactStreamedUpdates((update) => {
        if (update.kind === 'text') seen.push(update.text)
      })

      for (const text of `usa ${block('RSA ')} fim`.match(/[^]{1,9}/g) ?? []) {
        live.deliver({ kind: 'text', text })
        live.deliver(tool)
      }
      live.flush()

      expect(seen.join('')).toMatch(/^usa -{0,5}\[REDACTED:pem-private-key\] fim$/)
    })

    test('a sentence about one, a certificate and a rule line are not held', () => {
      for (const text of [
        'O arquivo começa com -----BEGIN PRIVATE KEY----- e você deve guardar esse texto em lugar seguro.',
        `-----BEGIN CERTIFICATE-----\n${line}\n`,
        'a\n-----\nBom dia',
      ]) {
        const seen: string[] = []
        const live = redactStreamedUpdates((update) => {
          if (update.kind === 'text') seen.push(update.text)
        })

        for (const letter of text) live.deliver({ kind: 'text', text: letter })
        expect(seen.join('').length).toBeGreaterThan(text.length - 10)
        live.flush()
        expect(seen.join('')).toBe(text)
      }
    })

    test('one that never closes is not held forever nor slow', () => {
      const text = ['-----BEGIN PRIVATE KEY-----', ...Array.from({ length: 200 }, () => line)].join(
        '\n',
      )
      const seen: string[] = []
      const live = redactStreamedUpdates((update) => {
        if (update.kind === 'text') seen.push(update.text)
      })
      const started = performance.now()

      for (const letter of text) live.deliver({ kind: 'text', text: letter })
      expect(seen.join('')).toStartWith('-----BEGIN')
      expect(performance.now() - started).toBeLessThan(10_000)
    }, 20_000)
  })

  test('a run longer than any key is not held forever', () => {
    const live: string[] = []
    const { deliver } = redactStreamedUpdates((update) => {
      if (update.kind === 'text') live.push(update.text)
    })

    for (let i = 0; i < 20; i++) deliver({ kind: 'text', text: i ? 'a'.repeat(500) : 'sk-' })

    expect(live.join('')).toStartWith('[REDACTED:')
  })

  test('a word that ends like the start of a key is not masked in streamed text', () => {
    const run = 'abcdefghij1234567890ab'

    for (const text of [
      `task-${run} fim`,
      `desk-${run}\nfim`,
      `${'x'.repeat(90)}sk-${run.repeat(9)}`,
    ]) {
      expect(redactTokenShapesSync(text)).toBe(text)
      expect(stream(Array.from(text)).text).toBe(text)
      for (let cut = 0; cut <= text.length; cut++)
        expect(stream([text.slice(0, cut), text.slice(cut)]).text).toBe(text)
    }
  })

  test('ordinary text arrives unchanged wherever it is cut', () => {
    expect(stream(Array.from(ORDINARY)).text).toBe(ORDINARY)
    for (let cut = 0; cut <= ORDINARY.length; cut++)
      expect(stream([ORDINARY.slice(0, cut), ORDINARY.slice(cut)]).text).toBe(ORDINARY)
  })

  test('text after a masked key keeps the message it came from', () => {
    const key = KEYS.github ?? ''
    const { seen } = stream([`a\n${key.slice(0, 9)}`, `${key.slice(9)}\n`, 'fim'], (index) => ({
      messageId: index < 2 ? 'm1' : 'm2',
    }))
    const from = (id: string) =>
      seen
        .filter((update) => update.messageId === id)
        .map((update) => update.text)
        .join('')

    expect(from('m1')).toBe('a\n[REDACTED:github-token]\n')
    expect(from('m2')).toBe('fim')
  })
})

test('tool updates mask property names and nested credentials without editing the original', () => {
  const key = ['ghp', 'abcdefghijklmnopqrstuvwxyz0123'].join('_')
  const value = 'MadeUpValue0123456789abcdefghijklmnopqrs'
  const rawOutput = { [key]: 'safe', SessionToken: [[value]] }
  const seen: OpenAbSessionUpdate[] = []

  redactStreamedUpdates((update) => seen.push(update)).deliver({
    kind: 'agent',
    update: { kind: 'tool', toolCallId: 'call', title: 'Tool', status: 'completed', rawOutput },
  } as OpenAbSessionUpdate)
  const wire = JSON.stringify(seen)

  expect(wire).toContain('safe')
  expect(wire).not.toContain(key)
  expect(wire).not.toContain(value)
  expect(rawOutput.SessionToken[0]?.[0]).toBe(value)
})

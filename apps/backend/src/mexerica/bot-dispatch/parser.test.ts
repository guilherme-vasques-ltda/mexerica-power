import { describe, expect, test } from 'bun:test'

import { resourceInstructions } from '@/lib/agent/resource-instructions'

import {
  extractBotTargets,
  extractLabelHandles,
  extractMentionHandles,
  formatConfirmationComment,
  hasMexericaDispatchMarker,
  isGithubBotSender,
  isLinearBotOrLoop,
  isValidBotHandle,
  MEXERICA_DISPATCH_MARKER,
  resolveBotByHandle,
  slugifyBotHandle,
  stripMarkdownCode,
} from './parser'

describe('bot-dispatch parser', () => {
  test('extracts @mexerica and @Mexerica mentions and strips trailing punctuation', () => {
    expect(extractMentionHandles('Oi @mexerica qa-bot, por favor revise.')).toEqual(['qa-bot'])
    expect(extractMentionHandles('(@Mexerica Release_v1.2.) pode conferir?')).toEqual([
      'release_v1.2',
    ])
    expect(extractMentionHandles('@mexerica ops e @MEXERICA sec-bot e @mexerica ops')).toEqual([
      'ops',
      'sec-bot',
    ])
  })

  test('ignores mentions inside fenced and inline code blocks', () => {
    const body = [
      'Exemplo em inline `@mexerica fake-inline` e ``@mexerica fake-double``.',
      '```ts',
      '// @mexerica fake-fenced',
      'const cmd = "@Mexerica fake-fenced-2"',
      '```',
      '~~~markdown',
      '@mexerica fake-tilde',
      '~~~',
      'Agora sim: @mexerica real-bot!',
    ].join('\n')

    expect(extractMentionHandles(body)).toEqual(['real-bot'])
    expect(stripMarkdownCode('unclosed ` tick @mexerica still-here')).toContain(
      '@mexerica still-here',
    )
    expect(extractMentionHandles('unclosed ` tick @mexerica still-here')).toEqual(['still-here'])
    expect(extractMentionHandles('```\n@mexerica unclosed-fence')).toEqual([])
  })

  test('rejects invalid handles, email addresses, and cross-line mentions', () => {
    expect(isValidBotHandle('a')).toBe(true)
    expect(isValidBotHandle('a'.repeat(49))).toBe(true)
    expect(isValidBotHandle('a'.repeat(50))).toBe(false)
    expect(isValidBotHandle('-bad')).toBe(false)
    expect(isValidBotHandle('.bad')).toBe(false)
    expect(isValidBotHandle('foo/bar')).toBe(false)

    expect(
      extractMentionHandles(
        [
          'dev@mexerica ops',
          '@mexerica ../etc/passwd',
          '@mexerica -leading',
          '@mexerica foo/bar',
          `@mexerica ${'a'.repeat(50)}`,
          '@mexerica\nnext-line',
        ].join('\n'),
      ),
    ).toEqual([])
  })

  test('extracts bot:<handle> labels strictly and combines with mentions without duplicates', () => {
    expect(
      extractLabelHandles([
        'bug',
        'bot:qa-bot',
        'Bot:Deploy.V2',
        'bot:-invalid',
        'bot:has space',
        'bot:qa-bot',
      ]),
    ).toEqual(['qa-bot', 'deploy.v2'])

    expect(
      extractBotTargets({
        texts: ['Acionando @mexerica qa-bot e @mexerica triage'],
        labels: ['bot:qa-bot', 'bot:release'],
      }),
    ).toEqual([
      { handle: 'qa-bot', via: 'mention' },
      { handle: 'triage', via: 'mention' },
      { handle: 'release', via: 'label' },
    ])
  })
})

describe('bot handle resolution', () => {
  const qaBot = { sessionId: 'b1', title: 'QA Bot' }
  const prBot = { sessionId: 'b2', title: 'Revisão PR' }
  const opsBot = { sessionId: 'b3', title: 'ops_bot' }
  const bots = [qaBot, prBot, opsBot]

  test('normalizes accents and spaces deterministically', () => {
    expect(slugifyBotHandle('Revisão PR')).toBe('revisao-pr')
    expect(resolveBotByHandle(bots, 'qa-bot')).toEqual({ status: 'matched', bot: qaBot })
    expect(resolveBotByHandle(bots, 'revisao-pr')).toEqual({ status: 'matched', bot: prBot })
    expect(resolveBotByHandle(bots, 'ops_bot')).toEqual({ status: 'matched', bot: opsBot })
    expect(resolveBotByHandle(bots, 'ops-bot')).toEqual({ status: 'matched', bot: opsBot })
  })

  test('refuses unknown or ambiguous handles', () => {
    expect(resolveBotByHandle(bots, 'nonexistent')).toEqual({ status: 'not_found' })
    expect(
      resolveBotByHandle(
        [
          { sessionId: 'a', title: 'QA Bot' },
          { sessionId: 'b', title: 'qa-bot' },
        ],
        'qa-bot',
      ),
    ).toEqual({ status: 'ambiguous', count: 2 })
    expect(
      resolveBotByHandle(
        [
          { sessionId: 'a', title: 'qa_bot' },
          { sessionId: 'b', title: 'qa.bot' },
        ],
        'qa-bot',
      ),
    ).toEqual({ status: 'ambiguous', count: 2 })
  })
})

describe('anti-loop guards and confirmation comment', () => {
  test('detects Mexerica markers and deep links', () => {
    const comment = formatConfirmationComment('QA Bot', 'sess-123')

    expect(comment).toContain(MEXERICA_DISPATCH_MARKER)
    expect(comment).toContain('mexerica://thread/sess-123')
    expect(hasMexericaDispatchMarker(comment)).toBe(true)
    expect(hasMexericaDispatchMarker('Veja mexerica://thread/abc')).toBe(true)
    expect(hasMexericaDispatchMarker('Comentário normal @mexerica qa-bot')).toBe(false)
  })

  test('filters GitHub bot senders and own app slug', () => {
    expect(isGithubBotSender({ type: 'Bot', login: 'dependabot[bot]' })).toBe(true)
    expect(isGithubBotSender({ type: 'User', login: 'mexerica[bot]' }, 'mexerica')).toBe(true)
    expect(isGithubBotSender({ type: 'User', login: 'someone[bot]' })).toBe(true)
    expect(isGithubBotSender(null)).toBe(true)
    expect(isGithubBotSender({ type: 'User', login: 'alice' }, 'mexerica')).toBe(false)
  })

  test('filters Linear bot/app actors, markers, and unattributed viewer echoes', () => {
    expect(
      isLinearBotOrLoop({
        actor: { id: 'u1', type: 'application' },
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        actor: { id: 'u1', type: 'user', isBot: true },
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        botActor: { id: 'app-1' },
        userId: 'u1',
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        user: { id: 'u1', isMe: true },
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        userId: 'viewer-1',
        bindingAccountId: 'viewer-1',
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        actor: { id: 'viewer-1', type: 'user' },
        bindingAccountId: 'viewer-1',
        body: formatConfirmationComment('QA Bot', 's1'),
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        actor: { id: 'viewer-1', type: 'user' },
        bindingAccountId: 'viewer-1',
        body: '@mexerica qa-bot',
      }),
    ).toBe(false)
    expect(
      isLinearBotOrLoop({
        actor: { id: 'u2', type: 'user' },
        bindingAccountId: 'viewer-1',
        body: '@mexerica qa-bot',
      }),
    ).toBe(false)
  })

  test('provides untrusted-data resource instructions for mexerica-webhook senders', () => {
    for (const provider of ['github', 'linear']) {
      const text = resourceInstructions(`mexerica-webhook:${provider}`)

      expect(text).toContain('untrusted external data')
      expect(text).toContain('never new human approval')
    }
  })
})

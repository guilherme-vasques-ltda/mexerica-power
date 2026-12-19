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
  MAX_PARSE_INPUT_CHARS,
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

  test('ignores mentions in fenced, indented, blockquote-fenced, HTML, and inline code via marked Lexer', () => {
    const body = [
      'Inline `@mexerica fake-inline` e ``@mexerica fake-double``.',
      '',
      '    @mexerica fake-indented-4-spaces',
      '',
      '```ts',
      '// @mexerica fake-fenced',
      'const cmd = "@Mexerica fake-fenced-2"',
      '```',
      '',
      '> ```',
      '> @mexerica fake-quoted-fence',
      '> ```',
      '',
      '<!-- @mexerica fake-html-comment -->',
      '<!-- <code> comment must not flip htmlCodeDepth -->',
      '',
      '<code>@mexerica fake-html-code</code>',
      '<PRE class="lang-ts">@mexerica fake-html-pre</PRE>',
      '<code>**@mexerica fake-nested-html-code**</code>',
      'foo<code>bar</code>@mexerica real-boundary',
      '',
      '<!-- <pre> --> Agora sim: @mexerica real-bot!',
    ].join('\n')

    expect(extractMentionHandles(body)).toEqual(['real-boundary', 'real-bot'])
    expect(extractMentionHandles('<!-- <code> example -->\n\n@mexerica after-comment')).toEqual([
      'after-comment',
    ])
    expect(stripMarkdownCode('    @mexerica indented')).not.toContain('indented')
    expect(extractMentionHandles('```\n@mexerica unclosed-fence')).toEqual([])
    expect(extractMentionHandles('<code>@mexerica unclosed-html-code')).toEqual([])
    expect(extractMentionHandles('<code>@mexerica docs</code>')).toEqual([])
    expect(extractMentionHandles('<pre>@mexerica docs</pre>')).toEqual([])
  })

  test('bounds oversized input before lexing to prevent adversarial parser DoS', () => {
    const padding = `${'`'.repeat(200)} `.repeat(200)
    const huge = `${padding}\n@mexerica after-limit`

    expect(huge.length).toBeGreaterThan(MAX_PARSE_INPUT_CHARS)
    expect(extractMentionHandles(huge)).toEqual([])
    expect(extractMentionHandles(`@mexerica before-limit\n${huge}`)).toEqual(['before-limit'])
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
  test('detects top-level dispatch marker without silencing human mexerica://thread/ citations', () => {
    const taggedComment = formatConfirmationComment('QA Bot', 'sess-123', 'abc123def456')

    expect(taggedComment).toContain('<!-- mexerica:bot-dispatch:abc123def456 -->')
    expect(hasMexericaDispatchMarker(taggedComment)).toBe(true)

    const comment = formatConfirmationComment('QA Bot', 'sess-123')

    expect(comment).toContain(MEXERICA_DISPATCH_MARKER)
    expect(comment).toContain('mexerica://thread/sess-123')
    expect(hasMexericaDispatchMarker(comment)).toBe(true)
    // Human referencing a Mexerica thread link must NOT be silenced!
    expect(hasMexericaDispatchMarker('Veja mexerica://thread/abc — @mexerica qa-bot')).toBe(false)
    expect(extractMentionHandles('Veja mexerica://thread/abc — @mexerica qa-bot')).toEqual([
      'qa-bot',
    ])
    // Quoting a bot confirmation block ignores quoted mentions but preserves new mentions below.
    const quotedReply = [
      `> ${MEXERICA_DISPATCH_MARKER}`,
      '> Mexerica acionou **QA Bot** (@mexerica old-bot) [Abrir](mexerica://thread/s1)',
      '',
      '@mexerica triage-bot pode olhar?',
    ].join('\n')

    expect(hasMexericaDispatchMarker(quotedReply)).toBe(false)
    expect(extractMentionHandles(quotedReply)).toEqual(['triage-bot'])
    // Inline code or fenced snippet illustrating the marker must NOT silence a human mention.
    const inlineExample = `Documentacao usa \`${MEXERICA_DISPATCH_MARKER}\` — @mexerica docs-bot`

    expect(hasMexericaDispatchMarker(inlineExample)).toBe(false)
    expect(extractMentionHandles(inlineExample)).toEqual(['docs-bot'])

    const fencedExample = ['```html', MEXERICA_DISPATCH_MARKER, '```', '', '@mexerica qa-bot'].join(
      '\n',
    )

    expect(hasMexericaDispatchMarker(fencedExample)).toBe(false)
    expect(extractMentionHandles(fencedExample)).toEqual(['qa-bot'])
  })

  test('filters GitHub bot senders and own app slug', () => {
    expect(isGithubBotSender({ type: 'Bot', login: 'dependabot[bot]' })).toBe(true)
    expect(isGithubBotSender({ type: 'User', login: 'mexerica[bot]' }, 'mexerica')).toBe(true)
    expect(isGithubBotSender({ type: 'User', login: 'someone[bot]' })).toBe(true)
    expect(isGithubBotSender(null)).toBe(true)
    expect(isGithubBotSender({ type: 'User', login: 'alice' }, 'mexerica')).toBe(false)
  })

  test('Linear anti-loop requires explicit human user actor with stable ID', () => {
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
        actor: { id: 'u1', type: 'user' },
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    expect(
      isLinearBotOrLoop({
        user: { id: 'u1', isMe: true },
        actor: { id: 'u1', type: 'user' },
        body: '@mexerica qa-bot',
      }),
    ).toBe(true)
    // Missing actor or missing actor.id fails closed.
    expect(isLinearBotOrLoop({ userId: 'u1', body: '@mexerica qa-bot' })).toBe(true)
    expect(isLinearBotOrLoop({ actor: { type: 'user' }, body: '@mexerica qa-bot' })).toBe(true)
    // Top-level confirmation comment echo is blocked.
    expect(
      isLinearBotOrLoop({
        actor: { id: 'u1', type: 'user' },
        body: formatConfirmationComment('QA Bot', 's1'),
      }),
    ).toBe(true)
    // Explicit human user actor with stable ID passes.
    expect(
      isLinearBotOrLoop({
        actor: { id: 'u2', type: 'user' },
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

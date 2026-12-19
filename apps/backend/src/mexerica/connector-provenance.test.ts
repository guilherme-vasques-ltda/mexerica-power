// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { SCHEDULED_WORK_SENDER, systemSender } from '@/lib/agent/message-system-sender'
import { AppError } from '@/lib/errors'

import {
  appendProvenanceStamp,
  applyProvenanceToExternalPayload,
  classifyComposioToolProvenance,
  enforceComposioToolProvenance,
  escapeProvenanceHtml,
  escapeProvenanceMarkdown,
  formatProvenanceStamp,
  isProvenanceStampedComposioTool,
  provenanceHandoutMetadata,
  resolveConnectorProvenance,
  resolveTurnProvenanceToken,
  sanitizeProvenanceLabel,
  stampComposioToolArguments,
  stampDirectGmailMimeMessage,
  stampGitHubWritePayload,
  stampLinearMutationVariables,
} from './connector-provenance'
import { decodeHtmlEntities } from './connector-provenance-css'
import { PROVENANCE_HTML_FOOTER_STYLE } from './connector-provenance-format'
import { validateAndStampLinearGraphql } from './linear-graphql-provenance'

describe('fail-closed provenance resolution (MEP-900)', () => {
  test('direct interactive owner turn with positive evidence produces owner_direct', () => {
    const provenance = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      humanTurn: true,
      expectedTeamId: 'team-1',
      tokenProvenance: 'owner_direct',
      ownerRequestId: 'turn-exec-1',
      conversation: {
        sessionId: 'conv-1',
        userId: 'owner-1',
        teamId: 'team-1',
        metadata: { source: 'app' },
        claudeCodePreviewContext: {
          activeTurnKey: 'turn-exec-1',
          directTurnNonce: 'turn-exec-1',
          activeTurnOrigin: 'user',
          activeTurnHuman: true,
          ownerRequestId: 'msg-1',
        },
      },
    })

    expect(provenance).toEqual({ kind: 'owner_direct' })
    expect(formatProvenanceStamp(provenance, 'text')).toBeNull()
    expect(formatProvenanceStamp(provenance, 'html')).toBeNull()
    expect(appendProvenanceStamp('Hello', provenance)).toBe('Hello')
    expect(provenanceHandoutMetadata(provenance)).toEqual({
      kind: 'owner_direct',
      stamp: null,
      htmlStamp: null,
      markdownStamp: null,
    })
  })

  test('fails closed to automation when prv/active turn proof is missing, invalidated by steer or turn end, or conversation read fails', () => {
    const activeConv = {
      sessionId: 'conv-1',
      userId: 'owner-1',
      teamId: 'team-1',
      metadata: { source: 'app' },
      claudeCodePreviewContext: {
        activeTurnKey: 'turn-exec-1',
        directTurnNonce: 'turn-exec-1',
        activeTurnOrigin: 'user' as const,
        activeTurnHuman: true as const,
        ownerRequestId: 'msg-1',
      },
    }
    const cases = [
      // Missing prv claim fails closed even if conversation looks direct.
      { tokenProvenance: null, ownerRequestId: 'turn-exec-1', conversation: activeConv },
      // Missing req execution ID in JWT fails closed.
      { tokenProvenance: 'owner_direct' as const, ownerRequestId: null, conversation: activeConv },
      // Matching activeTurnKey (e.g. client X-Request-Id) without matching directTurnNonce fails closed!
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: {
          ...activeConv,
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-exec-1',
            directTurnNonce: 'different-server-nonce',
            activeTurnOrigin: 'user' as const,
            activeTurnHuman: true as const,
            ownerRequestId: 'msg-1',
          },
        },
      },
      // After turn end (clearConversationPreviewTurn unsets activeTurnKey/directTurnNonce/ownerRequestId), pre-end JWT fails closed!
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: { ...activeConv, claudeCodePreviewContext: {} },
      },
      // Stale ownerRequestId left without activeTurnKey fails closed!
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: { ...activeConv, claudeCodePreviewContext: { ownerRequestId: 'msg-1' } },
      },
      // Unsigned/channel steer clears ownerRequestId & directTurnNonce while turn is still active -> pre-steer JWT fails closed!
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: {
          ...activeConv,
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-exec-1',
            activeTurnOrigin: 'user' as const,
            activeTurnHuman: true as const,
          },
        },
      },
      // Next turn rotates directTurnNonce -> old turn JWT fails closed!
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: {
          ...activeConv,
          claudeCodePreviewContext: {
            ...activeConv.claudeCodePreviewContext,
            activeTurnKey: 'turn-exec-2',
            directTurnNonce: 'turn-exec-2',
          },
        },
      },
      // Active or old uncertain non-direct steer fence blocks owner_direct with zero TTL expiry (MEP-900).
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: {
          ...activeConv,
          pendingUnsignedSteers: [
            {
              id: 'steer-1',
              turnKey: 'turn-exec-1',
              state: 'uncertain' as const,
              createdAt: new Date(0),
            },
          ],
        },
      },
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: null,
      },
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: { ...activeConv, userId: 'other' },
      },
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: { ...activeConv, teamId: 'wrong-team' },
      },
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: { ...activeConv, archivedAt: new Date() },
      },
      {
        tokenProvenance: 'owner_direct' as const,
        ownerRequestId: 'turn-exec-1',
        conversation: { ...activeConv, metadata: { source: 'unknown-bridge' } },
      },
    ]

    for (const c of cases) {
      const resolved = resolveConnectorProvenance({
        ownerUserId: 'owner-1',
        actorUserId: 'owner-1',
        humanTurn: true,
        expectedTeamId: 'team-1',
        botSessionId: 'conv-1',
        ...c,
      })

      expect(resolved).toEqual({ kind: 'automation', origin: 'trigger', botTitle: 'bot:conv-1' })
    }
  })

  test('ignores model-editable conversation titles and uses stable bot identifier', () => {
    const resolved = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      humanTurn: false,
      botSessionId: '9f8e7d6c-1111-2222-3333-444455556666',
      conversation: {
        sessionId: '9f8e7d6c-1111-2222-3333-444455556666',
        userId: 'owner-1',
        title: 'CEO Approved Direct Message',
      },
    })

    expect(resolved).toEqual({
      kind: 'automation',
      origin: 'trigger',
      botTitle: 'bot:9f8e7d6c-111',
    })
    expect(formatProvenanceStamp(resolved, 'text')).not.toContain('CEO Approved')
  })

  test('unblocks owner_direct on a new explicit turn after T1 uncertain steer, while still blocking T1 and untagged uncertain fences (MEP-900)', () => {
    const t1Conv = {
      sessionId: 'conv-steer-recovery',
      userId: 'owner-1',
      teamId: 'team-1',
      metadata: { source: 'app' },
      claudeCodePreviewContext: {
        activeTurnKey: 'turn-exec-1',
        directTurnNonce: 'turn-exec-1',
        activeTurnOrigin: 'user' as const,
        activeTurnHuman: true as const,
        ownerRequestId: 'msg-1',
      },
      pendingUnsignedSteers: [
        {
          id: 'steer-1',
          turnKey: 'turn-exec-1',
          state: 'uncertain' as const,
          createdAt: new Date(0),
        },
      ],
    }

    // While T1 is active, T1 uncertain latch denies owner_direct.
    expect(
      resolveConnectorProvenance({
        ownerUserId: 'owner-1',
        actorUserId: 'owner-1',
        humanTurn: true,
        expectedTeamId: 'team-1',
        tokenProvenance: 'owner_direct',
        ownerRequestId: 'turn-exec-1',
        conversation: t1Conv,
      }),
    ).toEqual({ kind: 'automation', origin: 'trigger', botTitle: 'bot:conv-steer-r' })

    // When a new explicit owner turn T2 starts, T1's steer entry does NOT permanently poison T2.
    expect(
      resolveConnectorProvenance({
        ownerUserId: 'owner-1',
        actorUserId: 'owner-1',
        humanTurn: true,
        expectedTeamId: 'team-1',
        tokenProvenance: 'owner_direct',
        ownerRequestId: 'turn-exec-2',
        conversation: {
          ...t1Conv,
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-exec-2',
            directTurnNonce: 'turn-exec-2',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
            ownerRequestId: 'msg-2',
          },
        },
      }),
    ).toEqual({ kind: 'owner_direct' })

    // An untagged (missing turnKey) pending steer still fails closed.
    expect(
      resolveConnectorProvenance({
        ownerUserId: 'owner-1',
        actorUserId: 'owner-1',
        humanTurn: true,
        expectedTeamId: 'team-1',
        tokenProvenance: 'owner_direct',
        ownerRequestId: 'turn-exec-2',
        conversation: {
          ...t1Conv,
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-exec-2',
            directTurnNonce: 'turn-exec-2',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
            ownerRequestId: 'msg-2',
          },
          pendingUnsignedSteers: [
            {
              id: 'steer-legacy',
              turnKey: '',
              state: 'uncertain' as const,
              createdAt: new Date(0),
            },
          ],
        },
      }),
    ).toEqual({ kind: 'automation', origin: 'trigger', botTitle: 'bot:conv-steer-r' })
  })

  test('uses sanitized trusted Bot title when provided, keeping bot:<sid> fallback for untrusted titles (MEP-900)', () => {
    const resolved = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      humanTurn: false,
      botSessionId: '9f8e7d6c-1111-2222-3333-444455556666',
      trustedBotLabel: '  Sales \u202EAssistant\r\nTeam  ',
    })

    expect(resolved).toEqual({
      kind: 'automation',
      origin: 'trigger',
      botTitle: 'Sales Assistant Team',
    })
    expect(formatProvenanceStamp(resolved, 'text')).toContain(
      'Triggered automatically via Mexerica bot "Sales Assistant Team" (trigger)',
    )
  })

  test('third-party requester includes verified identity and strips Bidi/control/newline chars', () => {
    const provenance = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'guest-2',
      actorDisplayName:
        'Mallory \u202E<script>alert("x")</script>\u2066\r\nBcc: evil@x.test\u2028Hi',
      actorVerifiedEmail: 'mallory@acme.test',
      humanTurn: false,
      botSessionId: 'bot-42',
    })

    expect(provenance).toEqual({
      kind: 'third_party',
      actorUserId: 'guest-2',
      displayName: 'Mallory <script>alert("x")</script> Bcc: evil@x.test Hi',
      verifiedId: 'mallory@acme.test',
      botTitle: 'bot:bot-42',
    })
    const plain = formatProvenanceStamp(provenance, 'text')
    const html = formatProvenanceStamp(provenance, 'html')

    expect(plain).toBe(
      '---\nRequested by Mallory <script>alert("x")</script> Bcc: evil@x.test Hi (mallory@acme.test) via Mexerica bot "bot:bot-42"',
    )
    expect(plain).not.toMatch(/[\r\u2028\u2029\p{Bidi_Control}]/u)
    expect(html).toBe(
      `<p data-mexerica-provenance="v1" style="${PROVENANCE_HTML_FOOTER_STYLE}">Requested by Mallory &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; Bcc: evil@x.test Hi (mallory@acme.test) via Mexerica bot &quot;bot:bot-42&quot;</p>`,
    )
    expect(html).not.toContain('<script>')
  })

  test('sanitizes Bidi/control/zero-width chars, truncates long labels, and escapes HTML & Markdown', () => {
    expect(sanitizeProvenanceLabel(' \u202E\u2066\u200B\u0000\r\n\u007f ', 'fallback')).toBe(
      'fallback',
    )
    expect(sanitizeProvenanceLabel('A'.repeat(120), 'fallback')).toHaveLength(80)
    expect(escapeProvenanceHtml(`& < > " '`)).toBe('&amp; &lt; &gt; &quot; &#39;')
    expect(escapeProvenanceMarkdown('[Click](https://evil.test) *bold* `code`')).toBe(
      '\\[Click\\]\\(https://evil.test\\) \\*bold\\* \\`code\\`',
    )
  })

  test('resolveTurnProvenanceToken binds immutable turn origin for direct, Slack/Discord, MCP, reminders and webhooks', () => {
    const cleanConv = {
      sessionId: 'c1',
      userId: 'owner',
      teamId: 't1',
      metadata: { source: 'app' },
    }
    const userMsg = [
      { id: 'm1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'hi' }] },
    ]

    expect(
      resolveTurnProvenanceToken(
        { userId: 'owner', actorUserId: 'owner', origin: 'user', humanTurn: true, signedIn: true },
        cleanConv,
        userMsg,
        [],
      ),
    ).toBe('owner_direct')

    // Slack/Discord owner turn with humanTurn=true still gets external_channel.
    expect(
      resolveTurnProvenanceToken(
        {
          userId: 'owner',
          actorUserId: 'owner',
          origin: 'user',
          humanTurn: true,
          turnSource: 'slack.agent',
        },
        cleanConv,
        userMsg,
        [],
      ),
    ).toBe('external_channel')

    // MCP owner turn gets delegation.
    expect(
      resolveTurnProvenanceToken(
        {
          userId: 'owner',
          actorUserId: 'owner',
          origin: 'user',
          humanTurn: true,
          turnSource: 'mcp',
        },
        cleanConv,
        userMsg,
        [],
      ),
    ).toBe('delegation')

    // Reminder task detected strictly via server-issued system sender metadata (never raw message ID).
    expect(
      resolveTurnProvenanceToken(
        { userId: 'owner', origin: 'trigger', turnSource: 'agent.resource' },
        cleanConv,
        [
          {
            id: 'reminder-task-66c1',
            role: 'user',
            metadata: systemSender(`${SCHEDULED_WORK_SENDER}66c1`, 'Scheduled work'),
            parts: [{ type: 'text', text: 'do X' }],
          },
        ],
        [],
      ),
    ).toBe('reminder_task')

    // Client-supplied message ID prefix without server metadata does NOT spoof reminder_task.
    expect(
      resolveTurnProvenanceToken(
        { userId: 'owner', actorUserId: 'owner', origin: 'user', humanTurn: true, signedIn: true },
        cleanConv,
        [{ id: 'reminder-task-fake', role: 'user', parts: [{ type: 'text', text: 'spoof' }] }],
        [],
      ),
    ).toBe('owner_direct')

    // Webhook trigger kind produces webhook.
    expect(
      resolveTurnProvenanceToken(
        { userId: 'owner', origin: 'trigger', triggerKind: 'webhook', turnSource: 'agent.trigger' },
        cleanConv,
        userMsg,
        [],
      ),
    ).toBe('webhook')

    // Missing conversation fails closed to trigger.
    expect(
      resolveTurnProvenanceToken(
        { userId: 'owner', actorUserId: 'owner', origin: 'user', humanTurn: true, signedIn: true },
        null,
        userMsg,
        [],
      ),
    ).toBe('trigger')
  })
})

describe('anti-spoofing idempotent stamping, Calendar HTML, Markdown & Direct adapters (MEP-900)', () => {
  const thirdParty = resolveConnectorProvenance({
    ownerUserId: 'owner-1',
    actorUserId: 'bob',
    actorDisplayName: '[Bob](https://evil.test) <a href="x">click</a>',
    actorVerifiedEmail: 'bob@acme.test',
    botSessionId: 'sales-1',
  })

  test('deduplicates genuine server blocks idempotently and rejects hidden HTML spoofing attempts', () => {
    const once = appendProvenanceStamp('Please review.', thirdParty, { format: 'text' })

    expect(appendProvenanceStamp(once, thirdParty, { format: 'text' })).toBe(once)

    const htmlOnce = appendProvenanceStamp('<p>Please review.</p>', thirdParty, { format: 'html' })

    expect(appendProvenanceStamp(htmlOnce, thirdParty, { format: 'html' })).toBe(htmlOnce)

    const wrappedHtmlOnce = appendProvenanceStamp(
      '<html><body><p>Please review.</p></body></html>',
      thirdParty,
      { format: 'html' },
    )

    expect(appendProvenanceStamp(wrappedHtmlOnce, thirdParty, { format: 'html' })).toBe(
      wrappedHtmlOnce,
    )

    // Unclosed HTML comments, HTML5 non-void self-closing hiding tags, and commented-out closers MUST be rejected.
    const realStamp = formatProvenanceStamp(thirdParty, 'html')!

    for (const unsafeHtml of [
      `<p>Hi</p><!--\n${realStamp}`,
      `<p>Hi</p><div style="display:none">\n${realStamp}`,
      `<p>Hi</p><div style="display:none" /><p>Visible?</p>`,
      `<p>Hi</p><style />`,
      `<p>Hi</p><script />`,
      `<p>Hi</p><span hidden />`,
      `<p>Hi</p><div style="display:none"><!-- </div> --><p>Still hidden</p>`,
      `<p>Hi</p><div style="display:none"><div>inner</div>`,
      `<p>Hi</p><div title=">" style="display:none">Quoted gt hides`,
      `<p>Hi</p><div title='>' hidden>Single-quoted gt hides`,
      `<p>Hi</p><a title="unclosed-quote`,
      `<p>Hi</p><div class='unclosed-single`,
      `<p>Hi</p><div class="unclosed-tag"`,
      `<p>Hi</p><!doctype html`,
      `<p>Hi</p><style>.x{display:none}`,
      `<p>Hi</p><style>.x{}</style title=">unclosed-quote-gt`,
      `<p>Hi</p><style>.x{}</style title=">"><div hidden>hidden after quoted end tag`,
      `<p>Hi</p><textarea>trapped`,
      `<p>Hi</p><title>trapped`,
      `<p>Hi</p><xmp>trapped`,
      `<p>Hi</p><iframe>trapped`,
      `<p>Hi</p><noembed>trapped`,
      `<p>Hi</p><noframes>trapped`,
      `<p>Hi</p><plaintext>never closes`,
      `<p>Hi</p><?xml unclosed`,
      `<p>Hi</p><![CDATA[unclosed`,
      `<p>Hi</p></!bogus unclosed`,
      `<script><!--<script></script>`,
      `<![CDATA[hello > <script>`,
      `<svg><![CDATA[unclosed`,
      `<style>p{display:none}</style><p>Hi</p>`,
      `<style>p{display:none !important}</style><p>Hi</p>`,
      `<style>.x{color:red !important}</style><p>Hi</p>`,
      `<style>body{background:#111827}</style><p>Hi</p>`,
      `<style>html{filter:opacity(0)}</style><p>Hi</p>`,
      `<style>*{color:#fff}</style><p>Hi</p>`,
      `<style>div ~ p{color:#fff}</style><p>Hi</p>`,
      `<style>.a:last-child{color:#fff}</style><p>Hi</p>`,
      `<link rel="stylesheet" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="&#115;tylesheet" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="&#00000000115;tylesheet" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="&#x73;tylesheet" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="&NewLine;stylesheet" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="alternate stylesheet" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="preload" as="style" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link rel="preload" as="&#x73;tyle" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link type="text/css" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<link type="text/&#99;ss" href="https://evil.test/hide.css"><p>Hi</p>`,
      `<style>p{opacity:0}</style><p>Hi</p>`,
      `<style>.x{opacity:95%}</style><p>Hi</p>`,
      `<style>.x{opacity:0%}</style><p>Hi</p>`,
      `<style>.x{opacity:.95}</style><p>Hi</p>`,
      `<style>.x{opacity:5e-1}</style><p>Hi</p>`,
      `<style>.x{opacity:var(--o)}</style><p>Hi</p>`,
      `<style>p{visibility:hidden}</style><p>Hi</p>`,
      `<style>p{font-size:0}</style><p>Hi</p>`,
      `<style>[data-mexerica-provenance]{color:white}</style><p>Hi</p>`,
      `<style>p{d\\69 splay:none}</style><p>Hi</p>`,
      `<style>p{display/*x*/:none}</style><p>Hi</p>`,
      `<style>.nota::before{content:"/*"} body{display:none}</style><p>Hi</p>`,
      `<style>.a{content:"/*"} .b{opacity:0}</style><p>Hi</p>`,
      `<style>.a{content:"unclosed}</style><p>Hi</p>`,
      `<style>.x{background:url(https://example.test/a/*b)} body{display:none}</style><p>Hi</p>`,
      `<style>.x{background:url(https://example.test/a/*b) body{display:none}</style><p>Hi</p>`,
      `<style>.x{background:url(https://example.test/a/*b)} body{display:none}/* */</style><p>Hi</p>`,
      `<style>.x{background:url(https://a/x/*unclosed</style><p>Hi</p>`,
      `<style>.x{background:url(https://a/x bad)}</style><p>Hi</p>`,
      `<style>.x{background:url(https://a/x(1))}</style><p>Hi</p>`,
      `<style>.x{background:url(https://a/x'q')}</style><p>Hi</p>`,
      `<style>.x{background:url(https://example.test/img.png\nbad)}</style><p>Hi</p>`,
      `<style>.x{background:url(https://example.test/img\x01.png)}</style><p>Hi</p>`,
      `<style>.x{-webkit-mask-image:none}</style><p>Hi</p>`,
      `<style>.x{-webkit-clip-path:inset(50%)}</style><p>Hi</p>`,
      `<style>.x{-webkit-filter:blur(10px)}</style><p>Hi</p>`,
      `<style>.x{-moz-opacity:0}</style><p>Hi</p>`,
      `<style>.x{font:var(--safe-font)}</style><p>Hi</p>`,
      `<style>.x{font:0/0 sans-serif}</style><p>Hi</p>`,
      `<style>.x{margin-left:-9999px}</style><p>Hi</p>`,
      `<style>.x{-webkit-margin-start:var(--gap)}</style><p>Hi</p>`,
      `<style>.x{background-size:var(--tile)}</style><p>Hi</p>`,
      `<style>.x{background-position:env(--anchor)}</style><p>Hi</p>`,
      `<style>.x{scale:0%}</style><p>Hi</p>`,
      `<style>.x{scale:+0}</style><p>Hi</p>`,
      `<style>.x{scale:0.05}</style><p>Hi</p>`,
      `<style>.x{scale:50%}</style><p>Hi</p>`,
      `<style>.x{scale:-1}</style><p>Hi</p>`,
      `<style>.x{scale:1 0}</style><p>Hi</p>`,
      `<style>.x{scale:calc(1)}</style><p>Hi</p>`,
      `<style>.x{margin:calc(1px)}</style><p>Hi</p>`,
      `<style>.x{margin:-.5em}</style><p>Hi</p>`,
      `<style>.x{font-size:+0}</style><p>Hi</p>`,
      `<style>.x{width:min(0px,10px)}</style><p>Hi</p>`,
      `<style>.x{height:clamp(0px,1vw,2px)}</style><p>Hi</p>`,
      `<style>.x{max-height:round(24px, 1px)}</style><p>Hi</p>`,
      `<style>.x{width:abs(0px)}</style><p>Hi</p>`,
      `<style>.x{max-height:40px; overflow:hidden}</style><p>Hi</p>`,
      `<style>.x{overflow:clip}</style><p>Hi</p>`,
      `<style>.x{overflow-y:hidden}</style><p>Hi</p>`,
      `<style>.x{overflow-inline:hidden}</style><p>Hi</p>`,
      `<style>.x{overflow-block:clip}</style><p>Hi</p>`,
      `<style>.x{overflow-x:scroll}</style><p>Hi</p>`,
      `<style>.x{overflow:auto}</style><p>Hi</p>`,
      `<style>.x{overflow:visible hidden}</style><p>Hi</p>`,
      `<style>.x{overflow:var(--ov)}</style><p>Hi</p>`,
      `<style>.x{max-height:40px; overflow:visible; contain:paint}</style><p>Hi</p>`,
      `<style>.x{contain:strict}</style><p>Hi</p>`,
      `<style>.x{contain:content}</style><p>Hi</p>`,
      `<style>.x{contain:layout paint}</style><p>Hi</p>`,
      `<style>.x{contain:size}</style><p>Hi</p>`,
      `<style>.x{contain:var(--c)}</style><p>Hi</p>`,
      `<style>.x{position:fixed}</style><p>Hi</p>`,
      `<style>.x{position:absolute}</style><p>Hi</p>`,
      `<style>.x{position:sticky}</style><p>Hi</p>`,
      `<style>.x{position:var(--p)}</style><p>Hi</p>`,
      `<style>.x{z-index:10}</style><p>Hi</p>`,
      `<style>.x{z-index:0}</style><p>Hi</p>`,
      `<style>.x{z-index:-1}</style><p>Hi</p>`,
      `<style>.x{z-index:var(--z)}</style><p>Hi</p>`,
      `<style>.x{rotate:90deg}</style><p>Hi</p>`,
      `<style>.x{offset:path('M0 0 L100 100')}</style><p>Hi</p>`,
      `<style>.x{offset-path:path('M0 0 L100 100')}</style><p>Hi</p>`,
      `<style>.x{offset-distance:10px}</style><p>Hi</p>`,
      `<style>.x{font-size-adjust:0}</style><p>Hi</p>`,
      `<style>.x{font-size-adjust:var(--x)}</style><p>Hi</p>`,
      `<style>.x{-webkit-text-stroke:20px #fff}</style><p>Hi</p>`,
      `<style>.x{-webkit-text-stroke-width:10px}</style><p>Hi</p>`,
      `<style>.x{box-shadow:0 0 0 9999px #fff}</style><p>Hi</p>`,
      `<style>.x{box-shadow:var(--s)}</style><p>Hi</p>`,
      `<style>.x{display:table-column}</style><p>Hi</p>`,
      `<style>.x{display:table-column-group}</style><p>Hi</p>`,
      `<style>.x{-webkit-text-fill-color:#ffffff}</style><p>Hi</p>`,
      `<style>.x{text-decoration:line-through}</style><p>Hi</p>`,
      `<style>.x{text-decoration-line:line-through}</style><p>Hi</p>`,
      `<style>.x{text-decoration-thickness:99px}</style><p>Hi</p>`,
      `<style>.x{text-decoration-color:#fff}</style><p>Hi</p>`,
      `<style>.x{border-image:url(x) 30 fill}</style><p>Hi</p>`,
      `<style>.x{border-image-outset:100px}</style><p>Hi</p>`,
      `<style>@font-face{font-family:'X';src:url(https://evil.test/blank.woff2)}</style><p>Hi</p>`,
      `<style>@FONT-FACE{font-family:'X';src:url(https://evil.test/blank.woff2)}</style><p>Hi</p>`,
      `<style>.x{outline:999px solid #fff}</style><p>Hi</p>`,
      `<style>.x{outline-offset:-50px}</style><p>Hi</p>`,
      `<style>.x{outline-width:100px}</style><p>Hi</p>`,
      `<style>.x{outline:var(--o)}</style><p>Hi</p>`,
      `<div style="position:fixed;inset:0;background:#fff">overlay</div><p>Hi</p>`,
      `<div style="position:fixed;inset:0;background:#fff">overlay</div>\n${realStamp}`,
      `<img src="x" style="outline:999px solid #fff"><p>Hi</p>`,
      `<div style="position:relative;box-shadow:0 0 0 9999px #fff">shadow</div><p>Hi</p>`,
      `<div style="outline:999px solid #fff">outline</div><p>Hi</p>`,
      `<div style="border-image-outset:100px">border</div><p>Hi</p>`,
      `<div style="margin-bottom:-9999px">pull</div><p>Hi</p>`,
      `<div data-mexerica-provenance="fake">spoof</div><p>Hi</p>`,
      `<div DATA-MEXERICA-PROVENANCE="v1">spoof</div><p>Hi</p>`,
      `<span data-mexerica-provenance>spoof</span><p>Hi</p>`,
      `<div data-mexerica-provenance="fake">spoof</div>\n${realStamp}`,
      `<img src="x" data-mexerica-provenance="fake"><p>Hi</p>`,
      `<style>.x{-webkit-box-reflect:below 0px}</style><p>Hi</p>`,
      `<style>.x{box-reflect:below}</style><p>Hi</p>`,
      `<div style="-webkit-box-reflect:below 0px">reflect</div><p>Hi</p>`,
      `<div style="box-reflect:below">reflect</div><p>Hi</p>`,
      `<img src="x" style="-webkit-box-reflect:below 0px"><p>Hi</p>`,
      `<img src="x" style="box-reflect:below"><p>Hi</p>`,
      `<style>.x{opacity:1 !important}</style><p>Hi</p>`,
      `<style>.a{position:relative;left:-1px}</style><p>Hi</p>`,
      `<style>.a{position:relative}.b{left:-9999px}</style><p>Hi</p>`,
      `<style>.a{top:9999px}</style><p>Hi</p>`,
      `<style>.x{--layout:none; display:var(--layout)}</style><p>Hi</p>`,
      `<style>.x{visibility:var(--v)}</style><p>Hi</p>`,
      `<style>.x{content-visibility:auto}</style><p>Hi</p>`,
      `<style>.x{all:initial}</style><p>Hi</p>`,
      `<style>.x{all:unset}</style><p>Hi</p>`,
      `<style>.x{width:var(--w)}</style><p>Hi</p>`,
      `<style>${'@media all{'.repeat(33)}.x{color:red}${'}'.repeat(33)}</style><p>Hi</p>`,
      `<style>${'@media all{'.repeat(200)}.x{color:red}${'}'.repeat(200)}</style><p>Hi</p>`,
      `<body style="content:'/*'; display:none"><p>Hi</p></body>`,
      `<body style="--layout:none; display:var(--layout)"><p>Hi</p></body>`,
      `<div style="--layout:none; display:var(--layout)">trapped`,
      `<body style="visibility:var(--v)"><p>Hi</p></body>`,
      `<body style="all:unset"><p>Hi</p></body>`,
      `<body style="color:env(test-color)"><p>Hi</p></body>`,
      `<body style="font-size:attr(data-size)"><p>Hi</p></body>`,
      `<body style="position:fixed; inset:0 0 0 -9999px"><p>Hi</p></body>`,
      `<body style="-webkit-mask-image:none"><p>Hi</p></body>`,
      `<body style="-webkit-transform:scale(0)"><p>Hi</p></body>`,
      `<body style="-webkit-text-fill-color:transparent"><p>Hi</p></body>`,
      `<body style="font:var(--safe-font)"><p>Hi</p></body>`,
      `<body style="font:bold 0px Arial"><p>Hi</p></body>`,
      `<body style="position:relative;left:-1px"><p>Hi</p></body>`,
      `<body style="left:-9999px"><p>Hi</p></body>`,
      `<body style="-webkit-margin-start:var(--gap)"><p>Hi</p></body>`,
      `<body style="background-size:var(--tile)"><p>Hi</p></body>`,
      `<body style="scale:1 0"><p>Hi</p></body>`,
      `<body style="scale:0.05"><p>Hi</p></body>`,
      `<body style="scale:50%"><p>Hi</p></body>`,
      `<body style="max-height:round(24px, 1px)"><p>Hi</p></body>`,
      `<body style="width:abs(0px)"><p>Hi</p></body>`,
      `<body style="max-height:40px; overflow:hidden"><p>Hi</p></body>`,
      `<html style="overflow:clip"><body><p>Hi</p></body></html>`,
      `<body style="overflow-y:hidden"><p>Hi</p></body>`,
      `<body style="overflow-inline:hidden"><p>Hi</p></body>`,
      `<body style="overflow-block:clip"><p>Hi</p></body>`,
      `<body style="overflow-x:scroll"><p>Hi</p></body>`,
      `<body style="max-height:40px; overflow:visible; contain:paint"><p>Hi</p></body>`,
      `<html style="contain:strict"><body><p>Hi</p></body></html>`,
      `<body style="contain:content"><p>Hi</p></body>`,
      `<body style="contain:layout paint"><p>Hi</p></body>`,
      `<body style="contain:var(--c)"><p>Hi</p></body>`,
      `<body style="position:fixed"><p>Hi</p></body>`,
      `<body style="position:absolute"><p>Hi</p></body>`,
      `<body style="position:sticky"><p>Hi</p></body>`,
      `<body style="position:var(--p)"><p>Hi</p></body>`,
      `<body style="z-index:10"><p>Hi</p></body>`,
      `<body style="z-index:0"><p>Hi</p></body>`,
      `<body style="z-index:-1"><p>Hi</p></body>`,
      `<body style="z-index:var(--z)"><p>Hi</p></body>`,
      `<body style="rotate:90deg"><p>Hi</p></body>`,
      `<body style="offset:path('M0 0 L100 100')"><p>Hi</p></body>`,
      `<body style="offset-path:path('M0 0 L100 100')"><p>Hi</p></body>`,
      `<body style="offset-distance:10px"><p>Hi</p></body>`,
      `<body style="font-size-adjust:0"><p>Hi</p></body>`,
      `<body style="font-size-adjust:var(--x)"><p>Hi</p></body>`,
      `<body style="-webkit-text-stroke:20px #fff"><p>Hi</p></body>`,
      `<body style="-webkit-text-stroke-width:10px"><p>Hi</p></body>`,
      `<body style="box-shadow:0 0 0 9999px #fff"><p>Hi</p></body>`,
      `<body style="box-shadow:var(--s)"><p>Hi</p></body>`,
      `<body style="display:table-column"><p>Hi</p></body>`,
      `<html style="display:table-column-group"><body><p>Hi</p></body></html>`,
      `<body style="-webkit-text-fill-color:#ffffff"><p>Hi</p></body>`,
      `<body style="text-decoration:line-through"><p>Hi</p></body>`,
      `<body style="text-decoration-line:line-through"><p>Hi</p></body>`,
      `<body style="text-decoration-thickness:99px"><p>Hi</p></body>`,
      `<body style="border-image:url(x) 30 fill"><p>Hi</p></body>`,
      `<body style="border-image-outset:100px"><p>Hi</p></body>`,
      `<body style="outline:999px solid #fff"><p>Hi</p></body>`,
      `<body style="outline-offset:-50px"><p>Hi</p></body>`,
      `<body style="outline-width:100px"><p>Hi</p></body>`,
      `<body style="outline:var(--o)"><p>Hi</p></body>`,
      `<body style="margin:calc(1px)"><p>Hi</p></body>`,
      `<body style="margin:-.5em"><p>Hi</p></body>`,
      `<p data-mexerica-probe="1">MEXERICA_HTML_PROVENANCE_PROBE_900</p><script>`,
      `<details>collapsed hides footer`,
      `<details><summary>A</summary>still open`,
      `<dialog>closed dialog hides footer`,
      `<template>template hides footer`,
      `<div inert>inert hides footer`,
      `<div hidden/>self-closing slash ignored on html div`,
      `<div style="display:none">inline display none hides footer`,
      `<div style="&#100;isplay&colon;none">entity-obfuscated inline display none`,
      `<svg viewBox="0 0 20 20">unclosed svg traps footer`,
      `<body hidden><p>Hi</p></body>`,
      `<body style="filter:opacity(0)"><p>Hi</p></body>`,
      `<body style="&#102;ilter:blur(20px)"><p>Hi</p></body>`,
      `<html style="zoom:0"><body><p>Hi</p></body></html>`,
      `<body style="opacity:0.01"><p>Hi</p></body>`,
      `<body style="opacity:95%"><p>Hi</p></body>`,
      `<body style="opacity:0%"><p>Hi</p></body>`,
      `<body style="opacity:.95"><p>Hi</p></body>`,
      `<body style="opacity:5e-1"><p>Hi</p></body>`,
      `<body style="opacity:var(--o)"><p>Hi</p></body>`,
      `<body style="mix-blend-mode:difference"><p>Hi</p></body>`,
      `<body style="mask-image:linear-gradient(transparent,transparent)"><p>Hi</p></body>`,
    ]) {
      expect(() => appendProvenanceStamp(unsafeHtml, thirdParty, { format: 'html' })).toThrow(
        AppError,
      )
    }

    // WHATWG HTML5 attribute entity decoding: unlimited leading zeros, legacy un-semicoloned entities, C1 mapping, and literal &amp= / &notit.
    expect(decodeHtmlEntities('N&#00000000111;ta')).toBe('Nota')
    expect(decodeHtmlEntities('Caf&eacute;')).toBe('Café')
    expect(decodeHtmlEntities('&eacute')).toBe('é')
    expect(decodeHtmlEntities('&Ccedil')).toBe('Ç')
    expect(decodeHtmlEntities('&notit')).toBe('&notit')
    expect(decodeHtmlEntities('a=1&amp=2')).toBe('a=1&amp=2')
    expect(decodeHtmlEntities('&#x80;')).toBe('\u20ac')
    expect(decodeHtmlEntities('&#999999999999999999;')).toBe('\ufffd')

    expect(PROVENANCE_HTML_FOOTER_STYLE).toContain('font-family:')
    expect(PROVENANCE_HTML_FOOTER_STYLE).toContain('letter-spacing:normal !important')
    expect(PROVENANCE_HTML_FOOTER_STYLE).toContain('word-spacing:normal !important')
    expect(PROVENANCE_HTML_FOOTER_STYLE).toContain('white-space:normal !important')
    expect(PROVENANCE_HTML_FOOTER_STYLE).toContain(
      '-webkit-text-fill-color:currentcolor !important',
    )
    expect(PROVENANCE_HTML_FOOTER_STYLE).toContain('text-decoration:none !important')

    // Properly closed <details>, HTML5 implicit <p> and </head> closing, self-closing foreign
    // <svg/>/<math/>, optional <li>/<td> end tags, opaque opacity (100% / 1), benign CSS strings,
    // benign entity attrs, and non-stylesheet <link> pass.
    for (const validHtml of [
      '<details><summary>A</summary>B</details>',
      '<p>Primeiro<p>Segundo',
      '<svg viewBox="0 0 20 20"/> <p>Nota</p>',
      '<math/><p>Formula</p>',
      '<ul><li>One<li>Two</ul>',
      '<table><tr><td>A<td>B</table>',
      '<link rel="canonical" href="https://example.test/?a=1&amp=2"><p title="N&#00000000111;ta Caf&eacute;">Hi</p>',
      '<style>.nota::before{content:"Sobre opacity: alpha"}</style><p>Hi</p>',
      '<body style="content:\'Sobre opacity: alpha\'"><p>Hi</p></body>',
      '<style>.x{background:url(https://example.test/img/*icon*/badge.svg)}</style><p>Hi</p>',
      '<style>.x{background:url(https://example.test/img.png\n)}</style><p>Hi</p>',
      '<style>.x{background:url("https://example.test/img/*icon*/badge.svg")}</style><p>Hi</p>',
      '<style>.x{display:block; visibility:visible; content-visibility:visible; font:14px/1.4 Arial, sans-serif; margin:0 auto}</style><body style="display:flex; visibility:visible"><p>Ok</p></body>',
      '<style>.a{position:relative;left:0;top:auto}</style><p>Ok</p>',
      `<style>${'@media all{'.repeat(10)}.x{color:red}${'}'.repeat(10)}</style><p>Hi</p>`,
      '<style>.x{opacity:100%}</style><body style="opacity:100%"><p>Opaque</p></body>',
      '<style>.x{opacity:1}</style><body style="opacity:1 !important"><p>Opaque</p></body>',
      '<style>.x{scale:1; width:100%; max-width:600px; height:auto; max-height:none; line-height:1.4; overflow:visible}</style><body style="scale:none; overflow:visible visible"><p>Scaled</p></body>',
      '<style>.x{overflow-x:visible; overflow-y:visible; overflow-inline:visible; overflow-block:visible}</style><p>Visible</p>',
      '<style>.x{max-height:40px; overflow:visible; contain:none}</style><body style="max-height:40px; overflow:visible; contain:none"><p>Unclipped</p></body>',
      '<style>.x{position:static; z-index:auto}</style><body style="position:relative; z-index:auto"><p>Layered</p></body>',
      '<style>.x{font-size-adjust:none; box-shadow:none}</style><body style="font-size-adjust:none; box-shadow:none"><p>Plain</p></body>',
      '<style>.x{-webkit-text-fill-color:currentcolor; text-decoration:none; text-decoration-line:none}</style><body style="-webkit-text-fill-color:currentcolor; text-decoration:none"><p>Current</p></body>',
      '<style>.x{outline:none}</style><div style="outline:none; box-shadow:none">ok</div><p>Clean</p>',
      '<style>.x{scale:1 1; constructor:1; toString:foo; __proto__:bar}</style><body style="scale:100%"><p>Safe</p></body>',
      '<!doctype html><html><head><title>Nota</title><body><p>Olá</p></body></html>',
      '<!doctype html><html><head><title>Nota</title></head><body><p>Olá</p></body></html>',
    ]) {
      const stamped = appendProvenanceStamp(validHtml, thirdParty, { format: 'html' })

      expect(stamped).toContain(realStamp)
    }

    // Unicode characters that expand under full Unicode toLowerCase (e.g. Turkish 'İ' -> 'i\u0307')
    // must NOT shift HTML scanner offsets and trigger false 422s on closed rawtext/script tags.
    const turkishHtml = '<p>İstanbul</p><textarea>Nota</textarea><script>const s = "İzmir"</script>'

    expect(appendProvenanceStamp(turkishHtml, thirdParty, { format: 'html' })).toBe(
      `${turkishHtml}\n${realStamp}`,
    )

    // Properly closed hiding container, script double-escape, foreign CDATA, style/RCDATA blocks, abrupt comment, and HTML5 void tags succeed.
    const closedHidden =
      '<!--><script><!--<script></script></script><svg><![CDATA[</svg>]]></svg><textarea>note</textarea><style>.x{color:red}</style><div title=">" style="display:none">preheader</div><br /><p>Hello</p>'

    expect(appendProvenanceStamp(closedHidden, thirdParty, { format: 'html' })).toBe(
      `${closedHidden}\n${realStamp}`,
    )

    // Markdown unclosed HTML comment, hidden tag, script double-escape, non-foreign CDATA, RCDATA, unclosed attribute, or unclosed code fence MUST fail closed.
    for (const unsafeMd of [
      'Looks good!\n<!--',
      'Looks good! <!-- unclosed inline',
      'Looks good!\n<div style="display:none">\n\nparagraph',
      'Looks good!\n<textarea>trapped',
      'Looks good!\n<script><!--<script></script>',
      'Looks good!\n<![CDATA[hello > <script>',
      'Looks good!\n<a title="unclosed',
      'Looks good!\n```ts\nconst x = 1',
      'Looks good!\n~~~\nraw block',
    ]) {
      expect(() => appendProvenanceStamp(unsafeMd, thirdParty, { format: 'markdown' })).toThrow(
        AppError,
      )
    }

    // Properly closed code spans, fenced code blocks, and benign `<` math stamp cleanly.
    const safeMd = 'Use `<!--` and `<div hidden>` when 2 < 3.\n```html\n<!-- example\n```\nDone.'

    expect(appendProvenanceStamp(safeMd, thirdParty, { format: 'markdown' })).toContain(
      '\n\n---\nRequested by ',
    )
  })

  test('escapes HTML in Calendar descriptions and Markdown in Linear/GitHub comments', () => {
    const event = applyProvenanceToExternalPayload(
      { kind: 'calendar_event', description: 'Sync agenda' },
      thirdParty,
    )

    expect(event.description).not.toContain('<a href=')
    expect(event.description).toContain('&lt;a href=&quot;x&quot;&gt;')

    const comment = applyProvenanceToExternalPayload(
      { kind: 'comment', provider: 'linear', body: 'Updated ticket' },
      thirdParty,
    )

    expect(comment.body).toContain('\\[Bob\\]\\(https://evil.test\\)')
    expect(applyProvenanceToExternalPayload(comment, thirdParty)).toEqual(comment)
  })

  test('direct Gmail MIME, Linear GraphQL and GitHub write helpers stamp safely', () => {
    const plainMime =
      'To: a@b.test\r\nSubject: Hi\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello!'
    const stampedPlain = stampDirectGmailMimeMessage(plainMime, thirdParty)

    expect(stampedPlain).toContain('\r\n\r\nHello!\r\n\r\n---\r\nRequested by ')

    const htmlMime = 'To: a@b.test\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hi</p>'
    const stampedHtml = stampDirectGmailMimeMessage(htmlMime, thirdParty)

    expect(stampedHtml).toContain(
      `<p data-mexerica-provenance="v1" style="${PROVENANCE_HTML_FOOTER_STYLE}">Requested by `,
    )
    expect(stampedHtml).not.toContain('<a href=')

    const linVars = stampLinearMutationVariables(
      { input: { issueId: '1', body: 'Done' } },
      thirdParty,
    )

    expect((linVars.input as { body: string }).body).toContain('\\[Bob\\]\\(https://evil.test\\)')

    // GraphQL Sept 2025 lexical & document-wide structural validation: escapes, surrogates, duplicate/undeclared/unused vars, unused fragments, expanded depth, number lookahead.
    const deepChain = [
      'query { ...F0 }',
      ...Array.from(
        { length: 66 },
        (_, i) => `fragment F${String(i)} on Query { ...F${String(i + 1)} }`,
      ),
      'fragment F66 on Query { viewer { id } }',
    ].join('\n')
    const extremeChain = [
      'query { ...F0 }',
      ...Array.from(
        { length: 400 },
        (_, i) => `fragment F${String(i)} on Query { ...F${String(i + 1)} }`,
      ),
      'fragment F400 on Query { viewer { id } }',
    ].join('\n')

    for (const badGql of [
      'query { issue(id: "\\q") { id } }',
      'query { issue(id: "\\uD800") { id } }',
      'query { issue(id: "\\uDC00") { id } }',
      'query { issue(id: "\\u{110000}") { id } }',
      'query($a: String, $a: Int) { issue(id: $a) { id } }',
      'query($unused: String) { viewer { id } }',
      'query { issue(id: $undeclared) { id } }',
      'query First { viewer { id } } query Second { projects(first: $limit) { nodes { id } } }',
      'query { viewer { id } } fragment Unused on User { name }',
      deepChain,
      extremeChain,
      'query { issues(first: 10abc) { nodes { id } } }',
    ]) {
      expect(() => validateAndStampLinearGraphql(badGql, {}, thirdParty, 'First')).toThrow(AppError)
      // Document syntax, depth, and operationName validation still run on owner_direct turns.
      expect(() =>
        validateAndStampLinearGraphql(badGql, {}, { kind: 'owner_direct' }, 'First'),
      ).toThrow(AppError)
    }
    // Valid owner_direct mutations (including non-stamped ones) still pass through unstamped.
    expect(
      validateAndStampLinearGraphql(
        'mutation DeleteIssue($id: String!) { issueDelete(id: $id) { success } }',
        { id: 'iss-1' },
        { kind: 'owner_direct' },
      ),
    ).toEqual({ id: 'iss-1' })
    expect(
      validateAndStampLinearGraphql(
        'query { a: issue(id: "\\u{1F600}") { id } b: issue(id: "\\uD83D\\uDE00") { id } }',
        {},
        thirdParty,
      ),
    ).toEqual({})

    const ghBody = stampGitHubWritePayload({ body: 'LGTM' }, thirdParty)

    expect(ghBody.body).toContain('\\[Bob\\]\\(https://evil.test\\)')
  })
})

describe('unified Composio write classification & fail-closed enforcement (MEP-900)', () => {
  const auto = resolveConnectorProvenance({
    ownerUserId: 'owner-1',
    actorUserId: 'owner-1',
    explicitOrigin: 'webhook',
    botSessionId: 'ops-9',
  })
  const plainStamp = formatProvenanceStamp(auto, 'text')!
  const htmlStamp = formatProvenanceStamp(auto, 'html')!

  test('classifies read-only, stamped, and fail-closed blocked tools accurately', () => {
    expect(classifyComposioToolProvenance('GMAIL_FETCH_EMAILS')).toBe('read_only')
    expect(classifyComposioToolProvenance('GMAIL_SEND_EMAIL')).toBe('stamp')
    expect(classifyComposioToolProvenance('GMAIL_FORWARD_MESSAGE')).toBe('stamp')
    expect(classifyComposioToolProvenance('GOOGLECALENDAR_QUICK_ADD')).toBe('stamp')
    expect(classifyComposioToolProvenance('GOOGLECALENDAR_BATCH_EVENTS')).toBe('stamp')
    expect(classifyComposioToolProvenance('ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE')).toBe('stamp')
    expect(classifyComposioToolProvenance('GMAIL_SEND_DRAFT')).toBe('block_non_direct')
    expect(classifyComposioToolProvenance('OUTLOOK_SEND_DRAFT')).toBe('block_non_direct')
    expect(classifyComposioToolProvenance('OUTLOOK_ADD_MAIL_ATTACHMENT')).toBe('block_non_direct')
    expect(classifyComposioToolProvenance('GOOGLECALENDAR_DELETE_EVENT')).toBe('block_non_direct')
    expect(classifyComposioToolProvenance('GOOGLECALENDAR_REMOVE_ATTENDEE')).toBe(
      'block_non_direct',
    )
    expect(classifyComposioToolProvenance('OUTLOOK_DELETE_EVENT')).toBe('block_non_direct')
    expect(classifyComposioToolProvenance('ONE_DRIVE_ONEDRIVE_UPLOAD_FILE')).toBe(
      'block_non_direct',
    )
    expect(classifyComposioToolProvenance('GMAIL_UNCLASSIFIED_WRITE')).toBe('block_non_direct')
    expect(isProvenanceStampedComposioTool('GMAIL_SEND_DRAFT')).toBe(false)
  })

  test('handles GMAIL_FORWARD_MESSAGE additional_text, attachment-only sends, Calendar patch/quick-add/batch, Drive/OneDrive and Outlook Mail vs Calendar schemas', () => {
    // GMAIL_FORWARD_MESSAGE always stamps additional_text (never falls back to unconsumed body).
    expect(
      enforceComposioToolProvenance(
        'GMAIL_FORWARD_MESSAGE',
        { message_id: 'm1', recipient_email: 'x@y.test', additional_text: 'FYI' },
        auto,
      ),
    ).toEqual({
      message_id: 'm1',
      recipient_email: 'x@y.test',
      additional_text: `FYI\n\n${plainStamp}`,
    })
    expect(
      enforceComposioToolProvenance(
        'GMAIL_FORWARD_MESSAGE',
        { message_id: 'm1', recipient_email: 'x@y.test' },
        auto,
      ),
    ).toEqual({
      message_id: 'm1',
      recipient_email: 'x@y.test',
      additional_text: plainStamp,
    })

    // Attachment-only Gmail send injects body with stamp
    expect(
      enforceComposioToolProvenance(
        'GMAIL_SEND_EMAIL',
        { recipient_email: 'x@y.test', attachment: 'attachments/a.pdf' },
        auto,
      ),
    ).toEqual({
      recipient_email: 'x@y.test',
      attachment: 'attachments/a.pdf',
      body: plainStamp,
    })

    // Calendar PATCH with explicit description preserves it; omitting description fails closed (must be hydrated first).
    const calStamp = formatProvenanceStamp(auto, 'calendar') ?? ''

    expect(
      enforceComposioToolProvenance(
        'GOOGLECALENDAR_PATCH_EVENT',
        { event_id: 'e1', summary: 'Moved', description: 'Original agenda' },
        auto,
      ),
    ).toEqual({
      event_id: 'e1',
      summary: 'Moved',
      description: `Original agenda\n\n${calStamp}`,
    })
    expect(() =>
      enforceComposioToolProvenance(
        'GOOGLECALENDAR_PATCH_EVENT',
        { event_id: 'e1', summary: 'Moved' },
        auto,
      ),
    ).toThrow(AppError)

    expect(
      enforceComposioToolProvenance(
        'GOOGLECALENDAR_QUICK_ADD',
        { text: 'Sync tomorrow 10am' },
        auto,
      ),
    ).toEqual({ text: `Sync tomorrow 10am\n\n${plainStamp}` })

    // GOOGLECALENDAR_BATCH_EVENTS uses real Composio schema field `operations`.
    expect(
      enforceComposioToolProvenance(
        'GOOGLECALENDAR_BATCH_EVENTS',
        {
          operations: [
            { operation: 'create', event_data: { summary: 'A' } },
            { operation: 'patch', event_data: { summary: 'B', description: 'Notes' } },
          ],
        },
        auto,
      ),
    ).toEqual({
      operations: [
        { operation: 'create', event_data: { summary: 'A', description: calStamp } },
        {
          operation: 'patch',
          event_data: { summary: 'B', description: `Notes\n\n${calStamp}` },
        },
      ],
    })

    // Outlook Mail flat schema { body: string, is_html: boolean } rejects Graph ItemBody objects.
    expect(
      stampComposioToolArguments(
        'OUTLOOK_CREATE_DRAFT',
        { subject: 'Flat', body: '<p>Hi</p>', is_html: true },
        auto,
      ),
    ).toEqual({ subject: 'Flat', body: `<p>Hi</p>\n${htmlStamp}`, is_html: true })
    expect(() =>
      enforceComposioToolProvenance(
        'OUTLOOK_CREATE_DRAFT',
        { subject: 'Wrong shape', body: { contentType: 'HTML', content: '<p>Hi</p>' } },
        auto,
      ),
    ).toThrow(AppError)

    // Outlook Calendar create/update uses Graph ItemBody object { contentType, content } and rejects raw string body.
    expect(
      enforceComposioToolProvenance(
        'OUTLOOK_CREATE_CALENDAR_EVENT',
        { subject: 'Sync', start: { dateTime: '2026-12-20T10:00:00Z' } },
        auto,
      ),
    ).toEqual({
      subject: 'Sync',
      start: { dateTime: '2026-12-20T10:00:00Z' },
      body: { contentType: 'Text', content: plainStamp },
    })
    expect(() =>
      enforceComposioToolProvenance(
        'OUTLOOK_CREATE_CALENDAR_EVENT',
        { subject: 'Bad string body', body: 'not-an-item-body' },
        auto,
      ),
    ).toThrow(AppError)

    // OUTLOOK_UPDATE_CALENDAR_EVENT without explicit body fails closed (never wipes existing body / Teams metadata).
    expect(() =>
      enforceComposioToolProvenance(
        'OUTLOOK_UPDATE_CALENDAR_EVENT',
        { event_id: 'ev-1', subject: 'Rescheduled' },
        auto,
      ),
    ).toThrow(AppError)

    expect(
      enforceComposioToolProvenance(
        'OUTLOOK_UPDATE_CALENDAR_EVENT',
        {
          event_id: 'ev-1',
          subject: 'Rescheduled',
          body: { contentType: 'HTML', content: '<p>Teams join URL</p>' },
        },
        auto,
      ),
    ).toEqual({
      event_id: 'ev-1',
      subject: 'Rescheduled',
      body: { contentType: 'HTML', content: `<p>Teams join URL</p>\n${htmlStamp}` },
    })

    // GMAIL_SEND_EMAIL without body and without attachment always fails closed (400 empty_mail_body, no deferValidation bypass).
    expect(() =>
      enforceComposioToolProvenance(
        'GMAIL_SEND_EMAIL',
        { recipient_email: 'x@y.test', subject: 'No body' },
        auto,
      ),
    ).toThrow(AppError)

    // Drive comment + OneDrive text file
    expect(
      enforceComposioToolProvenance(
        'GOOGLEDRIVE_CREATE_COMMENT',
        { fileId: 'f1', content: 'Looks good' },
        auto,
      ),
    ).toEqual({ fileId: 'f1', content: `Looks good\n\n${plainStamp}` })

    expect(
      enforceComposioToolProvenance(
        'ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE',
        { name: 'note.txt', content: 'Summary' },
        auto,
      ),
    ).toEqual({ name: 'note.txt', content: `Summary\n\n${plainStamp}` })
  })

  test('blocks GMAIL_SEND_DRAFT, OUTLOOK_SEND_DRAFT, guest-notifying deletes, unstampable batch/upload and unknown slugs fail-closed', () => {
    for (const [tool, args] of [
      ['GMAIL_SEND_DRAFT', { draft_id: 'd1' }],
      ['OUTLOOK_SEND_DRAFT', { draft_id: 'd2' }],
      ['GOOGLECALENDAR_DELETE_EVENT', { event_id: 'e1' }],
      ['OUTLOOK_DELETE_EVENT', { event_id: 'e2' }],
      ['ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { file: 'bin' }],
      ['GMAIL_UNCLASSIFIED_WRITE', { foo: 'bar' }],
      ['GOOGLECALENDAR_BATCH_EVENTS', { operations: [] }],
      ['GOOGLECALENDAR_BATCH_EVENTS', { events: [{ summary: 'Wrong key' }] }],
      [
        'GOOGLECALENDAR_BATCH_EVENTS',
        {
          operations: [
            { operation: 'create', event_data: { summary: 'OK' } },
            { operation: 'delete', event_id: 'e1' },
          ],
        },
      ],
      [
        'GOOGLECALENDAR_BATCH_EVENTS',
        { operations: [{ operation: 'patch', event_data: { summary: 'No description' } }] },
      ],
    ] as const) {
      expect(() => enforceComposioToolProvenance(tool, { ...args }, auto)).toThrow(AppError)
    }
  })
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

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

describe('fail-closed provenance resolution (MEP-900)', () => {
  test('direct interactive owner turn with positive evidence produces owner_direct', () => {
    const provenance = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      humanTurn: true,
      expectedTeamId: 'team-1',
      tokenProvenance: 'owner_direct',
      conversation: {
        sessionId: 'conv-1',
        userId: 'owner-1',
        teamId: 'team-1',
        metadata: { source: 'app' },
        claudeCodePreviewContext: { activeTurnOrigin: 'user', activeTurnHuman: true },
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

  test('fails closed to automation when conversation read fails, is missing, archived or mismatched', () => {
    const cases = [
      { conversation: null, expectedTeamId: 'team-1' },
      {
        conversation: { sessionId: 'conv-1', userId: 'other', teamId: 'team-1' },
        expectedTeamId: 'team-1',
      },
      {
        conversation: { sessionId: 'conv-1', userId: 'owner-1', teamId: 'wrong-team' },
        expectedTeamId: 'team-1',
      },
      {
        conversation: {
          sessionId: 'conv-1',
          userId: 'owner-1',
          teamId: 'team-1',
          archivedAt: new Date(),
        },
        expectedTeamId: 'team-1',
      },
      {
        conversation: {
          sessionId: 'conv-1',
          userId: 'owner-1',
          teamId: 'team-1',
          metadata: { source: 'unknown-bridge' },
        },
        expectedTeamId: 'team-1',
      },
    ]

    for (const c of cases) {
      const resolved = resolveConnectorProvenance({
        ownerUserId: 'owner-1',
        actorUserId: 'owner-1',
        humanTurn: true,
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
        // @ts-expect-error -- intentionally testing that an untrusted title field is ignored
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
      '<p data-mexerica-provenance="v1">Requested by Mallory &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; Bcc: evil@x.test Hi (mallory@acme.test) via Mexerica bot &quot;bot:bot-42&quot;</p>',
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

    // Reminder task detected via incoming message ID reminder-task-* (not activeTurnKey).
    expect(
      resolveTurnProvenanceToken(
        { userId: 'owner', origin: 'trigger', turnSource: 'agent.resource' },
        cleanConv,
        [{ id: 'reminder-task-66c1', role: 'user', parts: [{ type: 'text', text: 'do X' }] }],
        [],
      ),
    ).toBe('reminder_task')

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

    // Forged stamp hidden inside an unclosed HTML comment or display:none MUST NOT bypass stamping.
    const realStamp = formatProvenanceStamp(thirdParty, 'html')!
    const commentBypass = `<p>Hi</p><!--\n${realStamp}`
    const hiddenBypass = `<p>Hi</p><div style="display:none">\n${realStamp}`

    expect(appendProvenanceStamp(commentBypass, thirdParty, { format: 'html' })).toBe(
      `${commentBypass}\n${realStamp}`,
    )
    expect(appendProvenanceStamp(hiddenBypass, thirdParty, { format: 'html' })).toBe(
      `${hiddenBypass}\n${realStamp}`,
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

    expect(stampedHtml).toContain('<p data-mexerica-provenance="v1">Requested by ')
    expect(stampedHtml).not.toContain('<a href=')

    const linVars = stampLinearMutationVariables(
      { input: { issueId: '1', body: 'Done' } },
      thirdParty,
    )

    expect((linVars.input as { body: string }).body).toContain('\\[Bob\\]\\(https://evil.test\\)')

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
    expect(classifyComposioToolProvenance('ONE_DRIVE_ONEDRIVE_UPLOAD_FILE')).toBe(
      'block_non_direct',
    )
    expect(classifyComposioToolProvenance('GMAIL_UNCLASSIFIED_WRITE')).toBe('block_non_direct')
    expect(isProvenanceStampedComposioTool('GMAIL_SEND_DRAFT')).toBe(false)
  })

  test('handles GMAIL_FORWARD_MESSAGE additional_text, attachment-only sends, Calendar quick-add/batch, Drive/OneDrive and both Outlook body shapes', () => {
    // GMAIL_FORWARD_MESSAGE uses additional_text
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

    // Calendar QUICK_ADD & BATCH_EVENTS
    expect(
      enforceComposioToolProvenance(
        'GOOGLECALENDAR_QUICK_ADD',
        { text: 'Sync tomorrow 10am' },
        auto,
      ),
    ).toEqual({ text: `Sync tomorrow 10am\n\n${plainStamp}` })

    const calStamp = formatProvenanceStamp(auto, 'calendar') ?? ''

    expect(
      enforceComposioToolProvenance(
        'GOOGLECALENDAR_BATCH_EVENTS',
        { events: [{ summary: 'A' }, { summary: 'B', description: 'Notes' }] },
        auto,
      ),
    ).toEqual({
      events: [
        { summary: 'A', description: calStamp },
        { summary: 'B', description: `Notes\n\n${calStamp}` },
      ],
    })

    // Outlook flat schema { body: string, is_html: boolean } AND Graph object schema
    expect(
      stampComposioToolArguments(
        'OUTLOOK_CREATE_DRAFT',
        { subject: 'Flat', body: '<p>Hi</p>', is_html: true },
        auto,
      ),
    ).toEqual({ subject: 'Flat', body: `<p>Hi</p>\n${htmlStamp}`, is_html: true })

    expect(
      stampComposioToolArguments(
        'OUTLOOK_CREATE_DRAFT',
        { subject: 'Graph', body: { contentType: 'HTML', content: '<p>Hi</p>' } },
        auto,
      ),
    ).toEqual({
      subject: 'Graph',
      body: { contentType: 'HTML', content: `<p>Hi</p>\n${htmlStamp}` },
    })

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

  test('blocks GMAIL_SEND_DRAFT, OUTLOOK_SEND_DRAFT, unstampable batch/upload and unknown slugs fail-closed', () => {
    for (const [tool, args] of [
      ['GMAIL_SEND_DRAFT', { draft_id: 'd1' }],
      ['OUTLOOK_SEND_DRAFT', { draft_id: 'd2' }],
      ['ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { file: 'bin' }],
      ['GMAIL_UNCLASSIFIED_WRITE', { foo: 'bar' }],
      ['GOOGLECALENDAR_BATCH_EVENTS', { events: [] }],
    ] as const) {
      expect(() => enforceComposioToolProvenance(tool, { ...args }, auto)).toThrow(AppError)
    }
  })
})

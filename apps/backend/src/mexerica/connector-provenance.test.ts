import { describe, expect, test } from 'bun:test'

import {
  appendProvenanceStamp,
  applyProvenanceToExternalPayload,
  escapeProvenanceHtml,
  formatProvenanceStamp,
  isProvenanceStampedComposioTool,
  resolveConnectorProvenance,
  sanitizeProvenanceLabel,
  stampComposioToolArguments,
} from './connector-provenance'

describe('connector provenance resolution (MEP-900)', () => {
  test('direct interactive owner turn produces owner_direct with no stamp', () => {
    const provenance = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      humanTurn: true,
      conversation: {
        sessionId: 'conv-1',
        userId: 'owner-1',
        title: 'Assistente Pessoal',
        metadata: { source: 'app' },
        claudeCodePreviewContext: { activeTurnOrigin: 'user', activeTurnHuman: true },
      },
    })

    expect(provenance).toEqual({ kind: 'owner_direct' })
    expect(formatProvenanceStamp(provenance, 'text')).toBeNull()
    expect(formatProvenanceStamp(provenance, 'html')).toBeNull()
    expect(appendProvenanceStamp('Hello', provenance)).toBe('Hello')
    expect(
      stampComposioToolArguments(
        'GMAIL_SEND_EMAIL',
        { recipient_email: 'a@b.test', subject: 'Hi', body: 'Hello' },
        provenance,
      ),
    ).toEqual({ recipient_email: 'a@b.test', subject: 'Hi', body: 'Hello' })
  })

  test('third-party requester stamps with sanitized displayName and botTitle', () => {
    const provenance = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'guest-2',
      actorDisplayName: 'Mallory <script>alert("xss")</script>\r\nBcc: evil@attacker.test\u2028Hi',
      humanTurn: false,
      botTitle: 'Finance & "Ops"\n\t<Bot>',
    })

    expect(provenance).toEqual({
      kind: 'third_party',
      actorUserId: 'guest-2',
      displayName: 'Mallory <script>alert("xss")</script> Bcc: evil@attacker.test Hi',
      botTitle: "Finance & 'Ops' <Bot>",
    })

    const plain = formatProvenanceStamp(provenance, 'text')
    const html = formatProvenanceStamp(provenance, 'html')

    expect(plain).toBe(
      'Requested by Mallory <script>alert("xss")</script> Bcc: evil@attacker.test Hi via Mexerica bot "Finance & \'Ops\' <Bot>"',
    )
    expect(plain).not.toMatch(/[\r\n\u2028\u2029]/u)
    expect(html).toBe(
      '<p>Requested by Mallory &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; Bcc: evil@attacker.test Hi via Mexerica bot &quot;Finance &amp; &#39;Ops&#39; &lt;Bot&gt;&quot;</p>',
    )
    expect(html).not.toContain('<script>')
  })

  test('sanitizes control characters, truncates overly long labels, and falls back safely', () => {
    expect(sanitizeProvenanceLabel('  \u0000\u001b\r\n\u007f  ', 'fallback')).toBe('fallback')
    expect(sanitizeProvenanceLabel(undefined, 'Mexerica')).toBe('Mexerica')
    expect(sanitizeProvenanceLabel('A'.repeat(120), 'fallback')).toHaveLength(80)
    expect(escapeProvenanceHtml(`& < > " '`)).toBe('&amp; &lt; &gt; &quot; &#39;')
  })

  test('detects automation origins from trusted conversation/claim state', () => {
    const cases = [
      {
        label: 'scheduled trigger metadata',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: false,
          conversation: {
            title: 'Daily Digest',
            metadata: { source: 'agent.trigger', trigger: { id: 'tr-1', kind: 'scheduled' } },
          },
        },
        expectedOrigin: 'trigger',
      },
      {
        label: 'activeTurnOrigin trigger',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: true,
          conversation: {
            title: 'Ops Bot',
            claudeCodePreviewContext: { activeTurnOrigin: 'trigger' as const },
          },
        },
        expectedOrigin: 'trigger',
      },
      {
        label: 'webhook trigger metadata',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: false,
          conversation: {
            title: 'Webhook Bot',
            metadata: { trigger: { id: 'tr-2', kind: 'webhook' } },
          },
        },
        expectedOrigin: 'webhook',
      },
      {
        label: 'conversation webhookId',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: true,
          conversation: { title: 'Hook Bot', webhookId: 'wh-1' },
        },
        expectedOrigin: 'webhook',
      },
      {
        label: 'reminder task',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: false,
          conversation: {
            title: 'Agenda Bot',
            claudeCodePreviewContext: { activeTurnKey: 'reminder-task-66c1' },
          },
        },
        expectedOrigin: 'reminder_task',
      },
      {
        label: 'external channel (Slack)',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: true,
          conversation: { title: 'Support Bot', external: 'slack' as const },
        },
        expectedOrigin: 'external_channel',
      },
      {
        label: 'external channel via metadata.source',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: true,
          conversation: { title: 'WhatsApp Bot', metadata: { source: 'whatsapp.dm' } },
        },
        expectedOrigin: 'external_channel',
      },
      {
        label: 'delegation via conversation.delegation',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: false,
          conversation: {
            title: 'Subtask Bot',
            delegation: { requestId: 'req-1', promptHash: 'hash-1' },
          },
        },
        expectedOrigin: 'delegation',
      },
      {
        label: 'delegation via RFC 8693 actor chain',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: true,
          actorChainSub: 'session:parent-1',
          botTitle: 'Parent Bot',
        },
        expectedOrigin: 'delegation',
      },
      {
        label: 'non-human turn without conversation metadata falls back safely to trigger',
        input: {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          humanTurn: false,
          conversation: null,
        },
        expectedOrigin: 'trigger',
      },
    ] as const

    for (const item of cases) {
      const resolved = resolveConnectorProvenance(item.input)

      expect(resolved.kind).toBe('automation')
      if (resolved.kind === 'automation') {
        expect(resolved.origin).toBe(item.expectedOrigin)
        expect(formatProvenanceStamp(resolved, 'text')).toBe(
          `Triggered automatically via Mexerica bot "${resolved.botTitle}" (${item.expectedOrigin})`,
        )
      }
    }
  })
})

describe('idempotent text & HTML stamping (MEP-900)', () => {
  const thirdParty = resolveConnectorProvenance({
    ownerUserId: 'owner-1',
    actorUserId: 'bob',
    actorDisplayName: 'Bob <Admin>',
    botTitle: 'Sales Bot',
  })

  test('appends once to plain text and stays idempotent on repeat calls', () => {
    const once = appendProvenanceStamp('Please review the quote.', thirdParty, { format: 'text' })
    const twice = appendProvenanceStamp(once, thirdParty, { format: 'text' })
    const withTrailingWhitespace = appendProvenanceStamp(`${once}  \n\n`, thirdParty, {
      format: 'text',
    })

    expect(once).toBe(
      'Please review the quote.\n\nRequested by Bob <Admin> via Mexerica bot "Sales Bot"',
    )
    expect(twice).toBe(once)
    expect(withTrailingWhitespace).toBe(`${once}  \n\n`)
  })

  test('appends escaped HTML paragraph and preserves full HTML document structure idempotently', () => {
    const fragmentOnce = appendProvenanceStamp('<p>Please review.</p>', thirdParty, {
      format: 'html',
    })
    const fragmentTwice = appendProvenanceStamp(fragmentOnce, thirdParty, { format: 'html' })

    expect(fragmentOnce).toBe(
      '<p>Please review.</p>\n<p>Requested by Bob &lt;Admin&gt; via Mexerica bot &quot;Sales Bot&quot;</p>',
    )
    expect(fragmentTwice).toBe(fragmentOnce)

    const docOnce = appendProvenanceStamp('<html><body><p>Hello</p></body></html>', thirdParty, {
      format: 'html',
    })
    const docTwice = appendProvenanceStamp(docOnce, thirdParty, { format: 'html' })

    expect(docOnce).toBe(
      '<html><body><p>Hello</p>\n<p>Requested by Bob &lt;Admin&gt; via Mexerica bot &quot;Sales Bot&quot;</p></body></html>',
    )
    expect(docTwice).toBe(docOnce)
  })

  test('stamps external payload targets (email, calendar_event, teams_message, Linear/GitHub comment)', () => {
    const auto = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      explicitOrigin: 'webhook',
      botTitle: 'Triage',
    })
    const expectedText = 'Triggered automatically via Mexerica bot "Triage" (webhook)'
    const expectedHtml = `<p>${escapeProvenanceHtml(expectedText)}</p>`

    const email = applyProvenanceToExternalPayload(
      { kind: 'email', text: 'Plain body', html: '<p>Rich body</p>' },
      auto,
    )

    expect(email.text).toBe(`Plain body\n\n${expectedText}`)
    expect(email.html).toBe(`<p>Rich body</p>\n${expectedHtml}`)

    const event = applyProvenanceToExternalPayload(
      { kind: 'calendar_event', description: 'Sprint sync' },
      auto,
    )

    expect(event.description).toBe(`Sprint sync\n\n${expectedText}`)

    const teams = applyProvenanceToExternalPayload(
      { kind: 'teams_message', content: '<p>Deploy done</p>', contentType: 'html' },
      auto,
    )

    expect(teams.content).toBe(`<p>Deploy done</p>\n${expectedHtml}`)

    const linearComment = applyProvenanceToExternalPayload(
      { kind: 'comment', provider: 'linear', body: 'Status updated' },
      auto,
    )

    expect(linearComment.body).toBe(`Status updated\n\n${expectedText}`)
    expect(applyProvenanceToExternalPayload(linearComment, auto)).toEqual(linearComment)
  })

  test('stamps Composio write tool arguments across Gmail, Outlook, Calendar and Teams, skipping reads', () => {
    const auto = resolveConnectorProvenance({
      ownerUserId: 'owner-1',
      actorUserId: 'owner-1',
      explicitOrigin: 'trigger',
      botTitle: 'Ops',
    })
    const stamp = 'Triggered automatically via Mexerica bot "Ops" (trigger)'
    const htmlStamp = `<p>${escapeProvenanceHtml(stamp)}</p>`

    expect(isProvenanceStampedComposioTool('GMAIL_FETCH_EMAILS')).toBe(false)
    expect(isProvenanceStampedComposioTool('GOOGLECALENDAR_EVENTS_LIST')).toBe(false)
    expect(isProvenanceStampedComposioTool('GMAIL_SEND_EMAIL')).toBe(true)

    expect(
      stampComposioToolArguments(
        'GMAIL_REPLY_TO_THREAD',
        { thread_id: 't1', message_body: 'On it' },
        auto,
      ),
    ).toEqual({ thread_id: 't1', message_body: `On it\n\n${stamp}` })

    // Empty body is left untouched so executeComposioTool still rejects empty_mail_body.
    expect(
      stampComposioToolArguments(
        'GMAIL_SEND_EMAIL',
        { recipient_email: 'a@b.test', body: '  ' },
        auto,
      ),
    ).toEqual({ recipient_email: 'a@b.test', body: '  ' })

    // Outlook Graph body object preserves contentType and escapes HTML.
    expect(
      stampComposioToolArguments(
        'OUTLOOK_CREATE_DRAFT',
        {
          subject: 'Update',
          body: { contentType: 'HTML', content: '<p>Draft text</p>' },
        },
        auto,
      ),
    ).toEqual({
      subject: 'Update',
      body: { contentType: 'HTML', content: `<p>Draft text</p>\n${htmlStamp}` },
    })

    // Outlook reply comment is stamped.
    expect(
      stampComposioToolArguments(
        'OUTLOOK_REPLY_EMAIL',
        { message_id: 'm1', comment: 'Thanks!' },
        auto,
      ),
    ).toEqual({ message_id: 'm1', comment: `Thanks!\n\n${stamp}` })

    // Google Calendar create adds description even if omitted; patch only stamps when description exists.
    expect(
      stampComposioToolArguments('GOOGLECALENDAR_CREATE_EVENT', { summary: 'Review' }, auto),
    ).toEqual({ summary: 'Review', description: stamp })
    expect(
      stampComposioToolArguments('GOOGLECALENDAR_PATCH_EVENT', { event_id: 'e1' }, auto),
    ).toEqual({ event_id: 'e1' })

    // Microsoft Teams channel post respects HTML content_type.
    expect(
      stampComposioToolArguments(
        'MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE',
        { content: '<p>Alert</p>', content_type: 'html' },
        auto,
      ),
    ).toEqual({ content: `<p>Alert</p>\n${htmlStamp}`, content_type: 'html' })

    // Read-only tool is untouched.
    expect(stampComposioToolArguments('GMAIL_FETCH_EMAILS', { query: 'is:unread' }, auto)).toEqual({
      query: 'is:unread',
    })
  })
})

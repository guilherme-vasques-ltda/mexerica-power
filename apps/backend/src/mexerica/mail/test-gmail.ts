// A small Gmail for the tests: it answers the one request E-mail makes, over fictional messages.
import type { GmailPost } from './gmail-connection'
import type { GmailMessage, GmailPart } from './gmail-message'

type Asked = {
  connected_account_id: string
  user_id: string
  endpoint: string
  method: string
  body?: Record<string, unknown>
  parameters?: { name: string; value: string }[]
}

const base64 = (text: string) => Buffer.from(text).toString('base64url')

/** Two bodies, an image shown inside the message, a small file and one Gmail keeps apart. */
export function gmailMessage(id: string, subject: string, html = '<p>hello</p>'): GmailMessage {
  const part = (
    partId: string,
    mimeType: string,
    body: GmailPart['body'],
    more: Partial<GmailPart> = {},
  ) => ({ partId, mimeType, filename: '', headers: [], body, ...more })
  const inside = (text: string) => ({ size: text.length, data: base64(text) })

  return {
    id,
    threadId: `ff${id}`,
    labelIds: ['INBOX', 'UNREAD'],
    internalDate: String(Date.UTC(2026, 11, 1, 10)),
    payload: part(
      '',
      'multipart/mixed',
      { size: 0 },
      {
        headers: [
          { name: 'From', value: '"Bia, Lead" <bia@example.com>' },
          { name: 'To', value: 'ana@gmail.com, Caio <caio@example.com>' },
          { name: 'Subject', value: subject },
          { name: 'Message-ID', value: `<${id}@example.com>` },
          { name: 'References', value: '<first@example.com>' },
        ],
        parts: [
          part('0', 'text/plain', inside('olá')),
          part('1', 'text/html', inside(html)),
          part('2', 'image/png', inside('image'), {
            filename: 'logo.png',
            headers: [
              { name: 'Content-ID', value: '<logo@x>' },
              { name: 'Content-Disposition', value: 'inline; filename="logo.png"' },
            ],
          }),
          part('3', 'text/csv', inside('a,b'), { filename: 'small.csv' }),
          part(
            '4',
            'application/pdf',
            { size: 10, attachmentId: 'apart-1' },
            { filename: 'plan.pdf' },
          ),
        ],
      },
    ),
  }
}

const withoutContent = (part: GmailPart): GmailPart => ({
  ...part,
  body: { size: part.body?.size, attachmentId: part.body?.attachmentId },
  parts: part.parts?.map(withoutContent),
})

export function createTestGmail(address: string) {
  const state = {
    address,
    messages: [] as GmailMessage[],
    asked: [] as Asked[],
    sent: [] as { raw: string; threadId?: string }[],
    /** Answers instead of Gmail: a status it gives, `refuse` before Gmail, a lost answer or no network. */
    fail: undefined as
      { on: string; status?: number; refuse?: number; lost?: boolean; down?: string } | undefined,
    /** Runs once Gmail has a whole message. */
    taken: async () => {},
  }

  async function answer({ method, endpoint, body, parameters }: Asked) {
    const path = endpoint.replace('https://gmail.googleapis.com/gmail/v1/users/me', '')
    const query = Object.fromEntries((parameters ?? []).map(({ name, value }) => [name, value]))
    const [, , id, , attachment] = path.split('/')

    if (path === '/profile') return { emailAddress: state.address }
    if (path === '/labels')
      return {
        labels: [
          { id: 'INBOX', name: 'INBOX', type: 'system' },
          { id: 'Label_1', name: 'Clients', type: 'user' },
          { id: 'Label_2', name: 'Hidden', type: 'user', labelListVisibility: 'labelHide' },
        ],
      }
    if (path === '/labels/INBOX') return { messagesUnread: 3 }
    if (path === '/messages/send') {
      state.sent.push(body as (typeof state.sent)[number])
      await state.taken()

      return { id: 'aaa', threadId: 'bbb' }
    }
    if (path === '/messages/batchModify') {
      const { ids, addLabelIds = [], removeLabelIds = [] } = body as Record<string, string[]>

      for (const message of state.messages)
        if (ids!.includes(message.id))
          message.labelIds = [
            ...(message.labelIds ?? []).filter((label) => !removeLabelIds.includes(label)),
            ...addLabelIds,
          ]

      return ''
    }
    if (attachment) return attachment === 'apart-1' ? { data: base64('file bytes') } : undefined
    if (id && method === 'GET' && path.startsWith('/threads/')) {
      const messages = state.messages.filter((message) => message.threadId === id)

      return messages.length ? { id, messages } : undefined
    }
    if (id) {
      const found = state.messages.find((message) => message.id === id)

      return found && query.fields
        ? { ...found, payload: found.payload && withoutContent(found.payload) }
        : found
    }
    if (method === 'GET' && path === '/messages') {
      const from = Number(query.pageToken ?? 0)
      const size = Number(query.maxResults)
      const found = state.messages.filter(
        ({ labelIds, payload }) =>
          (!query.labelIds || labelIds?.includes(query.labelIds)) &&
          (!query.q || JSON.stringify(payload?.headers).includes(query.q)),
      )

      return {
        messages: found.slice(from, from + size).map(({ id: each }) => ({ id: each })),
        ...(found.length > from + size ? { nextPageToken: String(from + size) } : {}),
      }
    }

    return undefined
  }

  const post: GmailPost = async (path, body, _timeoutMs, signal) => {
    if (path !== '/tools/execute/proxy') throw new Error(`unexpected ${path}`)
    const asked = JSON.parse(body) as Asked
    const { fail } = state

    signal?.throwIfAborted()
    state.asked.push(asked)
    if (fail && asked.endpoint.endsWith(fail.on)) {
      if (fail.refuse) return { status: fail.refuse, json: { error: { message: 'internal' } } }
      if (fail.down) throw Object.assign(new Error('internal'), { code: fail.down })
      if (fail.lost) {
        await answer(asked)
        throw new Error('socket closed')
      }

      return {
        status: 200,
        json: { status: fail.status, data: { error: { message: 'internal' } } },
      }
    }
    const data = await answer(asked)

    return { status: 200, json: { status: data === undefined ? 404 : 200, data } }
  }

  return { state, post, answer }
}

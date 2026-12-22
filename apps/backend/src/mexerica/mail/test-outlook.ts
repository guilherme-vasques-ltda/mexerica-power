// A small Outlook for the tests: it answers the requests E-mail makes, over fictional messages.
import type { OutlookFile, OutlookMessage } from './outlook-message'
import type { UploadPart } from './outlook-sender'
import type { PluginPost } from './plugin-connection'

type Asked = {
  connected_account_id: string
  user_id: string
  endpoint: string
  method: string
  body?: Record<string, unknown>
  binary_body?: { base64: string; content_type: string }
  parameters?: { name: string; value: string; type: string }[]
}
type Stored = OutlookMessage & { folder: string; files: OutlookFile[] }
type Reply = { status: number; data?: unknown }

const API = 'https://graph.microsoft.com/v1.0'

export const UPLOAD = 'https://outlook.office.com/api/upload/opaque'
const FILE = '#microsoft.graph.fileAttachment'
const SYSTEM = ['inbox', 'sentitems', 'drafts', 'junkemail', 'deleteditems']
const base64 = (text: string) => Buffer.from(text).toString('base64')

export const outlookFile = (
  id: string,
  name: string,
  contentType: string,
  text: string,
  more: Partial<OutlookFile> = {},
): OutlookFile => ({
  '@odata.type': FILE,
  id,
  name,
  contentType,
  size: text.length,
  isInline: false,
  contentBytes: base64(text),
  ...more,
})

export const outlookMessage = (id: string, subject: string, content = '<p>olá</p>'): Stored => ({
  id,
  folder: 'inbox',
  subject,
  from: { emailAddress: { name: 'Bia, Lead', address: 'bia@example.com' } },
  toRecipients: [
    { emailAddress: { name: '', address: 'ana@outlook.com' } },
    { emailAddress: { name: 'Caio', address: 'caio@example.com' } },
  ],
  receivedDateTime: '2026-12-01T10:00:00Z',
  isRead: false,
  flag: { flagStatus: 'notFlagged' },
  hasAttachments: true,
  body: { contentType: 'html', content },
  internetMessageId: `<${id}@example.com>`,
  internetMessageHeaders: [{ name: 'References', value: '<first@example.com>' }],
  files: [
    outlookFile('f0', 'logo.png', 'image/png', 'image', { isInline: true, contentId: 'logo@x' }),
    outlookFile('f1', 'small.csv', 'text/csv', 'a,b'),
    outlookFile('f2', 'plan.pdf', 'application/pdf', 'file bytes', { isInline: true }),
  ],
})

export function createTestOutlook(address: string) {
  const state = {
    address,
    messages: [] as Stored[],
    asked: [] as Asked[],
    /** The messages that went out, as Outlook got them. */
    sent: [] as { mime: string; files: { name: string; bytes: number }[] }[],
    uploads: [] as { url: string; range: string; bytes: number }[],
    uploadUrl: UPLOAD,
    uploadOk: true,
    /** Runs once Outlook has a part of a file. */
    uploaded: async (): Promise<unknown> => undefined,
    fail: undefined as
      { on: string; status?: number; refuse?: number; lost?: boolean; down?: string } | undefined,
    taken: async () => {},
  }
  const drafts = new Map<string, (typeof state.sent)[number]>()

  const list = (path: string, folder: string, query: Record<string, string>): Reply => {
    if (query.$search && (query.$orderby || query.$filter)) return { status: 400 }
    const from = Number(query.$skiptoken ?? 0)
    const size = Number(query.$top)
    const found = state.messages.filter(
      (message) =>
        message.folder === folder &&
        (!query.$search || query.$search.includes(message.subject ?? '')),
    )

    return {
      status: 200,
      data: {
        value: found.slice(from, from + size),
        ...(found.length > from + size
          ? { '@odata.nextLink': `${API}${path}?$top=${size}&$skiptoken=${from + size}` }
          : {}),
      },
    }
  }

  function files(message: Stored, fileId: string | undefined): Reply {
    if (!fileId)
      return {
        status: 200,
        data: {
          value: message.files.map((file) => ({
            ...file,
            contentBytes: undefined,
            contentId: undefined,
          })),
        },
      }
    const data = message.files.find(({ id }) => id === fileId)

    return data ? { status: 200, data } : { status: 404 }
  }

  async function go(mail: (typeof state.sent)[number]): Promise<Reply> {
    state.sent.push(mail)
    await state.taken()

    return { status: 202 }
  }

  function draftStep(id: string, method: string, step: string, body: Asked['body']) {
    const draft = drafts.get(id)!

    if (method === 'DELETE') {
      drafts.delete(id)

      return { status: 204 }
    }
    if (step === 'send') {
      drafts.delete(id)

      return go(draft)
    }
    const item = (step.endsWith('createUploadSession') ? body!.AttachmentItem : body) as {
      name: string
      size?: number
      contentBytes?: string
    }

    draft.files.push({
      name: item.name,
      bytes: item.size ?? Buffer.from(item.contentBytes!, 'base64').length,
    })

    return { status: 201, data: { uploadUrl: state.uploadUrl } }
  }

  async function answer(
    method: string,
    path: string,
    query: Record<string, string>,
    body: Asked['body'],
    mime?: string,
  ): Promise<Reply> {
    const [, , kind, id = '', step, fileId, last] = path.split('/')

    if (path === '/me')
      return { status: 200, data: { mail: null, userPrincipalName: state.address } }
    if (path === '/me/sendMail') return go({ mime: mime!, files: [] })
    if (kind === 'mailFolders' && !id)
      return {
        status: 200,
        data: {
          value: [
            { id: 'id-inbox', displayName: 'Caixa de Entrada' },
            {
              id: 'id-clients',
              displayName: 'Clients',
              unreadItemCount: 2,
              childFolders: [{ id: 'id-north', displayName: 'North' }],
            },
          ],
        },
      }
    if (kind === 'mailFolders' && step === 'messages') return list(path, id, query)
    if (kind === 'mailFolders')
      return SYSTEM.includes(id)
        ? { status: 200, data: { id: `id-${id}`, unreadItemCount: 3 } }
        : { status: 404 }
    if (path === '/me/messages') {
      drafts.set('draft1', { mime: mime!, files: [] })

      return { status: 201, data: { id: 'draft1' } }
    }
    if (drafts.has(id))
      return draftStep(id, method, [step, fileId, last].filter(Boolean).join('/'), body)
    const message = state.messages.find((each) => each.id === id)

    if (!message) return { status: 404 }
    if (step === 'attachments') return files(message, fileId)
    if (step === 'move') message.folder = String(body!.destinationId)
    if (method === 'PATCH') Object.assign(message, body)

    return { status: 200, data: message }
  }

  async function whole({ method, endpoint, body, parameters = [], binary_body }: Asked) {
    const path = endpoint.replace(API, '')
    const query = Object.fromEntries(
      parameters.filter(({ type }) => type === 'query').map(({ name, value }) => [name, value]),
    )

    if (path !== '/$batch')
      return answer(
        method,
        path,
        query,
        body,
        binary_body &&
          Buffer.from(Buffer.from(binary_body.base64, 'base64').toString(), 'base64').toString(),
      )
    const responses = []

    for (const each of body!.requests as {
      id: string
      method: string
      url: string
      body: never
    }[]) {
      const { status, data } = await answer(each.method, each.url.split('?')[0]!, {}, each.body)

      responses.unshift({ id: each.id, status, body: data })
    }

    return { status: 200, data: { responses } }
  }

  const post: PluginPost = async (path, body, _timeoutMs, signal) => {
    if (path !== '/tools/execute/proxy') throw new Error(`unexpected ${path}`)
    const asked = JSON.parse(body) as Asked
    const { fail } = state

    signal?.throwIfAborted()
    state.asked.push(asked)
    if (fail && asked.endpoint.endsWith(fail.on)) {
      if (fail.refuse) return { status: fail.refuse, json: { error: { message: 'internal' } } }
      if (fail.down) throw Object.assign(new Error('internal'), { code: fail.down })
      if (fail.lost) {
        await whole(asked)
        throw new Error('socket closed')
      }

      return { status: 200, json: { status: fail.status, data: { error: { message: 'x' } } } }
    }

    return { status: 200, json: await whole(asked) }
  }

  const upload: UploadPart = async (url, bytes, range) => {
    state.uploads.push({ url, range, bytes: bytes.length })
    await state.uploaded()

    return state.uploadOk
  }

  return { state, drafts, post, upload }
}

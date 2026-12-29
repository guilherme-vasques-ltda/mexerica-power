// Sending through Outlook. A message is handed over once; one with large files is first put together as a draft there.
import { beginUpload, checkUpload, claimUpload, discardDraft } from './outlook-uploads'
import { compose } from './compose'
import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS } from './network'
import { outlookId } from './outlook-message'
import { failedState, sentState } from './outlook-direct'
import { SEND_TIMEOUT_MS } from './smtp'

import type { OutlookRow } from './accounts'
import type { OutlookConnection, OutlookRequest } from './outlook-direct'
import type { Sender } from './smtp'

/** Microsoft takes up to 4 MB in one request, counted as base64. */
const WHOLE_CHARS = 3_900_000
/** A file from this size on goes in parts, each a multiple of 320 KB. */
const PARTS_FROM = 3_000_000
const PART_BYTES = 9 * 320 * 1024
const base64Length = (bytes: Buffer) => 4 * Math.ceil(bytes.length / 3)
const UPLOAD_HOSTS = new Set(['outlook.office.com', 'outlook.office365.com'])

/** One part of a file, straight to the address Microsoft gave for it. True when it was taken. */
export type UploadPart = (
  url: string,
  bytes: Buffer,
  range: string,
  signal: AbortSignal,
) => Promise<boolean>

const uploadPart: UploadPart = async (url, bytes, range, signal) => {
  const { ok, body } = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': range },
    body: new Uint8Array(bytes),
    redirect: 'error',
    signal,
  })

  await body?.cancel()

  return ok
}

export function createOutlookSender(
  { request, verify }: OutlookConnection,
  upload: UploadPart = uploadPart,
): Sender<OutlookRow> {
  /** Nothing has left yet, so whatever fails here is a clear no. */
  async function step(row: OutlookRow, signal: AbortSignal, what: OutlookRequest) {
    const answer = await request(row, { signal }, what)

    if (sentState(answer) !== 'taken') throw new Error('Outlook did not take the draft')

    return (answer.data ?? {}) as Record<string, unknown>
  }

  async function attach(
    row: OutlookRow,
    signal: AbortSignal,
    draft: string,
    { name, type: contentType }: { name: string; type: string },
    bytes: Buffer,
    guard: () => Promise<void>,
  ) {
    const path = `/me/messages/${draft}/attachments`

    if (bytes.length < PARTS_FROM) {
      const body = {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name,
        contentType,
        contentBytes: bytes.toString('base64'),
      }

      await step(row, signal, { method: 'POST', path, body })

      return
    }
    const { uploadUrl } = await step(row, signal, {
      method: 'POST',
      path: `${path}/createUploadSession`,
      body: { AttachmentItem: { attachmentType: 'file', name, contentType, size: bytes.length } },
    })
    const url = typeof uploadUrl === 'string' && URL.canParse(uploadUrl) ? new URL(uploadUrl) : null

    if (url?.protocol !== 'https:' || url.port || !UPLOAD_HOSTS.has(url.hostname))
      throw new Error('Outlook gave no address for the file')
    for (let from = 0; from < bytes.length; from += PART_BYTES) {
      await guard()
      await checkUpload(row, draft)
      const part = bytes.subarray(from, from + PART_BYTES)
      const range = `bytes ${from}-${from + part.length - 1}/${bytes.length}`
      const limit = AbortSignal.any([signal, AbortSignal.timeout(2 * NETWORK_TIMEOUT_MS)])

      if (!(await upload(url.href, part, range, limit)))
        throw new Error('Outlook did not take the file')
    }
  }

  return {
    async ready(row, run, raw) {
      const { access } = row.direct

      if (!access.includes('send')) throw mailErrors.accessNeeded('send')
      // Too large for one request, it is put together as a draft there, which is a change.
      if (base64Length(raw) > WHOLE_CHARS && !access.includes('organize'))
        throw mailErrors.accessNeeded('organize')
      await verify(row, run)
    },

    async send(row, raw, _to, signal, _reply, { content, bytes, guard }) {
      const whole = raw.toString('base64')
      let what: OutlookRequest = { method: 'POST', path: '/me/sendMail', text: whole }
      let draft: string | undefined

      const discard = async () => {
        if (!draft) return
        await discardDraft(request, row, draft, AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      }

      if (whole.length > WHOLE_CHARS) {
        const first = AbortSignal.any([signal, AbortSignal.timeout(SEND_TIMEOUT_MS / 2)])

        try {
          const text = (await compose(row, { ...content, files: [] }, [])).toString('base64')
          const { id } = await step(row, first, { method: 'POST', path: '/me/messages', text })

          draft = outlookId(String(id))
          await beginUpload(row, draft)
          for (const [index, file] of content.files.entries())
            await attach(row, first, draft, file, bytes[index]!, guard)
          // The files took a while; E-mail may have been switched off since.
          await guard()
          if (!(await claimUpload(row, draft))) return { state: 'refused' }
        } catch {
          if (draft && (await claimUpload(row, draft).catch(() => false))) await discard()

          return { state: 'refused' }
        }
        what = { method: 'POST', path: `/me/messages/${draft}/send` }
      }
      const timeout = draft ? SEND_TIMEOUT_MS / 2 - NETWORK_TIMEOUT_MS : SEND_TIMEOUT_MS
      const state = await request(row, { signal }, what, timeout).then(sentState, failedState)

      if (state === 'refused') await discard()

      return state === 'taken' ? { state: 'sent', rejected: [] } : { state }
    },
  }
}

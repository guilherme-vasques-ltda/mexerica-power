import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { providerFor, publicFile, receiveFile } from './files'
import { failed, unavailable } from './http'
import { pageHeaders } from './page-headers'
import { Semaphore } from './semaphore'
import { storageFiles, storageSpaces } from './store'
import { verifyStorageTicket } from './ticket'

import type { BotStorageRouteDeps } from './space-routes'

/** Stored bytes as a download, never opened in the browser unless `headers` say how. */
export const attachment = (
  name: string,
  body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>,
  size: number,
  headers: Record<string, string> = {},
) =>
  new Response(body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name.toWellFormed())}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      ...headers,
    },
  })

let slots: Semaphore | undefined

/** With group and team spaces turned off, a ticket already given for one opens nothing. */
async function sharedOff(fileId: string, shared: boolean | undefined) {
  if (shared) return
  const file = await storageFiles().findOne({ _id: fileId }, { projection: { spaceId: 1 } })
  const space =
    file && (await storageSpaces().findOne({ _id: file.spaceId }, { projection: { kind: 1 } }))

  if (space && space.kind !== 'bot') throw new AppError(404, 'not_found', 'File not found')
}

/**
 * The bytes themselves, for the disk provider only: a short signed ticket stands in for the
 * sign-in, so an app or the runtime can put or get one file without a bearer token. Mounted at
 * the root as /mexerica-storage.
 */
export function createBotStorageObjectRoutes({ settings, context }: BotStorageRouteDeps) {
  const app = new Hono()

  app.put('/objects/:ticket', async (c) => {
    const current = settings()

    if (!current.enabled) unavailable()
    const ticket = verifyStorageTicket(c.req.param('ticket'), 'put')

    if (!ticket) throw new AppError(403, 'storage_ticket_invalid', 'This link has expired')
    await sharedOff(ticket.f, current.shared)
    const body = c.req.raw.body

    if (!body) throw new AppError(400, 'invalid_request', 'Invalid request')
    slots ??= new Semaphore(current.concurrentUploads)
    const release = slots.tryAcquire()

    if (!release) throw new AppError(503, 'storage_busy', 'Too many uploads at once. Try again.')
    try {
      const file = await receiveFile(context(current), ticket.f, body).catch(failed)

      return c.json({ file: publicFile(file) })
    } finally {
      release()
    }
  })

  app.get('/objects/:ticket', async (c) => {
    const current = settings()

    if (!current.enabled) unavailable()
    const view = verifyStorageTicket(c.req.param('ticket'), 'view')
    const ticket = view ?? verifyStorageTicket(c.req.param('ticket'), 'get')

    if (!ticket) throw new AppError(403, 'storage_ticket_invalid', 'This link has expired')
    await sharedOff(ticket.f, current.shared)
    const file = await storageFiles().findOne({
      _id: ticket.f,
      state: 'ready',
      safetyHeld: { $exists: false },
    })
    const stored =
      file &&
      (await (
        await providerFor(context(current), file.location)
      )
        .read(file.objectKey)
        .catch(failed))

    if (!file || !stored) throw new AppError(404, 'not_found', 'File not found')

    return attachment(file.name, stored.body, stored.size, view ? pageHeaders : {})
  })

  return app
}

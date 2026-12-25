// Typed Vault entries (MEP-561), mounted under /mexerica-vault and announced on its
// /capabilities; an old server answers 404 there. Only the person reaches them: a Bot or a task
// never reads, writes or deletes an entry, not even its ciphertext (cli-token-access denies the
// prefix too). An id is a random UUID the client picks, so a new entry needs no round trip.
import { Hono } from 'hono'
import { z } from 'zod'

import { approvalEnabled } from '@/mexerica/vault-approval/approval'
import { refuseRetiredWrites, restartEnabled } from '@/mexerica/vault-restart/generation'
import { vaultPasswordEnabled, vaultPasswordRoutes } from '@/mexerica/vault-password/routes'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { MAX_DEVICES } from '@/lib/vault'
import { requireAuth } from '@/middleware/auth/core'

import { MAX_SEALED_FILE_BYTES, getVaultFile, putVaultFile } from './files'
import { deleteVaultEntry, getVaultEntry, listVaultEntries, putVaultEntry } from './store'

import type { MexericaVaultEntriesSettings } from '@/config/mexerica-vault-entries'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

export type VaultEntryDeps = {
  settings: () => MexericaVaultEntriesSettings
  list: typeof listVaultEntries
  get: typeof getVaultEntry
  put: typeof putVaultEntry
  remove: typeof deleteVaultEntry
  putFile: typeof putVaultFile
  getFile: typeof getVaultFile
  /** Refuses a write from a session tied to a device a restart retired (MEP-539). */
  refuseRetired: MiddlewareHandler<{ Variables: AuthVariables }>
}

const liveDeps: VaultEntryDeps = {
  settings: () => config.mexericaVaultEntries,
  list: listVaultEntries,
  get: getVaultEntry,
  put: putVaultEntry,
  remove: deleteVaultEntry,
  putFile: putVaultFile,
  getFile: getVaultFile,
  refuseRetired: refuseRetiredWrites,
}

/** What this server supports, present only when on: an old app reads none of it. */
export function vaultEntryCapabilities(settings: MexericaVaultEntriesSettings) {
  return settings.enabled
    ? { vaultEntries: { version: 2, documents: Boolean(settings.files) } }
    : {}
}

const base64 = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/)
// Lowercase only: every client seals with the id as the server keeps it (vectors in
// seal-vectors.json), so a UUID in capitals is refused, never folded.
const entryId = z
  .string()
  .uuid()
  .regex(/^[0-9a-f-]+$/)
const writeBody = z
  .object({
    // A summary holds a type and a title of at most 80 code points; the body 64 KiB, as a
    // legacy item, with nonce and tag.
    summary: base64(2048),
    body: base64(90_000),
    keys: z
      .array(z.object({ deviceId: z.string().uuid(), wrapped: base64(256) }).strict())
      .min(1)
      .max(MAX_DEVICES),
    /** The revision the writer read, null for a new entry. */
    revision: z.number().int().min(1).nullable(),
    files: z.array(entryId).max(4).optional(),
  })
  .strict()

function personOnly(c: Context<{ Variables: AuthVariables }>) {
  const cliToken = c.get('cliToken')

  if (c.get('agentRun') || cliToken?.kind === 'agent' || cliToken?.botSessionId)
    throw new AppError(403, 'vault_entry_person_only', 'Only the person can do this')
  if (!c.get('sessionId') && cliToken?.kind !== 'personal')
    throw new AppError(403, 'vault_entry_person_only', 'Only the person can do this')
}

function idParam(c: Context): string {
  const id = c.req.param('id') ?? ''

  if (!entryId.safeParse(id).success) throw new AppError(404, 'not_found', 'Entry not found')

  return id
}

/** The signed-in routes, mounted under /mexerica-vault. */
export function createVaultEntryRoutes(deps: Partial<VaultEntryDeps> = {}) {
  const { settings, list, get, put, remove, putFile, getFile, refuseRetired } = {
    ...liveDeps,
    ...deps,
  }
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', requireAuth)
  app.get('/capabilities', (c) =>
    c.json({
      ...vaultEntryCapabilities(settings()),
      // Mexerica: approving and removing a Vault device take another enrolled device (MEP-539).
      ...(approvalEnabled() ? { vaultApproval: 2 } : {}),
      // Starting the Vault again after losing every device in it (MEP-539).
      ...(restartEnabled() ? { vaultRestart: 1 } : {}),
      // A new device joins with the Vault password, without another device (MEP-1017); a new Vault
      // key takes the old one's wraps with it (`wraps` in PUT /password).
      ...(vaultPasswordEnabled() ? { vaultPassword: 1, vaultPasswordWraps: 1 } : {}),
    }),
  )
  app.route('/password', vaultPasswordRoutes(refuseRetired))
  const ready: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
    if (!settings().enabled)
      throw new AppError(
        404,
        'mexerica_vault_entries_disabled',
        'This server does not support this',
      )
    personOnly(c)
    await refuseRetired(c, next)
  }

  app.use('/entries', ready)
  app.use('/entries/*', ready)
  app.use('/files/*', ready)

  app.get('/entries', async (c) => c.json({ entries: await list(c.get('userId')) }))
  app.get('/entries/:id', async (c) => c.json({ entry: await get(c.get('userId'), idParam(c)) }))
  app.put('/entries/:id', async (c) => {
    const id = idParam(c)
    const body = writeBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')

    return c.json({ entry: await put(c.get('userId'), id, body.data) })
  })
  app.delete('/entries/:id', async (c) => {
    const id = idParam(c)
    const revision = Number(c.req.query('revision'))

    if (!Number.isInteger(revision) || revision < 1)
      throw new AppError(400, 'invalid_request', 'Invalid request')
    await remove(c.get('userId'), id, revision)

    return c.body(null, 204)
  })

  // A sealed file, uploaded before the entry that names it (files.ts).
  app.put('/files/:id', async (c) => {
    const id = idParam(c)
    const bytes = new Uint8Array(await c.req.arrayBuffer())

    if (bytes.byteLength > MAX_SEALED_FILE_BYTES)
      throw new AppError(413, 'vault_file_too_large', 'A Vault file holds at most 10 MiB')

    return c.json({ file: await putFile(c.get('userId'), id, bytes) }, 201)
  })
  app.get('/files/:id', async (c) => {
    const bytes = await getFile(c.get('userId'), idParam(c))

    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/octet-stream',
      'cache-control': 'no-store',
    })
  })

  return app
}

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { chmod, copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { app, net, safeStorage } from 'electron'

import { signedIn, stillCurrent } from '../account-request'
import { broadcast } from '../agent/notify'
import { normalizedApi } from '../auth/accounts'
import { listAccountConfigs } from '../auth/config'
import { authSession } from '../auth-session'
import { collectEntries, deriveArchiveName } from '../fileTransfer/local-entries'
import { sendsAsOneArchive } from '../fileTransfer/upload'
import { zipEntriesToFile } from '../fileTransfer/zip'

import { attachmentScope } from './draft-scope'
import { engineHold } from './engine-hold'
import { onUnsentMessage } from './keep-unsent'
import { keepAnnouncedIn, offlineSendAnnounced } from './offline-announced'
import { alreadyThere, announced, held, post, uploadKept } from './offline-delivery'
import { messageText, offlineOutbox } from './offline-outbox'
import { offlineSender } from './offline-send'
import { unfinishedTransfer } from './resumable'

import type { Sending } from './offline-delivery'
import type { KeptFile, KeptSend, OfflineOutbox, OutboxScope } from './offline-outbox'
import type {
  OutboxCommand,
  OutboxDelivered,
  OutboxItem,
  OutboxLocation,
  OutboxMessage,
  OutboxReply,
  OutboxRequest,
  OutboxSend,
} from '../../shared/mexerica/offline-outbox'

const bounded = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/u.test(value)

const root = () => join(app.getPath('userData'), 'offline-outbox-v1')
const filesOf = (id: string) => join(root(), 'files', id)

keepAnnouncedIn(() => join(root(), 'announced.json'))

let opened: OfflineOutbox | undefined

function store() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Error('Secure local storage is unavailable')

  opened ??= offlineOutbox(root(), {
    seal: (value) => safeStorage.encryptString(value),
    open: (bytes) => safeStorage.decryptString(bytes),
  })

  return opened
}

const dropFiles = (id: string) => rm(filesOf(id), { recursive: true, force: true }).catch(() => {})

const sender = offlineSender<Sending>(store, {
  async account() {
    const account = await signedIn().catch(() => null)

    return account?.userId ? { ...account, hub: account.api, userId: account.userId } : null
  },
  online: () => net.isOnline(),
  held,
  once: announced,
  arrived: alreadyThere,
  upload: (account, scope, send, progress, signal) =>
    uploadKept(
      account,
      scope,
      send,
      () => store().update(scope, send.id, { files: send.files }),
      progress,
      signal,
    ),
  post,
  delivered({ sessionId }, id) {
    void dropFiles(id)
    broadcast('mexerica:outboxDelivered', { sessionId, id } satisfies OutboxDelivered)
  },
})

// A sign-in, the one read from disk at start included, sends what that account left waiting.
authSession.subscribe((next) => {
  if (next.token) sender.kick()
})

engineHold.onUpdated(() => sender.kick())

/** Copies what was picked: the original may be moved, changed or deleted before it goes. */
async function keepFiles(id: string, paths: string[]): Promise<KeptFile[]> {
  if (!paths.length) return []
  const entries = await collectEntries(paths)

  if (!entries.length) throw new Error('No files to upload')
  const kept = filesOf(id)
  const scratch = `${kept}.${randomUUID()}`

  await mkdir(scratch, { recursive: true, mode: 0o700 })
  try {
    const files: KeptFile[] = []

    if (await sendsAsOneArchive(paths, entries)) {
      const folder = paths.length === 1 && (await stat(paths[0]!)).isDirectory()

      await zipEntriesToFile(entries, join(scratch, '0'))
      files.push({
        path: join(kept, '0'),
        name: deriveArchiveName(paths, folder),
        size: (await stat(join(scratch, '0'))).size,
        contentType: 'application/zip',
        archiveEntryCount: entries.length,
      })
    } else
      for (const [index, entry] of entries.entries()) {
        const copy = join(scratch, String(index))

        await copyFile(entry.path, copy, constants.COPYFILE_FICLONE)
        await chmod(copy, 0o600)
        files.push({
          path: join(kept, String(index)),
          name: entry.fileName,
          size: (await stat(copy)).size,
          contentType: entry.contentType,
          transfer: unfinishedTransfer(entry),
        })
      }
    await dropFiles(id)
    await rename(scratch, kept)

    return files
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

const REQUEST_FIELDS = [
  'locale',
  'credentialAccess',
  'permissionMode',
  'agentRuntime',
  'runtimeId',
  'initialSessionConfig',
  'workspace',
  'mexericaProjectId',
  'mexericaProjectGroupId',
] as const satisfies readonly (keyof OutboxRequest)[]

const requestOf = (from: OutboxRequest): OutboxRequest =>
  Object.fromEntries(
    REQUEST_FIELDS.flatMap((field) => (from[field] === undefined ? [] : [[field, from[field]]])),
  )

async function enqueue(scope: OutboxScope, send: OutboxSend, sent: boolean, busy?: number) {
  const { id, role, parts } = send.message

  if (!bounded(id) || role !== 'user' || !Array.isArray(parts) || !Array.isArray(send.filePaths))
    throw new Error('Message cannot be queued')
  if ((await store().list(scope)).some((kept) => kept.id === id)) return
  const files = await keepFiles(id, send.filePaths)

  try {
    await store().enqueue(scope, {
      id,
      state: sent ? 'unconfirmed' : 'offline',
      sent,
      busy,
      createdAt: Date.now(),
      message: send.message,
      request: requestOf(send.request),
      first: send.first,
      files,
    })
  } catch (error) {
    await dropFiles(id)
    throw error
  }
}

onUnsentMessage(async (account, args, teamId, why) => {
  const message = args.messages.at(-1) as OutboxMessage | undefined

  if (!account.userId || !message || !offlineSendAnnounced(account)) return false
  await enqueue(
    { hub: account.api, userId: account.userId, teamId, sessionId: args.sessionId },
    { message, request: args, filePaths: [], first: args.keepUnsent === 'first' },
    why === 'unanswered',
    why === 'busy' ? 1 : undefined,
  )
  sender.kick()

  return true
})

/** After a sign-out: what the accounts no longer here had waiting goes with them. */
export async function forgetSignedOutMessages() {
  try {
    const accounts = await listAccountConfigs()

    await store().eraseExcept(({ hub, userId }) =>
      accounts.some(
        (account) =>
          account.userInfo?.id === userId && normalizedApi(account.api) === normalizedApi(hub),
      ),
    )
    const kept = await store().ids()

    if (!kept) return
    for (const name of await readdir(join(root(), 'files')).catch(() => [] as string[]))
      if (!kept.includes(name)) await dropFiles(name)
  } catch (error) {
    console.warn('[outbox] could not clear the messages of a signed-out account', error)
  }
}

const itemOf = (sessionId: string, { id, state, message, files, busy }: KeptSend): OutboxItem => {
  const progress = sender.progress(id)

  return {
    id,
    sessionId,
    state,
    text: messageText(message),
    files: files.map(({ name }) => name),
    ...(progress === undefined ? {} : { progress }),
    ...(busy ? { busy: true as const } : {}),
  }
}

export const offlineOutboxChannels = {
  'mexerica:offlineOutbox': async (
    _: unknown,
    location: OutboxLocation,
    command: OutboxCommand,
    expectedScope: string,
  ): Promise<OutboxReply> => {
    const account = await signedIn()

    if (
      !account.userId ||
      account.userId !== location.userId ||
      attachmentScope(account) !== expectedScope ||
      !bounded(location.teamId) ||
      !(location.sessionId === null || bounded(location.sessionId))
    )
      throw new Error('Offline draft scope is unavailable')
    const queue = store()
    const { teamId, sessionId } = location
    const owner = { hub: account.api, userId: account.userId }
    const scopeOf = (id: string): OutboxScope => ({ ...owner, teamId, sessionId: id })
    const queues = async () =>
      sessionId === null
        ? (await queue.all(owner))
            .filter(({ scope }) => scope.teamId === teamId)
            .map(({ scope, items }) => ({ scope, items: items.filter(({ first }) => first) }))
        : [{ scope: scopeOf(sessionId), items: await queue.list(scopeOf(sessionId)) }]

    if (command.type === 'enqueue') {
      if (sessionId === null) throw new Error('Message cannot be queued')
      await enqueue(scopeOf(sessionId), command.send, false)
      sender.kick()
    } else if (command.type !== 'list' && bounded(command.id)) {
      const { id } = command
      const kept = (await queues()).find(({ items }) => items.some((item) => item.id === id))
      const item = kept?.items.find((candidate) => candidate.id === id)

      if (kept && command.type === 'discard') {
        await queue.remove(kept.scope, id)
        sender.cancel(id)
        await dropFiles(id)
      } else if (kept && item) {
        if (item.state === 'failed')
          await queue.update(kept.scope, id, {
            state: item.sent ? 'unconfirmed' : 'offline',
            createdAt: Date.now(),
            busy: undefined,
          })
        sender.kick()
      }
    }
    const items = (await queues()).flatMap(({ scope, items: kept }) =>
      kept.map((item) => itemOf(scope.sessionId, item)),
    )

    stillCurrent(account)
    if (items.length) sender.start()

    return { items }
  },
}

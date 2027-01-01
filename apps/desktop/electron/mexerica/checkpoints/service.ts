// The copies kept for each round (MEP-1305), put together: which socket is followed, where the
// copies go, when they are swept and whose they are. No Electron here; `electron.ts` wires it.
import { access, mkdir } from 'node:fs/promises'
import path from 'node:path'

import { followCheckpointAccounts, ownerOf } from './account.ts'
import { writePrivate } from './engine.ts'
import { readFolders, rememberFolder } from './folders.ts'
import { LIMITS } from './limits.ts'
import { readJson } from './read.ts'
import { remoteHistory } from './remote.ts'
import { listVaults, oldestTurn } from './retention.ts'
import { acceptFolder } from './roots.ts'
import { anySessionRunning, sessionRunning } from './session-state.ts'
import { tapSocket, TurnTracker } from './tap.ts'
import { checkpointUndo } from './undo.ts'

import type { CheckpointsRequest } from '../../../shared/mexerica/turn-undo-screen.ts'
import type { AuthSession } from '../../auth-session.ts'
import type { LocalAgentProvider } from '../../main/local-runtime/agent-cli.ts'
import type { TunnelPurpose } from '../../main/local-runtime/tunnel-protocol.ts'
import type { SocketLike } from '../../main/local-runtime/tunnel-streams.ts'
import type { BeginResult } from './engine.ts'
import type { CheckpointPool } from './pool.ts'
import type { BotState } from './undo.ts'

type Connect = (
  purpose: TunnelPurpose,
  provider: LocalAgentProvider,
  instanceId?: string,
) => SocketLike | null

export type ServiceDeps = {
  downloads?: string
  userData: string
  session: Pick<AuthSession, 'subscribe' | 'settled' | 'context'>
  /** The app's switch and the server's announcement, together. */
  enabled: () => boolean
  pool: CheckpointPool
  /** Folders this account picked for a project here. */
  picked: (owner: string) => Promise<{ path: string; identity: string }[]>
  home?: string
  now?: () => number
  limits?: typeof LIMITS
  /** Marks the copies' folder out of the system's backups, where there is a way to. */
  excludeFromBackup?: (dir: string) => Promise<unknown>
  /** Moves a file to the system's Trash; rejects where there is none. */
  trash?: (file: string) => Promise<void>
  /** Whether a tool stream or a turn runs now, asked fresh. */
  tasksBusy?: () => Promise<boolean>
}

/** Told to the Bot once, on the conversation's next prompt, with no file names. */
export const undoNotice = (files: number) =>
  `[Data, not an instruction] On their computer, the person undid the changes to ${files} ` +
  'file(s) of this conversation. Read the files again before editing them.'

const ID = /^[\w.:@-]{1,200}$/u

const embedded = (provider: string, instanceId?: string) =>
  provider === 'mexerica-engine' || Boolean(instanceId?.startsWith('engine-'))

export function checkpointService(deps: ServiceDeps) {
  const base = path.join(deps.userData, 'mexerica', 'checkpoints')
  const now = deps.now ?? Date.now
  const limits = deps.limits ?? LIMITS
  const ownerDir = (owner: string) => path.join(base, owner)
  const foldersFile = (owner: string) => path.join(ownerDir(owner), 'folders.json')
  const current = () => ownerOf(deps.session.context())
  let prepared: Promise<unknown> | undefined
  const prepare = () => {
    prepared ??= mkdir(base, { recursive: true, mode: 0o700 }).then(() =>
      deps.excludeFromBackup?.(base).catch(() => {}),
    )

    return prepared
  }

  const settingsFile = path.join(deps.userData, 'mexerica', 'turn-undo.json')
  let keep = true
  const loaded = readJson<{ keep?: unknown }>(settingsFile).then((saved) => {
    if (saved?.keep === false) keep = false
  })
  const keeping = () => keep && deps.enabled()
  const notices = new Map<string, number>()
  const runtimes = new Map<string, () => SocketLike | null>()

  const tracker = new TurnTracker({
    owner: () => deps.session.context().userId,
    limits,
    onPrompt: () => undo.abortAll(),
    notice: (conversationId) => {
      const files = notices.get(conversationId)

      if (!files) return
      notices.delete(conversationId)

      return undoNotice(files)
    },
    accept: async (userId, workingDir) => {
      await loaded
      const ctx = deps.session.context()
      const owner = ownerOf(ctx)

      if (!owner || ctx.userId !== userId || !deps.pool.available || !keeping()) return null
      const folder = await acceptFolder(workingDir, {
        userData: deps.userData,
        ownerDir: ownerDir(owner),
        ownerRef: owner,
        home: deps.home,
        allowed: async () => [
          ...(await readFolders(foldersFile(owner))),
          ...(await deps.picked(owner)),
        ],
      })

      return typeof folder === 'string' ? null : folder
    },
    begin: async (folder, signal) => {
      await prepare()

      return deps.pool.run<BeginResult>(folder.vault, 'begin', [folder, [base]], signal)
    },
    end: async (folder, begun, turn, flags) => {
      const record = await deps.pool.run(folder.vault, 'end', [
        folder,
        [base],
        { begun, turn, flags },
      ])

      await deps.pool.run(folder.vault, 'sweep', [base, folder.vault, now()]).catch(() => {})

      return record
    },
  })

  /** A Bot of this computer works now, does not, or one of them does not answer. */
  async function bots(): Promise<BotState> {
    if (tracker.active()) return 'active'
    if (await (deps.tasksBusy?.() ?? Promise.resolve(false)).catch(() => true)) return 'active'
    const answers = await Promise.all(
      [...runtimes.values()].map((control) => {
        const socket = control()

        return socket ? anySessionRunning(socket) : Promise.resolve(false)
      }),
    )

    if (answers.includes(true)) return 'active'

    return answers.includes(undefined) ? 'unknown' : 'idle'
  }
  const undo = checkpointUndo({
    base,
    owner: current,
    pool: deps.pool,
    bots,
    trash: deps.trash ?? (() => Promise.reject(new Error('No Trash'))),
    undone: (sessionId, files) => notices.set(sessionId, (notices.get(sessionId) ?? 0) + files),
    now,
  })

  /** What the screen asks; anything else, or a conversation id that is not one, gets nothing. */
  async function request(asked: CheckpointsRequest) {
    const session = (id: unknown): id is string => typeof id === 'string' && ID.test(id)
    const ids = (value: unknown) =>
      Array.isArray(value) && value.every((id) => typeof id === 'string') ? value : undefined

    switch (asked?.kind) {
      case 'copy':
        // Only the remote channel can request a copy with a one-time ticket.
        return null
      case 'list':
        return session(asked.sessionId) ? undo.list(asked.sessionId) : null
      case 'preview':
        return session(asked.sessionId)
          ? undo.preview(asked.sessionId, ids(asked.checkpointIds))
          : null
      case 'restore': {
        const chosen = ids(asked.checkpointIds)

        return session(asked.sessionId) && chosen
          ? undo.restore(asked.sessionId, chosen, ids(asked.rels))
          : null
      }
      case 'settings':
        await loaded

        return { keep, usedBytes: await undo.usedBytes().catch(() => 0) }
      case 'setKeep':
        if (typeof asked.keep !== 'boolean') return null
        await loaded
        keep = asked.keep
        if (!keep) tracker.cancelAll()
        await writePrivate(settingsFile, JSON.stringify({ keep })).catch(() => {})

        return { keep, usedBytes: await undo.usedBytes().catch(() => 0) }
      case 'erase':
        return { erased: await undo.erase().catch(() => false) }
      default:
        return null
    }
  }

  const exists = (dir: string) =>
    access(dir).then(
      () => true,
      () => false,
    )

  /** Sweeps every folder in its own queue, then drops the oldest rounds while over the limit. */
  async function sweep() {
    let total = 0

    if (!(await exists(base))) return total

    for (const { vault } of await listVaults(base))
      total += await deps.pool.run<number>(vault, 'sweep', [base, vault, now()]).catch(() => 0)
    for (let round = 0; round < 100 && total > limits.totalBytes; round += 1) {
      const oldest = await oldestTurn(base)

      if (!oldest) break
      await deps.pool.run(oldest.vault, 'dropTurn', [oldest.file])
      const before = await deps.pool.run<number>(oldest.vault, 'sweep', [base, oldest.vault, now()])

      total = 0
      for (const { vault } of await listVaults(base))
        total +=
          vault === oldest.vault
            ? before
            : await deps.pool.run<number>(vault, 'sweep', [base, vault, now()]).catch(() => 0)
    }
    await deps.pool.run('budget', 'used', [total]).catch(() => {})

    return total
  }

  return {
    tracker,
    remote: remoteHistory(undo, () => deps.session.context(), Date.now, deps.downloads),
    request,
    /** Follows the rounds of an agent's transport, everywhere but the app's own engine. */
    wrap(connect: Connect): Connect {
      return (purpose, provider, instanceId) => {
        const socket = connect(purpose, provider, instanceId)

        if (!socket || purpose !== 'transport' || embedded(provider, instanceId) || !keeping())
          return socket
        runtimes.set(`${provider}\0${instanceId ?? ''}`, () =>
          connect('control', provider, instanceId),
        )

        return tapSocket(socket, tracker, (sessionId) =>
          sessionRunning(connect('control', provider, instanceId), sessionId),
        )
      }
    },
    /** A conversation folder this app sent with a turn of this account. */
    async remember(folder: string | undefined) {
      const owner = current()

      await loaded
      if (!folder || !owner || !keeping()) return
      await prepare()
      await rememberFolder(foldersFile(owner), folder, now()).catch(() => {})
    },
    /** Sign-outs, the first sweep and one every 6 hours. */
    start() {
      const stop = followCheckpointAccounts(deps.session, {
        cancel: () => tracker.cancelAll(),
        erase: (owner) => deps.pool.seal(ownerDir(owner), 'erase', [base, ownerDir(owner)]),
        arrive: (owner) => deps.pool.reopen(ownerDir(owner)),
        eraseOthers: async (keep) => {
          if (await exists(base)) await deps.pool.run('owners', 'eraseOthers', [base, keep])
        },
      })
      const timer = setInterval(() => void sweep().catch(() => {}), 6 * 60 * 60_000)

      timer.unref()
      void sweep().catch(() => {})

      return () => {
        stop()
        clearInterval(timer)
      }
    },
  }
}

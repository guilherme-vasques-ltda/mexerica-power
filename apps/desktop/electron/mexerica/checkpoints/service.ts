// The copies kept for each round (MEP-1305), put together: which socket is followed, where the
// copies go, when they are swept and whose they are. No Electron here; `electron.ts` wires it.
import { access, mkdir } from 'node:fs/promises'
import path from 'node:path'

import { followCheckpointAccounts, ownerOf } from './account.ts'
import { readFolders, rememberFolder } from './folders.ts'
import { LIMITS } from './limits.ts'
import { listVaults, oldestTurn } from './retention.ts'
import { acceptFolder } from './roots.ts'
import { sessionRunning } from './session-state.ts'
import { tapSocket, TurnTracker } from './tap.ts'

import type { AuthSession } from '../../auth-session.ts'
import type { LocalAgentProvider } from '../../main/local-runtime/agent-cli.ts'
import type { TunnelPurpose } from '../../main/local-runtime/tunnel-protocol.ts'
import type { SocketLike } from '../../main/local-runtime/tunnel-streams.ts'
import type { BeginResult } from './engine.ts'
import type { CheckpointPool } from './pool.ts'

type Connect = (
  purpose: TunnelPurpose,
  provider: LocalAgentProvider,
  instanceId?: string,
) => SocketLike | null

export type ServiceDeps = {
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
}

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

  const tracker = new TurnTracker({
    owner: () => deps.session.context().userId,
    limits,
    accept: async (userId, workingDir) => {
      const ctx = deps.session.context()
      const owner = ownerOf(ctx)

      if (!owner || ctx.userId !== userId || !deps.pool.available) return null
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
    base,
    sweep,
    /** Follows the rounds of an agent's transport, everywhere but the app's own engine. */
    wrap(connect: Connect): Connect {
      return (purpose, provider, instanceId) => {
        const socket = connect(purpose, provider, instanceId)

        if (!socket || purpose !== 'transport' || embedded(provider, instanceId) || !deps.enabled())
          return socket

        return tapSocket(socket, tracker, (sessionId) =>
          sessionRunning(connect('control', provider, instanceId), sessionId),
        )
      }
    },
    /** A conversation folder this app sent with a turn of this account. */
    async remember(folder: string | undefined) {
      const owner = current()

      if (!folder || !owner || !deps.enabled()) return
      await prepare()
      await rememberFolder(foldersFile(owner), folder, now()).catch(() => {})
    },
    /** Sign-outs, the first sweep and one every 6 hours. */
    start() {
      const stop = followCheckpointAccounts(deps.session, {
        cancel: () => tracker.cancelAll(),
        erase: async (owner) => {
          await Promise.allSettled(tracker.settling)
          if (await exists(ownerDir(owner)))
            await deps.pool.run(owner, 'erase', [base, ownerDir(owner)])
        },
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

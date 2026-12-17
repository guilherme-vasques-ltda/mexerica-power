import { createHash } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { systemApproval } from './mac-system-approval.ts'
import { macGitArgs, runMacWorkspaceCommand } from './workspace-command-mac.ts'
import { planWorkspaceCommand } from './workspace-command-plan.ts'
import { evaluateWorkspaceCommand } from './workspace-command-policy.ts'
import { runWorkspaceCommand } from './workspace-command-run.ts'
import { scopeParts } from './workspace-read-scope.ts'
import { nativePins } from './workspace-test-build.ts'
import { workspaceUndoStore } from './workspace-undo.ts'

import type { WorkspaceCommandInput } from './workspace-command-policy.ts'
import type { CommandCall } from './workspace-tools.ts'

type Authority = { scope: Omit<WorkspaceCommandInput['scope'], 'requestId'>; readExternal: boolean }
export type CommandCard = {
  scriptHash?: string
  hash: string
  owner: string
  device: string
  root: string
  command: string
  timeoutMs: number
  git: boolean
}
export type CommandReport = CommandCard &
  (
    | { state: 'running'; cancel: () => void }
    | { state: 'completed'; exitCode: number }
    | { state: 'stopped' }
  )
export type CommandHost = {
  directory: string
  root: string
  appRoot: string
  authority: () => Authority | null
  recheck: (signal: AbortSignal) => Promise<void>
  approve: (
    card: CommandCard,
    signal: AbortSignal,
  ) => Promise<{ hash: string; owner: string } | null>
  markExternal: () => void
  report: (event: CommandReport) => void | Promise<void>
  safeOutput: (text: string) => string | null
  driverActive?: () => boolean
}

const pending = new Set<string>()
const refuse = (): never => {
  throw new Error('Workspace command unavailable.')
}

function binding(root: string) {
  const stat = lstatSync(root, { bigint: true })

  if (!stat.isDirectory() || realpathSync(root) !== root) return refuse()

  return [root, String(stat.dev), String(stat.ino)]
}

export function workspaceCommands(host: CommandHost) {
  const { directory, root, appRoot } = host

  if (
    !(
      (process.platform === 'linux' && process.arch === 'x64') ||
      (process.platform === 'darwin' && nativePins)
    ) ||
    !path.isAbsolute(directory) ||
    realpathSync(appRoot) !== appRoot ||
    root === appRoot ||
    root.startsWith(appRoot + path.sep) ||
    appRoot.startsWith(root + path.sep)
  )
    return refuse()
  scopeParts(root, true)
  const folder = binding(root)

  async function run(
    command: string,
    timeoutMs: number,
    signal: AbortSignal,
    script?: CommandCall['script'],
  ) {
    signal.throwIfAborted()
    const initial = structuredClone(host.authority())

    if (!initial || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000)
      return refuse()
    const { owner, device, team, chat, turn, offerHash } = initial.scope
    const requestId = createHash('sha256')
      .update(
        JSON.stringify([
          owner,
          device,
          team,
          chat,
          turn,
          offerHash,
          folder,
          'bash',
          command,
          timeoutMs,
          ...(script ? [script.hash] : []),
        ]),
      )
      .digest('hex')
    const request = {
      command,
      timeoutMs,
      shell: 'bash',
      scope: { ...initial.scope, requestId },
      readExternal: initial.readExternal,
    } as const
    const decision = evaluateWorkspaceCommand(request)

    if (decision.decision === 'refuse' || pending.has(requestId)) return refuse()
    if (process.platform === 'darwin') macGitArgs(command)
    const card = {
      hash: decision.hash,
      owner,
      device,
      root,
      command,
      timeoutMs,
      git: decision.git,
      ...(script && { scriptHash: script.hash }),
    }
    const journal = workspaceUndoStore(appRoot, owner, team, chat)
    const key = `command-v1-${requestId}`
    const check = async (stop: AbortSignal) => {
      stop.throwIfAborted()
      await host.recheck(stop)
      stop.throwIfAborted()
      if (
        !isDeepStrictEqual(initial, host.authority()) ||
        !isDeepStrictEqual(binding(root), folder)
      )
        refuse()
    }

    pending.add(requestId)
    try {
      if ((await journal.get(key)) !== null) return refuse()

      return await planWorkspaceCommand(directory, { ...request, script }, signal, async (stop) => {
        await check(stop)
        if (decision.decision === 'ask') {
          const timeout = AbortSignal.any([stop, AbortSignal.timeout(45000)])
          const answer = await host.approve({ ...card }, timeout)

          if (timeout.aborted || answer?.owner !== owner || answer.hash !== card.hash)
            return refuse()
        }
        await check(stop)
        const verify = await systemApproval(
          directory,
          {
            kind: 'command',
            ownerTurn: initial.scope.turnOrigin === 'owner' && initial.scope.actor === owner,
            ownDevice: initial.scope.deviceOwner === owner,
            externalNetwork: false,
          },
          { owner, hash: card.hash, root, action: command },
          stop,
          host.driverActive?.() ?? true,
        )

        await journal.set(key, card.hash)
        if ((await journal.get(key)) !== card.hash) return refuse()
        await check(stop)
        const cancel = new AbortController()
        const live = AbortSignal.any([cancel.signal, stop])
        let checking = false
        const timer = setInterval(() => {
          if (checking) return
          checking = true
          void check(live)
            .catch(() => cancel.abort())
            .finally(() => {
              checking = false
            })
        }, 1000)

        try {
          await host.report({ ...card, state: 'running', cancel: () => cancel.abort() })
          await check(live)
          const args = {
            root,
            command,
            timeoutMs,
            signal: live,
            expected: folder,
          }

          verify?.()
          const result =
            process.platform === 'darwin' && nativePins
              ? await runMacWorkspaceCommand(args, {
                  file: path.join(directory, 'mac-command'),
                  sha256: nativePins['mac-command'],
                })
              : await runWorkspaceCommand(args)

          await check(live)
          host.markExternal()
          const output = host.safeOutput(result.stdout + result.stderr)

          if (output === null) return refuse()
          await host.report({ ...card, state: 'completed', exitCode: result.exitCode })

          return { output, exitCode: result.exitCode, truncated: false }
        } catch {
          await host.report({ ...card, state: 'stopped' })

          return refuse()
        } finally {
          clearInterval(timer)
          cancel.abort()
        }
      })
    } finally {
      pending.delete(requestId)
    }
  }

  return { run }
}

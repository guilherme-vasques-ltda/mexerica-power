import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { terminalPackage } from './terminal-inventory.ts'

import type { WorkspaceCommandInput } from './workspace-command-policy.ts'
import type { CommandCall } from './workspace-tools.ts'

type Result = { output: string; exitCode: number; truncated: boolean }
const refused = () => new Error('Command planner unavailable.')

async function verifiedPlanner(directory: string) {
  const file = await open(
    path.join(directory, terminalPackage.file),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )

  try {
    const stat = await file.stat()

    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 262144) throw refused()
    const bytes = await file.readFile()

    if (createHash('sha256').update(bytes).digest('hex') !== terminalPackage.sha256) throw refused()

    return bytes
  } finally {
    await file.close()
  }
}

export async function planWorkspaceCommand(
  directory: string,
  request: WorkspaceCommandInput & Pick<CommandCall, 'script'>,
  signal: AbortSignal,
  execute: (stop: AbortSignal) => Promise<Result>,
) {
  const program = await verifiedPlanner(directory)
  const stop = new AbortController()
  const deadline = AbortSignal.any([
    stop.signal,
    signal,
    AbortSignal.timeout(request.timeoutMs + 55000),
  ])
  const plan = {
    shell: request.shell,
    command: request.command,
    timeout: request.timeoutMs / 1000,
    ...(request.script && { scriptHash: request.script.hash }),
  }

  deadline.throwIfAborted()
  const child = spawn(process.execPath, ['--permission', '--input-type=module', '-'], {
    cwd: path.parse(process.execPath).root,
    env: { PI_OFFLINE: '1', ...(process.versions.electron && { ELECTRON_RUN_AS_NODE: '1' }) },
    stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
    signal: deadline,
    killSignal: 'SIGKILL',
  })

  try {
    return await new Promise<Result>((resolve, reject) => {
      let started = false
      let replied: Result | undefined
      const fail = () => {
        stop.abort()
        reject(refused())
      }
      const send = (message: object) =>
        child.send(message, (error) => {
          if (error) fail()
        })

      child.once('error', fail)
      child.once('exit', fail)
      child.once('disconnect', fail)
      if (!child.stdin) return fail()
      child.stdin.once('error', fail)
      child.on('message', (message: Record<string, unknown>) => {
        if (deadline.aborted || !message) return fail()
        if (!started) {
          if (!isDeepStrictEqual(message, { type: 'authorize-and-execute', ...plan })) return fail()
          started = true
          void execute(deadline)
            .then((result) => {
              if (deadline.aborted || Buffer.byteLength(result.output) > 128 * 1024) return fail()
              replied = result
              send({ type: 'executed', ...result })
            })
            .catch(fail)

          return
        }
        if (
          !replied ||
          message.type !== 'result' ||
          typeof message.text !== 'string' ||
          message.exitCode !== replied.exitCode ||
          typeof message.truncated !== 'boolean'
        )
          return fail()
        resolve({ output: message.text, exitCode: replied.exitCode, truncated: message.truncated })
      })
      child.stdin.end(program)
      send({ type: 'plan', ...plan, ...(request.script && { source: request.script.source }) })
    })
  } finally {
    stop.abort()
    child.kill('SIGKILL')
  }
}

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'

import { scopeParts } from './workspace-read-scope.ts'

import type { FileVersion } from './workspace-edits.ts'

export const macMutationWorker = {
  file: 'mac-mutate-worker.mjs',
  sha256: '082ce2fc4c876a4c01d551541d4d501fca4f92a0c63d88e1d527624af90e2b5c',
}
const unavailable = () => new Error('Workspace mutation unavailable.')
const unknown = () => new Error('WORKSPACE_MUTATION_OUTCOME_UNKNOWN')

export async function macMutation(
  directory: string,
  hash: string,
  request: {
    root: string
    relative: string
    change?: { before: FileVersion | null; after: FileVersion | null }
  },
  signal: AbortSignal,
) {
  if (process.platform !== 'darwin' || !/^[a-f0-9]{64}$/u.test(hash)) throw unavailable()
  scopeParts(request.root, true)
  if (!scopeParts(request.relative, false).length) throw unavailable()
  const worker = path.join(directory, macMutationWorker.file)
  const addon = path.join(directory, 'mac-mutate.node')
  const stat = await lstat(worker)

  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 8192) throw unavailable()
  const bytes = await readFile(worker)

  if (createHash('sha256').update(bytes).digest('hex') !== macMutationWorker.sha256)
    throw unavailable()
  signal.throwIfAborted()
  const child = spawn(
    process.execPath,
    [
      '--jitless',
      '--permission',
      '--allow-addons',
      `--allow-fs-read=${addon}`,
      '--input-type=module',
      '-',
      addon,
      hash,
    ],
    {
      cwd: '/',
      env: { ELECTRON_RUN_AS_NODE: '1', PI_OFFLINE: '1', LANG: 'C', PATH: '', HOME: '/' },
      stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
      signal: AbortSignal.timeout(15000),
      killSignal: 'SIGKILL',
    },
  )

  try {
    return await new Promise<FileVersion | null>((resolve, reject) => {
      let dispatched = false
      const fail = () => reject(dispatched && request.change ? unknown() : unavailable())

      child.once('error', fail)
      child.once('exit', fail)
      child.once('disconnect', fail)
      if (!child.stdin) return fail()
      child.stdin.once('error', fail)
      child.on('message', (input: unknown) => {
        if (!input || typeof input !== 'object') return fail()
        const message = input as {
          ready?: boolean
          ok?: boolean
          code?: string
          value?: FileVersion | null
        }

        if (!dispatched && message.ready === true) {
          if (signal.aborted) return fail()
          dispatched = true
          try {
            child.send(request, (error) => {
              if (error) fail()
            })
          } catch {
            fail()
          }

          return
        }
        if (dispatched && message.ok === false && message.code === 'WORKSPACE_MUTATION_REFUSED')
          return reject(unavailable())
        if (!dispatched || message.ok !== true || message.value === undefined) return fail()
        if (request.change ? message.value !== null : signal.aborted) return fail()
        resolve(message.value)
      })
      child.stdin.end(bytes)
    })
  } finally {
    child.kill('SIGKILL')
  }
}

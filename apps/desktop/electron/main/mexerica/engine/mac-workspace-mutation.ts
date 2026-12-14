import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'

import { scopeParts } from './workspace-read-scope.ts'

import type { FileVersion } from './workspace-edits.ts'

export const macMutationWorker = {
  file: 'mac-mutate-worker.mjs',
  sha256: '9584e5f3de2d937a5c1d34587fd2ad53e96d0ac204dbf198127151798f912ee5',
}
const unavailable = () => new Error('Workspace mutation unavailable.')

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
      let started = false
      const fail = () => reject(unavailable())

      child.once('error', fail)
      child.once('exit', fail)
      if (!child.stdin) return fail()
      child.stdin.once('error', fail)
      child.on(
        'message',
        (message: { ready?: boolean; ok?: boolean; value?: FileVersion | null }) => {
          if (!started && message.ready === true && !signal.aborted) {
            started = true
            child.send(request, (error) => {
              if (error) fail()
            })

            return
          }
          if (!started || message.ok !== true || message.value === undefined) return fail()
          if (!request.change && signal.aborted) return fail()
          resolve(message.value)
        },
      )
      child.stdin.end(bytes)
    })
  } finally {
    child.kill('SIGKILL')
  }
}

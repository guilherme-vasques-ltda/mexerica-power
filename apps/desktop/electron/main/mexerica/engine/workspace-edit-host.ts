import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { editPackage } from './edit-inventory.ts'
import { workspaceEdits } from './workspace-edits.ts'
import { compareAndSwapWorkspace, workspaceMutation } from './workspace-mutation.ts'
import { workspaceUndoStore } from './workspace-undo.ts'

import type { WorkspaceEditInput } from './workspace-edit-policy.ts'
import type { EditHost } from './workspace-edits.ts'
import type { EditCall } from './workspace-tools.ts'

type Authority = Omit<WorkspaceEditInput['scope'], 'requestId'>
type Settings = Pick<EditHost, 'approve' | 'classify'> & {
  appRoot: string
  directory: string
  root: string
  authority: () => Authority | null
  summarize: (summary: Awaited<ReturnType<ReturnType<typeof workspaceEdits>['perform']>>) => void
}
const refused = () => new Error('The requested change is unavailable.')

async function planEdit(directory: string, request: object, signal: AbortSignal) {
  const file = path.join(directory, editPackage.file)
  const entry = await lstat(file)

  if (!entry.isFile() || entry.nlink !== 1 || entry.size > 512 * 1024) throw refused()
  const bytes = await readFile(file)

  if (createHash('sha256').update(bytes).digest('hex') !== editPackage.sha256) throw refused()
  signal.throwIfAborted()
  const child = spawn(process.execPath, ['--permission', '--input-type=module', '-'], {
    cwd: '/',
    env: {
      HOME: '/',
      PATH: '',
      LANG: 'C',
      TERM: 'dumb',
      PI_OFFLINE: '1',
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    killSignal: 'SIGKILL',
  })

  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(refused())

      child.once('error', fail)
      child.once('exit', fail)
      if (!child.stdin) return fail()
      child.stdin.once('error', fail)
      child.once('message', (response: { text?: unknown }) => {
        if (signal.aborted || typeof response?.text !== 'string') return fail()
        resolve(response.text)
      })
      child.stdin.end(bytes)
      child.send(request, (error) => {
        if (error) fail()
      })
    })
  } finally {
    child.kill('SIGKILL')
  }
}

function requestOf({ operation, args }: EditCall) {
  const { path, oldText, newText, content } = args

  if (typeof path !== 'string') throw refused()
  if (operation === 'write' && typeof content === 'string')
    return { operation, path, input: { content } } as const
  if (operation === 'edit' && typeof oldText === 'string' && typeof newText === 'string')
    return { operation, path, input: { oldText, newText } } as const
  throw refused()
}

export function desktopEditor(settings: Settings) {
  const { directory, root, appRoot } = settings

  if (
    process.platform !== 'linux' ||
    !path.isAbsolute(directory) ||
    realpathSync(root) !== root ||
    realpathSync(appRoot) !== appRoot ||
    root === appRoot ||
    root.startsWith(appRoot + path.sep) ||
    appRoot.startsWith(root + path.sep)
  )
    throw refused()
  const host = (requestId: string, signal: AbortSignal, call?: EditCall) => {
    const initial = structuredClone(settings.authority())

    if (!initial) throw refused()
    const backup = workspaceUndoStore(appRoot, initial.owner, initial.team, initial.chat)
    const current = () => {
      signal.throwIfAborted()
      const scope = settings.authority()

      if (!scope || !isDeepStrictEqual(scope, initial)) return null
      if (call) {
        const { owner, team, device, chat, folder } = scope

        if (
          scope.turn !== call.turn ||
          scope.offerHash !== call.hash ||
          !isDeepStrictEqual(call.scope, { owner, team, device, chat, folder })
        )
          return null
      }

      return { ...scope, requestId }
    }

    return workspaceEdits({
      current,
      backup,
      classify: settings.classify,
      approve: settings.approve,
      read: (file) => workspaceMutation(directory, root, file, signal),
      plan: (operation, before, input) => planEdit(directory, { operation, before, input }, signal),
      apply: async (file, before, after) => {
        await call?.recheck()
        if (!current()) throw refused()
        await compareAndSwapWorkspace(directory, root, file, before, after, signal)
      },
    })
  }

  return {
    async change(call: EditCall) {
      const request = requestOf(call)
      const requestId = createHash('sha256')
        .update(JSON.stringify([call.hash, request]))
        .digest('hex')
      const summary = await host(requestId, call.signal, call).perform(request)

      settings.summarize(summary)
    },
    undo(requestId: string, signal: AbortSignal) {
      return host(requestId, signal).undo(requestId)
    },
  }
}

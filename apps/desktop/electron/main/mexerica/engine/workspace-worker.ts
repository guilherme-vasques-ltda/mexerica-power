import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'

import { verifySearchBinaries } from './search-binaries.ts'
import { workspacePackage } from './workspace-package.ts'
import { withWorkspaceScope } from './workspace-read-scope.ts'

import type { Sources } from './bindings.ts'
import type { Identity } from './profile.ts'
import type { EngineTool, runTurn } from './turn.ts'
import type { Workspace } from './workspace-tools.ts'

export type DesktopSelection = {
  nativeReaderSha256?: string
  root: string
  file: string
  identity: () => Identity | null
  project?: (instanceId: string) => string | undefined
  workspace?: (
    instanceId: string,
    team: string,
    chat: string,
  ) => ({ root: string } & Omit<Workspace, 'run'>) | undefined
  tools?: readonly EngineTool[]
  box?: Parameters<typeof runTurn>[0]['box']
}

export function hostWorkspace(options: DesktopSelection & Sources, id: string) {
  if (options.box || options.vault || !options.workspace) return
  const directory = path.resolve(options.file, '../../mexerica-workspace')

  return (team: string, chat: string) => {
    const selected = options.workspace?.(id, team, chat)

    if (!selected) return
    if (selected.screen)
      return {
        folder: selected.folder,
        screen: selected.screen,
        run: async () => {
          throw refused()
        },
      }

    return {
      ...desktopWorkspace(directory, selected.root, selected.folder, options.nativeReaderSha256),
      change: process.platform !== 'win32' ? selected.change : undefined,
      command: process.platform !== 'win32' ? selected.command : undefined,
      approveResource: process.platform !== 'win32' ? selected.approveResource : undefined,
    }
  }
}

const refused = () => new Error('Workspace inspection unavailable.')

export async function verifiedWorkspace(
  directory: string,
  platform = process.platform,
  arch = process.arch,
) {
  const file = path.join(directory, workspacePackage.file)
  const entry = await lstat(file)

  if (!entry.isFile() || entry.nlink !== 1 || entry.size > 512 * 1024) throw refused()
  const bytes = await readFile(file)

  if (createHash('sha256').update(bytes).digest('hex') !== workspacePackage.sha256) throw refused()
  await verifySearchBinaries(directory, platform, arch)

  return bytes
}

export function desktopWorkspace(
  directory: string,
  root: string,
  folder: string,
  nativeHash?: string,
): Workspace {
  const linux = process.platform === 'linux'
  const native = path.join(
    directory,
    process.platform === 'darwin' ? 'mac-read.node' : 'win-read.node',
  )

  if (
    !linux &&
    (!['win32', 'darwin'].includes(process.platform) ||
      !nativeHash ||
      !/^[a-f0-9]{64}$/u.test(nativeHash))
  )
    throw refused()
  if (!path.isAbsolute(root) || !path.isAbsolute(directory)) throw refused()

  return {
    folder,
    async run(name, args, signal) {
      signal.throwIfAborted()
      const program = await verifiedWorkspace(directory)
      const stop = AbortSignal.any([signal, AbortSignal.timeout(15_000)])

      stop.throwIfAborted()

      async function runWorker(fd?: number) {
        const permissions =
          fd === undefined
            ? ['--allow-addons', `--allow-fs-read=${native}`]
            : ['--allow-fs-read=/proc/self/fd', '--allow-fs-read=/proc/self/fdinfo']
        const cwd = path.parse(process.execPath).root
        const child = spawn(
          process.execPath,
          [
            '--permission',
            ...permissions,
            '--input-type=module',
            '-',
            ...(fd === undefined ? [native, nativeHash ?? ''] : []),
          ],
          {
            cwd,
            env: {
              HOME: cwd,
              PATH: '',
              LANG: 'C',
              TERM: 'dumb',
              PI_OFFLINE: '1',
              ELECTRON_RUN_AS_NODE: '1',
            },
            stdio: ['pipe', 'ignore', 'ignore', 'ipc', fd ?? 'ignore'],
            signal: stop,
            killSignal: 'SIGKILL',
          },
        )

        try {
          return await new Promise<string>((resolve, reject) => {
            const fail = () => reject(refused())
            let started = false

            child.once('error', fail)
            child.once('exit', fail)
            if (!child.stdin) return fail()
            child.stdin.once('error', fail)
            child.on('message', (message: { ready?: boolean; text?: string }) => {
              if (!message || stop.aborted) return fail()
              if (!started && message.ready === true) {
                started = true
                child.send({ root, name, args }, (error) => {
                  if (error) fail()
                })

                return
              }
              if (!started || typeof message.text !== 'string' || message.text.length > 65536)
                return fail()
              resolve(message.text)
            })
            child.stdin.end(program)
          })
        } finally {
          child.kill('SIGKILL')
        }
      }

      return linux ? withWorkspaceScope(root, [], (node) => runWorker(node.handle.fd)) : runWorker()
    },
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import { controls, relativeFolder, requireUuid, uuidPattern } from './paths.ts'
import { JsonStore, object } from './store.ts'

import type {
  CommandDraft,
  ProjectCommand,
} from '../../src/mexerica/project-workspaces/contract.ts'

const wrappers = new Set([
  'sh',
  'bash',
  'dash',
  'ash',
  'zsh',
  'fish',
  'ksh',
  'mksh',
  'csh',
  'tcsh',
  'cmd',
  'powershell',
  'pwsh',
  'wsl',
  'env',
  'eval',
  'exec',
  'xargs',
  'busybox',
  'sudo',
  'doas',
  'ssh',
  'script',
  'expect',
  'nohup',
  'setsid',
])
const isWrapper = (file: string) => wrappers.has(file.toLowerCase().replace(/\.exe$/, ''))
const evaluate =
  /^(?:-e|-c|-p|-r|--eval|--execute|--print|--command|--shell|--interactive|--require|--import)(?:=|$)/
const interpreter = /^(?:node|bun|deno|python[\d.]*|pypy[\d.]*|ruby|perl|php|lua)(?:\.exe)?$/i

export function commandDraft(value: unknown): CommandDraft {
  if (!object(value)) throw new Error('Invalid project command')
  const { name, executable, args, cwd, autoStart, keepRunning } = value

  if (
    typeof name !== 'string' ||
    name.trim().length < 1 ||
    name.trim().length > 80 ||
    controls.test(name) ||
    typeof executable !== 'string' ||
    !/^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(executable) ||
    isWrapper(executable) ||
    /\.(?:cmd|bat|ps1|sh)$/i.test(executable) ||
    !Array.isArray(args) ||
    args.length > 64 ||
    args.some(
      (arg: unknown) => typeof arg !== 'string' || arg.length > 2048 || controls.test(arg),
    ) ||
    args.join('').length > 12_000 ||
    (interpreter.test(executable) &&
      (args[0] === 'eval' ||
        args.some((arg: string) => evaluate.test(arg) || /^-[a-z]*[ecrp]/i.test(arg)))) ||
    typeof autoStart !== 'boolean' ||
    typeof keepRunning !== 'boolean'
  )
    throw new Error('Invalid project command')

  return {
    name: name.trim(),
    executable,
    args: [...args],
    cwd: relativeFolder(cwd ?? '.'),
    autoStart,
    keepRunning,
  }
}

export function sameInvocation(a: ProjectCommand, b: CommandDraft) {
  return (
    a.executable === b.executable &&
    a.cwd === b.cwd &&
    JSON.stringify(a.args) === JSON.stringify(b.args)
  )
}

export async function resolveExecutable(executable: string, env: NodeJS.ProcessEnv) {
  const search = env.PATH ?? env.Path ?? '/usr/local/bin:/usr/bin:/bin'
  const filename =
    process.platform === 'win32' && !executable.toLowerCase().endsWith('.exe')
      ? `${executable}.exe`
      : executable

  for (const dir of search.split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    const candidate = await realpath(path.join(dir, filename)).catch(() => null)

    if (!candidate || isWrapper(path.basename(candidate))) continue
    if (
      (await stat(candidate).catch(() => null))?.isFile() &&
      (await access(candidate, constants.X_OK).then(
        () => true,
        () => false,
      ))
    )
      return candidate
  }
  throw new Error('Project command executable is unavailable')
}

type CommandFile = { version: 1; commands: ProjectCommand[]; autoWorktrees: string[] }

function commandFile(value: unknown): value is CommandFile {
  if (
    !object(value) ||
    value.version !== 1 ||
    !Array.isArray(value.commands) ||
    !Array.isArray(value.autoWorktrees) ||
    !value.autoWorktrees.every((id: unknown) => typeof id === 'string' && uuidPattern.test(id))
  )
    return false

  return value.commands.every((command: unknown) => {
    if (
      !object(command) ||
      typeof command.id !== 'string' ||
      !uuidPattern.test(command.id) ||
      typeof command.createdAt !== 'number' ||
      typeof command.updatedAt !== 'number'
    )
      return false
    try {
      commandDraft(command)

      return true
    } catch {
      return false
    }
  })
}

export class Commands {
  private readonly file: JsonStore<CommandFile>
  constructor(filename: string) {
    this.file = new JsonStore<CommandFile>(
      filename,
      () => ({ version: 1, commands: [], autoWorktrees: [] }),
      commandFile,
    )
  }

  list() {
    return this.file.read().commands
  }

  get(id: string) {
    const command = this.list().find((item) => item.id === requireUuid(id))

    if (!command) throw new Error('Unknown project command')

    return command
  }

  save(draft: CommandDraft, previous?: ProjectCommand) {
    const now = Date.now()
    const command = {
      ...draft,
      id: previous?.id ?? randomUUID(),
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }

    this.file.update((data) => {
      if (!previous && data.commands.length >= 100) throw new Error('Project command limit reached')
      data.commands = [...data.commands.filter((item) => item.id !== command.id), command]
    })

    return command
  }

  delete(id: string) {
    this.file.update((data) => {
      data.commands = data.commands.filter((command) => command.id !== id)
    })
  }

  revokeAuto() {
    this.file.update((data) => {
      data.commands = data.commands.map((command) => ({ ...command, autoStart: false }))
      data.autoWorktrees = []
    })
  }

  autoAllowed(workspaceId: string) {
    return this.file.read().autoWorktrees.includes(workspaceId)
  }

  allowAuto(workspaceId: string) {
    this.file.update((data) => {
      if (!data.autoWorktrees.includes(workspaceId)) data.autoWorktrees.push(workspaceId)
    })
  }
}

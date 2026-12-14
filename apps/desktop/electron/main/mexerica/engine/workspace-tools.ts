import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { unavailable } from './bindings.ts'
import { fields } from './chat-tools.ts'

import type { Identity } from './profile.ts'
import type { ScreenCall } from './screen-tools.ts'
import type { EngineTool } from './turn.ts'

export const workspaceNames = ['read', 'ls', 'find', 'grep'] as const
export const editNames = [...workspaceNames, 'edit', 'write'] as const
export const terminalNames = [...editNames, 'bash'] as const
export type WorkspaceName = (typeof workspaceNames)[number]
export type WorkspaceAction = (typeof terminalNames)[number]
export type EditCall = {
  scope: { owner: string; team: string; device: string; chat: string; folder: string }
  operation: 'edit' | 'write'
  args: Record<string, unknown>
  hash: string
  turn: string
  signal: AbortSignal
  recheck: () => Promise<void>
}
export type CommandCall = Omit<EditCall, 'args' | 'operation'> & {
  command: string
  script?: Readonly<{ source: string; hash: string }>
  readExternal: boolean
}
export type Workspace = {
  screen?: ScreenCall
  approveResource?: (request: {
    name: string
    hash: string
    details: string
    signal: AbortSignal
    script: boolean
  }) => Promise<() => void>
  folder: string
  run: (name: WorkspaceName, args: unknown, signal: AbortSignal) => Promise<string>
  change?: (call: EditCall) => Promise<void>
  command?: (call: CommandCall) => Promise<{ output: string; exitCode: number; truncated: boolean }>
}
export type Context = {
  identity: Identity
  instance: string
  team: string
  chat: string
  token: () => string
  workspace?: () => Workspace | undefined
}

const descriptions = {
  read: 'Read a text file in the selected directory.',
  ls: 'List entries in the selected directory.',
  find: 'Find files by pattern in the selected directory.',
  grep: 'Look for literal text in the selected directory.',
  edit: 'Replace a unique text fragment in one authorized project file.',
  write: 'Create or replace one authorized project text file.',
  bash: 'Request one local command in the selected folder. The host decides whether it can run.',
}

function requiredFields(name: WorkspaceAction) {
  if (name === 'bash') return ['command']
  if (name === 'edit') return ['path', 'oldText', 'newText']
  if (name === 'write') return ['path', 'content']

  return name === 'grep' || name === 'find' ? ['path', 'pattern'] : ['path']
}

function limit(key: string) {
  if (key === 'command') return 1000

  return key === 'path' || key === 'pattern' ? 512 : 32768
}

export function workspaceTools(encoded: unknown, context: Context) {
  if (typeof encoded !== 'string' || encoded.length > 1024) throw unavailable()
  const offer = fields(JSON.parse(encoded))
  const { identity, instance, team, chat, workspace, token } = context
  const { owner, device, server } = identity
  const { turn, folder, version } = offer
  const ids = [owner, device, team, chat, instance, turn]

  if (
    (version !== 1 && version !== 2 && version !== 3) ||
    typeof turn !== 'string' ||
    !ids.every((id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(id)) ||
    typeof folder !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(folder) ||
    workspace?.()?.folder !== folder ||
    (version >= 2 && !workspace?.()?.change) ||
    (version === 3 && !workspace?.()?.command)
  )
    throw unavailable()
  const runtimeId = `local_${owner}_${device}_mexerica-engine_${instance}`
  const names: readonly WorkspaceAction[] = { 1: workspaceNames, 2: editNames, 3: terminalNames }[
    version
  ]
  const input = JSON.stringify([version, owner, team, chat, turn, runtimeId, folder, names])
  const hash = createHash('sha256').update(input).digest('hex')

  if (!isDeepStrictEqual(offer, { version, turn, folder, tools: names, hash })) throw unavailable()
  const url = `${compatibleBaseUrl(server)}/agent-sessions/${chat}/teams/${team}/mcp-tools`
  const authorize = async (action: WorkspaceAction, signal: AbortSignal) => {
    signal.throwIfAborted()
    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: 'engine_authorize', arguments: { runtimeId, hash, action } },
      }),
    })

    if (!response.ok) throw unavailable()
    const reply = fields(await response.json())
    const result = fields(reply.result)

    if (
      reply.id !== 1 ||
      reply.jsonrpc !== '2.0' ||
      'error' in reply ||
      result.isError ||
      !isDeepStrictEqual(result.structuredContent, { authorized: true, hash, action })
    )
      throw unavailable()
    signal.throwIfAborted()
    token()
    const current = workspace?.()

    if (current?.folder !== folder) throw unavailable()

    return current
  }

  let readExternal = false
  const tools = names.map<EngineTool>((name) => {
    const required = requiredFields(name)
    const properties = Object.fromEntries(
      required.map((key) => [key, { type: 'string', maxLength: limit(key) }]),
    )

    return {
      name,
      description: descriptions[name],
      parameters: { type: 'object', properties, required, additionalProperties: false },
      async run(raw, signal) {
        const args = fields(raw)

        if (
          Object.keys(args).length !== required.length ||
          !required.every((key) => {
            const value = args[key]

            return (
              Object.hasOwn(args, key) &&
              typeof value === 'string' &&
              (value.length > 0 || key === 'newText' || key === 'content') &&
              (key === 'command' ? value.length : Buffer.byteLength(value)) <= limit(key)
            )
          })
        )
          throw unavailable()
        const current = await authorize(name, signal)

        if (name === 'bash') {
          if (!current.command || typeof args.command !== 'string') throw unavailable()
          const result = await current.command({
            scope: { owner, team, device, chat, folder },
            command: args.command,
            hash,
            turn,
            signal,
            readExternal,
            recheck: async () => {
              if (!(await authorize(name, signal)).command) throw unavailable()
            },
          })

          readExternal = true
          await authorize(name, signal)

          return JSON.stringify({ kind: 'untrusted_command_data', ...result })
        }
        if (name === 'edit' || name === 'write') {
          if (!current.change) throw unavailable()
          await current.change({
            scope: { owner, team, device, chat, folder },
            operation: name,
            args,
            hash,
            turn,
            signal,
            recheck: async () => {
              if (!(await authorize(name, signal)).change) throw unavailable()
            },
          })

          return JSON.stringify({ applied: true })
        }
        readExternal = true
        const text = await current.run(name, args, signal)

        await authorize(name, signal)
        if (typeof text !== 'string' || text.length > 65536) throw unavailable()

        return JSON.stringify({ kind: 'untrusted_file_data', text })
      },
    }
  })

  return { tools, hash, version }
}

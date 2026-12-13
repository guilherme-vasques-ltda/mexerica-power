import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { unavailable } from './bindings.ts'
import { fields } from './chat-tools.ts'

import type { Identity } from './profile.ts'
import type { EngineTool } from './turn.ts'

export const workspaceNames = ['read', 'ls', 'find', 'grep'] as const
export type WorkspaceName = (typeof workspaceNames)[number]
export type Workspace = {
  folder: string
  run: (name: WorkspaceName, args: unknown, signal: AbortSignal) => Promise<string>
}
type Context = {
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
}

export function workspaceTools(encoded: unknown, context: Context) {
  if (typeof encoded !== 'string' || encoded.length > 1024) throw unavailable()
  const offer = fields(JSON.parse(encoded))
  const { identity, instance, team, chat, workspace, token } = context
  const { owner, device, server } = identity
  const { turn, folder } = offer
  const ids = [owner, device, team, chat, instance, turn]

  if (
    !ids.every((id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(id)) ||
    typeof folder !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(folder) ||
    workspace?.()?.folder !== folder
  )
    throw unavailable()
  const runtimeId = `local_${owner}_${device}_mexerica-engine_${instance}`
  const input = JSON.stringify([1, owner, team, chat, turn, runtimeId, folder, workspaceNames])
  const hash = createHash('sha256').update(input).digest('hex')

  if (!isDeepStrictEqual(offer, { version: 1, turn, folder, tools: workspaceNames, hash }))
    throw unavailable()
  const url = `${compatibleBaseUrl(server)}/agent-sessions/${chat}/teams/${team}/mcp-tools`
  const authorize = async (action: WorkspaceName, signal: AbortSignal) => {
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

  const tools = workspaceNames.map<EngineTool>((name) => {
    const required = name === 'grep' || name === 'find' ? ['path', 'pattern'] : ['path']
    const properties = Object.fromEntries(
      required.map((key) => [key, { type: 'string', maxLength: 512 }]),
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
              value.length > 0 &&
              value.length <= 512
            )
          })
        )
          throw unavailable()
        const current = await authorize(name, signal)
        const text = await current.run(name, args, signal)

        await authorize(name, signal)
        if (typeof text !== 'string' || text.length > 65536) throw unavailable()

        return JSON.stringify({ kind: 'untrusted_file_data', text })
      },
    }
  })

  return { tools, hash }
}

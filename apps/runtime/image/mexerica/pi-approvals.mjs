// Mexerica: Pi runs every tool without asking. Loaded into Pi as an extension, this file asks first
// wherever OpenCode does (opencode-session.mjs), through the conversation's own approval card. Pi
// only knows a yes or no question, which pi-acp relays as a tool of its own, so the question carries
// the call and the shim puts the call back in the request (`piApprovalRequest`). A question nobody
// answers, or that fails, is a no.
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { endBashGroups, noteBashGroups, windowsBash } from './windows-bash.mjs'

export const PI_APPROVALS = fileURLToPath(import.meta.url)

const QUESTION = 'mexerica-approval'
const READS = new Set(['read', 'grep', 'find', 'ls'])
const KINDS = { bash: 'execute', powershell: 'execute', edit: 'edit', write: 'edit', read: 'read' }
// Tools the backend runs without asking or asks about itself, the ones OpenCode allows.
const ALLOWED = new Set([
  'memory_get',
  'channel_read',
  'channel_post',
  'message_react',
  'local_exec',
  'local_terminal',
  'local_upload',
  'local_download',
  'local_browser',
  'local_cua',
  'vault_get',
])

/** Pi writes every `-` of a server's name as `_`; the backend knows its own by their real names. */
export const piToolName = (name) =>
  String(name).replace(/^mcp__nuphos_(tools|credentials|desktop)__/u, 'mcp__nuphos-$1__')

/** Where a path really is, links followed, also when its last parts do not exist yet. */
function realPath(path) {
  try {
    return realpathSync(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : join(realPath(parent), basename(path))
  }
}

function target(path, cwd) {
  const text = String(path || '.').replace(/^@/u, '')
  return realPath(resolve(cwd, text.replace(/^~(?=$|[\\/])/u, homedir())))
}

function inside(path, folder) {
  const way = relative(realPath(folder), path)
  return way !== '..' && !/^\.\.[\\/]/u.test(way) && !isAbsolute(way)
}

const secret = (path) => /^\.env(\.|$)/u.test(basename(path)) && !path.endsWith('.env.example')

/** Whether the path is in a skill Mexerica gave this conversation, which its home may only link to. */
function inSkill(path) {
  const file = resolve(String(path ?? ''))
  return [
    join(homedir(), '.agents', 'skills'),
    join(homedir(), 'personal-skills', '.claude', 'skills'),
  ].some((skills) => {
    const [name] = relative(skills, file).split(/[\\/]/u)
    return name && name !== '..' && !isAbsolute(name) && inside(realPath(file), join(skills, name))
  })
}

/** Whether the person is asked before this call. A tool this does not know asks. */
export function piAsks(tool, input, cwd) {
  if (READS.has(tool)) {
    const path = target(input?.path, cwd)
    return !(inside(path, cwd) || inSkill(input?.path)) || secret(path)
  }
  const own = /^mcp__nuphos-tools__(.+)$/u.exec(piToolName(tool))?.[1]
  return !own || !ALLOWED.has(own)
}

/** The request as the call it is about, or as it came when it is not one of these questions. */
export function piApprovalRequest(message) {
  const { toolCall } = message.params ?? {}
  if (message.method !== 'session/request_permission' || toolCall?.rawInput?.title !== QUESTION)
    return message
  const { id, tool, input } = JSON.parse(toolCall.rawInput.message)
  const command = KINDS[tool] === 'execute' && typeof input.command === 'string'
  return {
    ...message,
    params: {
      ...message.params,
      toolCall: {
        toolCallId: id,
        title: command ? input.command : piToolName(tool),
        kind: KINDS[tool] ?? 'other',
        status: 'pending',
        rawInput: input,
      },
    },
  }
}

export default function approvals(pi) {
  pi.on('tool_call', async (event, ctx) => {
    if (!piAsks(event.toolName, event.input, ctx.cwd)) return undefined
    const call = { id: event.toolCallId, tool: event.toolName, input: event.input }
    const allowed = await ctx.ui.confirm(QUESTION, JSON.stringify(call), { signal: ctx.signal })
    if (!allowed)
      return {
        block: true,
        reason: 'The person did not approve this action. Do not try it another way.',
      }
    if (event.toolName !== 'bash') return undefined
    const say = (text) => ctx.ui.notify(`${text}\n\n`, 'info')
    const reason = await windowsBash({ say, signal: ctx.signal })
    if (reason) return { block: true, reason }
    noteBashGroups()
    ctx.signal?.addEventListener('abort', () => endBashGroups({ all: true }), { once: true })
    return undefined
  })

  pi.on('tool_result', ({ toolName, content, isError }, ctx) => {
    if (toolName !== 'bash' || ctx.signal?.aborted) return
    const last = content?.findLast(({ type }) => type === 'text')?.text ?? ''
    endBashGroups({ ended: isError && /Command timed out after \S+ seconds/u.test(last) })
  })
}

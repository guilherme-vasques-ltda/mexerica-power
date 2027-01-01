// OpenCode 1.x says nothing over ACP about the session of a subagent: a permission request from it
// is dropped, and the subagent then waits for good, with the turn. Its event stream has the
// request, so it is asked here under the conversation's own session, and the answer handed back.
//
// 2.x does ask over ACP, but titles the call with the words the model described the subagent by. Its
// subagents work on after the turn that started them, and the agent then replies once more with what
// they found. The runtime takes requests and replies only from a session that says it is active.

import {
  openCodeEvents,
  openCodeParent,
  openCodePermissionReply,
  openCodeToolInput,
} from '../opencode-session.mjs'

// How often a working subagent is reported, well inside the runtime's inactivity timeout.
const REPORT_MS = 30_000
const RECONNECT_MS = 500
// Nothing says that a reply the agent began on its own has ended, only its silence.
const QUIET_MS = 10_000

const OPTIONS = [
  { optionId: 'once', kind: 'allow_once', name: 'Allow once' },
  { optionId: 'always', kind: 'allow_always', name: 'Always allow' },
  { optionId: 'reject', kind: 'reject_once', name: 'Reject' },
]
const KINDS = { edit: 'edit', bash: 'execute', shell: 'execute', webfetch: 'fetch' }

/** What OpenCode asks for, as its ACP layer would have put it for a session of its own. */
function askedCall(asked, input) {
  const { permission, metadata = {} } = asked
  const own = Object.hasOwn(KINDS, permission)
  // Only OpenCode's own tools are told apart by what they act on; any other is its own name.
  const title = own ? (metadata.command ?? metadata.filepath ?? metadata.url) : undefined
  const path = permission === 'edit' ? metadata.filepath : undefined
  return {
    toolCallId: `${asked.sessionID}:${asked.tool?.callID ?? asked.id}`,
    name: permission,
    title: title ?? permission,
    kind: KINDS[permission] ?? 'other',
    status: 'pending',
    locations: path ? [{ path }] : [],
    rawInput: input ?? metadata,
  }
}

/**
 * `write` sends a message to the client, `isOpen` says whether a session is one the client opened,
 * `isWorking` whether a turn runs in it, `active` marks it as heard from, and `state`
 * reports it active or idle.
 */
export function openCodeSubagents({
  write,
  log,
  isOpen,
  isWorking,
  active,
  state,
  watch = openCodeEvents,
  quietMs = QUIET_MS,
}) {
  const asks = new Map()
  const streams = new Map()
  const reported = new Map()
  // What 2.x subagents asked and nobody answered yet, by request, with its session.
  const waits = new Map()
  // The sessions 2.x subagents worked for, and the replies those began on their own.
  const helped = new Set()
  const replies = new Map()
  let nextId = 0

  const root = async (endpoint, directory, child) => {
    let sessionId = child
    while (sessionId && !isOpen(sessionId))
      sessionId = await openCodeParent(endpoint, sessionId, directory)
    return sessionId
  }
  const reply = ({ endpoint, directory, permissionId }, optionId) =>
    openCodePermissionReply(
      endpoint,
      permissionId,
      ['once', 'always'].includes(optionId) ? optionId : 'reject',
      directory,
    ).catch((error) => log(`subagent permission reply failed: ${error.message}`))

  const ask = async (endpoint, directory, asked) => {
    // OpenCode asks for the client's own sessions itself.
    if (!asked?.sessionID || isOpen(asked.sessionID)) return
    const waiting = { endpoint, directory, permissionId: asked.id }
    const sessionId = await root(endpoint, directory, asked.sessionID)
    // Nobody can be asked: refused, the subagent goes on without it instead of waiting for good.
    if (!sessionId) return void reply(waiting)
    const input = asked.tool
      ? await openCodeToolInput(endpoint, asked.sessionID, asked.tool, directory)
      : undefined
    // The turn was stopped meanwhile, and its subagents with it.
    if (!isWorking(sessionId)) return void reply(waiting)
    const id = `mexerica-subagent-${String(++nextId)}`
    asks.set(id, { ...waiting, sessionId })
    active(sessionId)
    write({
      jsonrpc: '2.0',
      id,
      method: 'session/request_permission',
      params: { sessionId, toolCall: askedCall(asked, input), options: OPTIONS },
    })
  }

  // A long subagent looks like a hung turn, which the runtime ends.
  const report = async (endpoint, directory, child) => {
    if (!child || isOpen(child) || Date.now() - reported.get(child) < REPORT_MS) return
    reported.set(child, Date.now())
    const sessionId = await root(endpoint, directory, child)
    if (sessionId && isWorking(sessionId)) active(sessionId, true)
  }

  const childSession = ({ toolCall, update } = {}) =>
    (toolCall ?? update)?._meta?.['opencode/child-session']
  const busy = (sessionId) => replies.has(sessionId) || [...waits.values()].includes(sessionId)
  const settle = (sessionId) => {
    if (!isWorking(sessionId) && !busy(sessionId)) state(sessionId, 'idle')
  }
  const stopReply = (sessionId) => {
    clearTimeout(replies.get(sessionId)?.timer)
    replies.delete(sessionId)
  }

  return {
    /** Follows the directory of a session whose turn starts. */
    follow(endpoint, directory, sessionId) {
      stopReply(sessionId)
      if (!endpoint || !directory || streams.has(directory)) return
      const stream = {}
      streams.set(directory, stream)
      stream.stop = watch(
        endpoint,
        directory,
        (event) => {
          const { type, properties } = event ?? {}
          if (type === 'permission.asked') void ask(endpoint, directory, properties)
          else if (type === 'message.part.delta' || type === 'message.part.updated')
            void report(endpoint, directory, properties?.sessionID ?? properties?.part?.sessionID)
        },
        () => {
          if (streams.get(directory) !== stream) return
          streams.delete(directory)
          if (!isWorking(sessionId)) return
          setTimeout(
            () => isWorking(sessionId) && this.follow(endpoint, directory, sessionId),
            RECONNECT_MS,
          ).unref?.()
        },
      )
    },
    /** A 2.x subagent's request goes to the client: its session is active until the answer. */
    asked(message) {
      const { sessionId } = message.params
      if (!childSession(message.params)) return
      waits.set(message.id, sessionId)
      if (!isWorking(sessionId)) state(sessionId, 'active')
    },
    /** What the agent sends between turns: a reply it begins on its own is active until it is quiet. */
    sent({ sessionId, update }, opens) {
      // What a subagent does once the turn has ended is not sent: only the call that started it is.
      if (update.name === 'subagent') helped.add(sessionId)
      if (childSession({ update })) return
      if (isWorking(sessionId) || !helped.has(sessionId)) return
      if (!replies.has(sessionId)) {
        if (!opens) return
        replies.set(sessionId, { tools: new Set() })
        state(sessionId, 'active')
      }
      const reply = replies.get(sessionId)
      if (['completed', 'failed'].includes(update.status)) reply.tools.delete(update.toolCallId)
      else if (update.toolCallId) reply.tools.add(update.toolCallId)
      clearTimeout(reply.timer)
      if (reply.tools.size) return
      reply.timer = setTimeout(() => {
        replies.delete(sessionId)
        settle(sessionId)
      }, quietMs)
      reply.timer.unref?.()
    },
    busy,
    /** Whether `message` answers one of these requests, which is then handed to OpenCode. */
    answered(message) {
      const late = message.method === undefined && waits.get(message.id)
      if (late) {
        waits.delete(message.id)
        // After the answer itself has gone to OpenCode.
        setImmediate(() => settle(late))
        return false
      }
      const waiting = message.method === undefined && asks.get(message.id)
      if (!waiting) return false
      asks.delete(message.id)
      void reply(waiting, message.result?.outcome?.optionId)
      return true
    },
    /** The turn ended or was stopped: whatever it still asks is refused. */
    ended(sessionId) {
      for (const [id, waiting] of asks) {
        if (waiting.sessionId !== sessionId) continue
        asks.delete(id)
        void reply(waiting)
      }
    },
    /** The OpenCode process these streams belong to is gone. */
    stop() {
      const open = [...streams.values()]
      streams.clear()
      asks.clear()
      waits.clear()
      helped.clear()
      for (const sessionId of [...replies.keys()]) stopReply(sessionId)
      for (const { stop } of open) stop?.()
    },
  }
}

/** A 2.x call of a subagent, titled as the call itself is and not as the model named the subagent. */
export function subagentTitle(message) {
  const call = message.params?.toolCall ?? message.params?.update
  const child = call?._meta?.['opencode/child-session']?.title
  if (typeof child !== 'string' || typeof call.title !== 'string') return message
  if (call.title === child) call.title = call.name ?? 'tool'
  else if (call.title.startsWith(`${child}: `)) call.title = call.title.slice(child.length + 2)
  return message
}

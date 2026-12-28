// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// E2E_HOP: start a thread here, move it to the other agent, then message it there.
import { shownCall } from './fixture-mcp.mjs'

const threadIdOf = (message) =>
  /threadId[\\"]*:[\\"]*([0-9a-f-]{36})/.exec(JSON.stringify(message))?.[1]

export async function hop({ call, send, log, sessionId, child }) {
  const listed = await call(sessionId, 'list_agent_runtimes', { label: 'List the agents' })
  const other = listed.result?.structuredContent?.runtimes?.find(
    (runtime) => !runtime.current && / in E2E (fixture|second) agent$/.test(runtime.label),
  )
  const threadId = threadIdOf(
    await shownCall(send, sessionId, 'create_thread', {
      label: 'Start a thread here',
      title: 'E2E hop',
      prompt: `${child} E2E_DELIVERY:hop-child`,
    }),
  )

  // Its first turn ends before it moves.
  await new Promise((resolve) => setTimeout(resolve, 4_000))
  const moved = await call(sessionId, 'update_task', {
    label: 'Move the thread',
    taskId: threadId,
    runtimeId: other?.runtimeId,
  })
  const sent = await shownCall(send, sessionId, 'send_message_to_thread', {
    label: 'Message the moved thread',
    threadId,
    prompt: `${child} E2E_DELIVERY:hop-again`,
  })

  const receipt = JSON.parse(sent.result?.content?.[0]?.text ?? '{}')

  log({
    sessionId,
    event: 'hopped',
    detail: JSON.stringify({
      moved: moved.error ?? moved.result?.isError ?? false,
      agentRuntime: receipt.agentRuntime,
      runtimeLabel: receipt.runtimeLabel,
    }),
  })
}

// E2E_INHERIT: start a thread on this agent with no model picked, so it starts on this session's.
export async function inherit({ call, log, sessionId, child }) {
  const message = await call(sessionId, 'create_thread', {
    label: 'Delegate on this agent',
    title: 'E2E inherit',
    prompt: `${child} E2E_DELIVERY:inherit-child`,
  })

  log({
    sessionId,
    event: 'delegated',
    isError: Boolean(message.error ?? message.result?.isError),
    detail: message.error?.message ?? message.result?.content?.[0]?.text,
  })
}

/** E2E_THREAD: starts a thread that asks for a permission, then tries to move it to Auto Mode. */
export async function startThread({ call, log, sessionId, marker, shell }) {
  const started = await call(sessionId, 'create_thread', {
    label: 'Start a thread',
    title: 'E2E thread',
    prompt: `Run a command ${shell ? 'E2E_PERMISSION_SHELL' : 'E2E_PERMISSION'} E2E_DELIVERY:thread`,
  })
  const threadId = started.result?.structuredContent?.threadId

  if (!threadId) {
    log({ sessionId, marker, event: 'thread-not-created' })

    return
  }
  const change = await call(sessionId, 'update_task', {
    label: 'Move the thread to Auto Mode',
    taskId: threadId,
    fullAccess: false,
  })
  const refused =
    change.result?.isError && change.result.content?.[0]?.text?.includes('permission mode')

  log({
    sessionId,
    marker,
    threadId,
    event: refused ? 'thread-mode-refused' : 'thread-mode-unexpected',
  })
}

export async function pokeThread({ call, log, sessionId, marker, text }) {
  const threadId = /E2E_POKE:([\da-f-]{36})/u.exec(text)?.[1]

  if (!threadId) return
  const sent = await call(sessionId, 'send_message_to_thread', {
    label: 'Message the thread',
    threadId,
    prompt: 'Run it again E2E_PERMISSION_SHELL E2E_DELIVERY:thread-again',
  })

  log({
    sessionId,
    marker,
    event:
      sent.result?.structuredContent?.threadId === threadId
        ? 'thread-message-sent'
        : 'thread-message-failed',
  })
}

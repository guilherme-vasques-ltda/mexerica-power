import type { ConversationLifecycleResponse } from './conversation-lifecycle.ts'

export type TaskCompletionPreference = { supported: false } | { supported: true; enabled: boolean }
export type TaskCompletionReply =
  | TaskCompletionPreference
  | { supported: true; enabled: boolean; result: ConversationLifecycleResponse }

export type TaskCompletionAction =
  { automaticCompletion: 'undo'; completedAt: string } | { automaticCompletion: 'never' | 'allow' }

export type TaskCompletionRequest =
  | { type: 'read' }
  | { type: 'set'; enabled: boolean }
  | { type: 'task'; teamId: string; sessionId: string; action: TaskCompletionAction }

export function readTaskCompletionPreference(value: unknown): TaskCompletionPreference {
  const enabled = (value as { automaticTaskCompletion?: unknown } | null)?.automaticTaskCompletion

  return typeof enabled === 'boolean' ? { supported: true, enabled } : { supported: false }
}

type Request = (method: 'GET' | 'PATCH' | 'PUT', path: string, body?: unknown) => Promise<unknown>

export async function taskCompletion(
  send: Request,
  input: TaskCompletionRequest,
): Promise<TaskCompletionReply> {
  const preference = readTaskCompletionPreference(await send('GET', '/auth/me?taskCompletion=true'))

  if (!preference.supported || input.type === 'read') return preference
  if (input.type === 'set')
    return readTaskCompletionPreference(
      await send('PATCH', '/auth/me', { automaticTaskCompletion: input.enabled }),
    )
  const { action, sessionId, teamId } = input
  const path = `/agent/conversations/${encodeURIComponent(sessionId)}/lifecycle?teamId=${encodeURIComponent(teamId)}`
  const result = await send('PUT', path, action)

  return { ...preference, result: result as ConversationLifecycleResponse }
}

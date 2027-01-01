// A usage limit can cut a turn that already answered or ran a tool. Its message never runs again:
// the conversation says which steps were run, and the person decides whether the agent continues.
import { limitCutTurn } from '@/lib/claude-code-preview/runtime-refusal'
import { fillTemplate, pushTemplate, savedLanguage } from '@/mexerica/push-copy'
import { safeToolName } from '@/mexerica/turn-pause/observer'

/**
 * The tools a turn ran, by name and count only: never what they were given or answered. A step
 * whose name is a sentence, which can quote a command, is only counted.
 */
export function stepsDone(steps: readonly { toolName: string }[]): string {
  const counts = new Map<string, number>()
  let unnamed = 0

  for (const { toolName } of steps) {
    const name = safeToolName(toolName)

    if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
    else unnamed++
  }
  const named = [...counts].map(([name, count]) => `${name} x${String(count)}`)

  return [...named, ...(unnamed ? [`${named.length ? '+' : ''}${String(unnamed)}`] : [])].join(', ')
}

/** What the conversation says under a reply that a limit cut, in the person's language. */
export async function askAfterLimit(
  turn: { actorUserId: string; locale: string },
  steps: readonly { toolName: string }[],
  error: unknown,
): Promise<string | undefined> {
  if (!limitCutTurn(error)) return undefined
  const language = (await savedLanguage(turn.actorUserId).catch(() => null)) ?? turn.locale

  return fillTemplate(pushTemplate(language, 'limitAskNotice'), { steps: stepsDone(steps) || '–' })
}

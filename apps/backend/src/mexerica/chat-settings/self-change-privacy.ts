import type { BotSelfChanges } from '@/lib/agent/db/maintenance'

const UPDATE_SELF = /(^|__|: )update_self$/

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Everyone who can read a Bot's chat sees what update_self returned, live and read back.
 * The result says the instructions changed (they stay in `updated`) without their text
 * before or after; a name and a face are shown as they are.
 */
export function withoutInstructionText(changes: BotSelfChanges): BotSelfChanges {
  const { instructions: _hidden, ...shown } = changes

  return shown
}

function hideInResult(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)

      return isObject(parsed) || Array.isArray(parsed)
        ? JSON.stringify(hideInResult(parsed))
        : value
    } catch {
      return value
    }
  }
  if (Array.isArray(value))
    return value.map((item: unknown) =>
      isObject(item) && item.type === 'text' ? { ...item, text: hideInResult(item.text) } : item,
    )
  if (!isObject(value)) return value
  const shown: Json = { ...value }

  if (isObject(shown.changes)) shown.changes = withoutInstructionText(shown.changes)
  for (const key of ['content', 'structuredContent', 'value'] as const)
    if (key in shown) shown[key] = hideInResult(shown[key])

  return shown
}

/**
 * A stored update_self part keeps neither the instructions it was given nor the ones it
 * replaced, whatever shape the runtime handed the result back in.
 */
export function withoutBotInstructions(part: Json, toolName: string | null): Json {
  if (!toolName || !UPDATE_SELF.test(toolName)) return part
  const shown: Json = { ...part }

  if (isObject(shown.input) && 'instructions' in shown.input) {
    const { instructions: _hidden, ...input } = shown.input

    shown.input = input
  }
  if ('output' in shown) shown.output = hideInResult(shown.output)

  return shown
}

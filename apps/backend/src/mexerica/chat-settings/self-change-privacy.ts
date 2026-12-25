type BotSelfChanges = Partial<
  Record<'name' | 'avatar' | 'instructions', { from: string; to: string }>
>

/** The tools that carry a Bot's instructions: its own edit, and reading or proposing the setting. */
const CARRIES_INSTRUCTIONS = /(^|__|: )(update_self|mexerica_settings_(read|propose))$/
const SETTING = 'bot.instructions'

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
  if (shown.setting === SETTING) {
    delete shown.before
    delete shown.after
  }
  if (Array.isArray(shown.settings))
    shown.settings = shown.settings.map((row: unknown) => {
      if (!isObject(row) || row.id !== SETTING) return row
      const { current: _hidden, ...rest } = row

      return rest
    })
  for (const key of ['content', 'structuredContent', 'value'] as const)
    if (key in shown) shown[key] = hideInResult(shown[key])

  return shown
}

function withoutInstructionsArg(input: unknown): unknown {
  if (typeof input === 'string') {
    try {
      const parsed: unknown = JSON.parse(input)

      return isObject(parsed) ? JSON.stringify(withoutInstructionsArg(parsed)) : input
    } catch {
      return input
    }
  }
  if (!isObject(input)) return input
  const { instructions: _hidden, ...shown } = input

  if (shown.setting === SETTING) delete shown.value

  return shown
}

/**
 * A stored part of these tools keeps neither the instructions it was given nor the ones it read or
 * replaced, whatever shape the runtime handed the result back in.
 */
export function withoutBotInstructions(part: Json, toolName: string | null): Json {
  if (!toolName || !CARRIES_INSTRUCTIONS.test(toolName)) return part
  const shown: Json = { ...part }

  if ('input' in shown) shown.input = withoutInstructionsArg(shown.input)
  if ('output' in shown) shown.output = hideInResult(shown.output)

  return shown
}

const calls = new WeakMap<object, Set<string>>()

/**
 * A run's frame as every reader of the conversation receives it, live and on resume: a call of
 * these tools keeps its name and state, never the instructions it was given, read or replaced.
 * Its streamed input is dropped, since its pieces could spell the text out.
 */
export function withoutBotInstructionsFrame(run: object, frame: string): string | undefined {
  if (!frame.startsWith('data: ') || !frame.includes('"type":"tool-')) return frame
  let payload: Json

  try {
    payload = JSON.parse(frame.slice('data: '.length)) as Json
  } catch {
    return frame
  }
  const id = typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined
  const name = typeof payload.toolName === 'string' ? payload.toolName : null
  const ids = calls.get(run) ?? new Set<string>()
  const carries =
    (name !== null && CARRIES_INSTRUCTIONS.test(name)) || (id !== undefined && ids.has(id))

  if (!carries) return frame
  if (id !== undefined) {
    ids.add(id)
    calls.set(run, ids)
  }
  if (payload.type === 'tool-input-delta') return undefined
  // An id is a single call: once it answered, a later call may carry it again.
  if (id !== undefined && String(payload.type).startsWith('tool-output-')) ids.delete(id)

  return `data: ${JSON.stringify(withoutBotInstructions(payload, 'update_self'))}\n\n`
}

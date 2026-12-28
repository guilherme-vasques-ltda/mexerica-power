type BotSelfChanges = Partial<
  Record<'name' | 'avatar' | 'instructions', { from: string; to: string }>
>

/**
 * The tools that carry a Bot's instructions: its own edit, and reading or proposing the setting.
 * Each runtime puts its own prefix before the name.
 */
const CARRIES_INSTRUCTIONS = /(^|[_.:\s])(update_self|mexerica_settings_(read|propose))$/
const DISPATCHER = /(^|[_.:\s])nuphos_tool$/
const NAMES_INSTRUCTIONS = /bot\.instructions|"instructions\\*"/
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

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Whatever wraps the result, at any depth. A text that names them but cannot be read is left out. */
function hideInResult(value: unknown): unknown {
  if (value === SETTING) return value
  if (typeof value === 'string') {
    const inside = parsed(value)

    if (typeof inside === 'object' && inside !== null) return JSON.stringify(hideInResult(inside))

    return NAMES_INSTRUCTIONS.test(value) ? '' : value
  }
  if (Array.isArray(value)) return value.map(hideInResult)
  if (!isObject(value)) return value
  const shown: Json = { ...value }

  if (isObject(shown.changes)) shown.changes = withoutInstructionText(shown.changes)
  if (shown.setting === SETTING) {
    delete shown.before
    delete shown.after
  }
  if (shown.id === SETTING) delete shown.current

  return Object.fromEntries(Object.entries(shown).map(([key, inner]) => [key, hideInResult(inner)]))
}

/** What a call wraps: Grok's `tool_input`, and the `arguments` of the dispatcher or Codex. */
const WRAPPED = ['tool_input', 'arguments'] as const

function withoutInstructionsArg(input: unknown): unknown {
  if (typeof input === 'string') {
    const inside = parsed(input)

    if (isObject(inside)) return JSON.stringify(withoutInstructionsArg(inside))

    return NAMES_INSTRUCTIONS.test(input) ? '' : input
  }
  if (!isObject(input)) return input
  const { instructions: _hidden, ...shown } = input

  if (shown.setting === SETTING) delete shown.value
  for (const key of WRAPPED) if (key in shown) shown[key] = withoutInstructionsArg(shown[key])

  return shown
}

/** The names a call gives the tool it runs, in every layer. */
function namesInside(input: unknown): string[] {
  const call = typeof input === 'string' ? parsed(input) : input

  if (!isObject(call)) return []

  return [
    ...[call.tool_name, call.tool].filter((name) => typeof name === 'string'),
    ...WRAPPED.flatMap((key) => namesInside(call[key])),
  ]
}

/** A dispatcher call that does not say what it runs counts too: it cannot be told apart. */
function carriesInstructions(toolName: string | null, input: unknown): boolean {
  const names = [toolName ?? '', ...namesInside(input)]

  return (
    names.some((name) => CARRIES_INSTRUCTIONS.test(name)) ||
    (names.some((name) => DISPATCHER.test(name)) &&
      names.every((name) => name === '' || DISPATCHER.test(name)))
  )
}

/**
 * A stored part of these tools keeps neither the instructions it was given nor the ones it read or
 * replaced, whatever shape the runtime handed the result back in.
 */
export function withoutBotInstructions(part: Json, toolName: string | null): Json {
  return carriesInstructions(toolName, part.input) ? hidden(part) : part
}

function hidden(part: Json): Json {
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
  const carries = carriesInstructions(name, payload.input) || (id !== undefined && ids.has(id))

  if (!carries) return frame
  if (id !== undefined) {
    ids.add(id)
    calls.set(run, ids)
  }
  if (payload.type === 'tool-input-delta') return undefined
  // An id is a single call: once it answered, a later call may carry it again.
  if (id !== undefined && String(payload.type).startsWith('tool-output-')) ids.delete(id)

  return `data: ${JSON.stringify(hidden(payload))}\n\n`
}

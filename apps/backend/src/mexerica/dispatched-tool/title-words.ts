// A runtime titles some calls with text the agent wrote: a shell with its command or its
// description, a sub-agent with its description, a search with its query, a file by its path.
type Fields = Record<string, unknown>

export const COMMAND_FIELDS = ['command', 'CommandLine', 'cmd']

const fieldsOf = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}

/** Whether `value` is the title, or a path whose last part is. */
const endsAs = (value: string, title: string) =>
  value === title || value.endsWith(`/${title}`) || value.endsWith(`\\${title}`)

/** The name the runtime itself gives the tool, which the agent does not write. */
function statedName(call: Fields) {
  const { toolName } = fieldsOf(fieldsOf(call._meta).claudeCode)
  const name = toolName ?? call.name

  return typeof name === 'string' && name ? name : undefined
}

/** The input without the tool's name, which Grok itself writes there when it calls an MCP tool. */
function writtenInput(rawInput: unknown): Fields {
  const { tool_name: toolName, ...input } = fieldsOf(rawInput)

  return input.variant === 'UseTool' ? input : { ...input, tool_name: toolName }
}

/** Whether the call is Claude Code's lookup of the tools it was given, by the name it states. */
export const isToolSearch = (call: object) => statedName(call as Fields) === 'ToolSearch'

/** Whether the call's title is its own text rather than the name of the tool it runs. */
export function titledByItsText(call: object): boolean {
  const { kind, rawInput, title, ...rest } = call as Fields
  const name = statedName(rest)

  if (typeof title !== 'string') return false
  if (name !== undefined) return name !== title && (name.startsWith('mcp__') || !/mcp/iu.test(name))
  const input = writtenInput(rawInput)

  return (
    (kind === 'execute' && COMMAND_FIELDS.some((field) => field in input)) ||
    Object.values(input).some((value) => typeof value === 'string' && endsAs(value, title))
  )
}

/** `title`, the call's in Claude Code's form, when it is the id of the MCP tool the call runs. */
export function mcpToolTitle(call: object, title: string): string | undefined {
  return title.startsWith('mcp__') && !titledByItsText(call) ? title : undefined
}

type Named = { mcpToolId?: string; rawInput?: unknown; acpCall?: { stated?: true } }

/**
 * Whether the update only puts a new title on a call already known, with its input, as another
 * tool. OpenCode ends a shell call this way, titled by text the agent wrote.
 */
export function onlyRetitles(
  update: Named,
  known: { mcpToolId?: string; input?: unknown } | undefined,
): boolean {
  return (
    update.mcpToolId !== undefined &&
    update.rawInput === undefined &&
    !update.acpCall?.stated &&
    known?.input !== undefined &&
    known.mcpToolId === undefined
  )
}

/**
 * The call's tool. `stated`: the runtime itself gave this MCP tool's name, so it was not read from
 * a title the agent can write.
 */
export function toolIdentity(
  mcpToolId: string | undefined,
  toolName: unknown,
): { tool?: string; stated?: true } {
  const native = typeof toolName === 'string' ? toolName : undefined
  // A Bash card title is its command, which can look like an MCP tool name.
  const tool = native === 'Bash' ? native : (mcpToolId ?? native)

  if (!tool) return {}

  return mcpToolId && mcpToolId === native ? { tool, stated: true } : { tool }
}

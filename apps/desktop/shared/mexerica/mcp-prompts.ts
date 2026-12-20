export const MAX_PROMPT_ARG_CHARS = 2000

export type McpPromptArgument = {
  name: string
  title?: string
  description?: string
  required: boolean
}

export type McpPromptDescriptor = {
  serverId: string
  serverName: string
  name: string
  title?: string
  description?: string
  arguments: McpPromptArgument[]
}

export type McpPromptWarning = {
  serverId: string
  serverName: string
  reason: string
}

export type McpPromptsResponse = {
  version: 1
  prompts: McpPromptDescriptor[]
  warnings: McpPromptWarning[]
}

export type ExpandedMcpPrompt = {
  version?: 1
  text: string
  description?: string
  omitted: number
  truncated: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStr = (value: unknown): value is string => typeof value === 'string'

export function parseMcpPromptsResponse(value: unknown): McpPromptsResponse | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.prompts)) return null
  const prompts: McpPromptDescriptor[] = []

  for (const item of value.prompts) {
    if (!isRecord(item) || !isStr(item.serverId) || !isStr(item.serverName) || !isStr(item.name)) {
      continue
    }
    const args: McpPromptArgument[] = []

    if (Array.isArray(item.arguments)) {
      for (const a of item.arguments) {
        if (!isRecord(a) || !isStr(a.name)) continue
        args.push({
          name: a.name,
          ...(isStr(a.title) ? { title: a.title } : {}),
          ...(isStr(a.description) ? { description: a.description } : {}),
          required: a.required === true,
        })
      }
    }
    prompts.push({
      serverId: item.serverId,
      serverName: item.serverName,
      name: item.name,
      ...(isStr(item.title) ? { title: item.title } : {}),
      ...(isStr(item.description) ? { description: item.description } : {}),
      arguments: args,
    })
  }
  const warnings: McpPromptWarning[] = Array.isArray(value.warnings)
    ? value.warnings
        .filter(
          (w): w is Record<string, unknown> =>
            isRecord(w) && isStr(w.serverId) && isStr(w.serverName) && isStr(w.reason),
        )
        .map((w) => ({
          serverId: w.serverId as string,
          serverName: w.serverName as string,
          reason: w.reason as string,
        }))
    : []

  return { version: 1, prompts, warnings }
}

export function parseExpandedPrompt(value: unknown): ExpandedMcpPrompt | null {
  if (!isRecord(value) || !isStr(value.text)) return null

  return {
    text: value.text,
    ...(isStr(value.description) ? { description: value.description } : {}),
    omitted: typeof value.omitted === 'number' ? value.omitted : 0,
    truncated: value.truncated === true,
  }
}

export function validatePromptArgs(
  prompt: McpPromptDescriptor,
  values: Record<string, string>,
):
  { ok: true; args: Record<string, string> } | { ok: false; missing: string[]; tooLong: string[] } {
  const missing: string[] = []
  const tooLong: string[] = []
  const args: Record<string, string> = {}

  for (const arg of prompt.arguments) {
    const val = values[arg.name] ?? ''

    if (arg.required && !val.trim()) missing.push(arg.name)
    if (Array.from(val).length > MAX_PROMPT_ARG_CHARS) tooLong.push(arg.name)
    if (val.length > 0) args[arg.name] = val
  }

  return missing.length > 0 || tooLong.length > 0
    ? { ok: false, missing, tooLong }
    : { ok: true, args }
}

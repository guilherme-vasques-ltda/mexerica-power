import { config } from '@/config'

// AI-SDK-adapted MCP tools delegate their card to the runtime's ACP call id.
// This is an ownership contract, not a match between concurrent invocations.
export const TOOL_PRESENTATION = 'ai.nuphos/toolPresentation'
export const TOOL_PRESENTATION_FRAME = 'nuphos-tool-presentation'

export function runtimeToolResult(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null
  const outer = value as Record<string, unknown>
  const result = outer.result && typeof outer.result === 'object' ? outer.result : outer
  const record = result as Record<string, unknown>
  const meta = record._meta as Record<string, unknown> | undefined

  return meta?.[TOOL_PRESENTATION] === 'runtime' ? record : null
}

export function runtimeToolOutput(result: Record<string, unknown>): unknown {
  if ('structuredContent' in result) return result.structuredContent
  const content: unknown[] = Array.isArray(result.content) ? result.content : []
  const text = content
    .flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const part = item as Record<string, unknown>

      return part.type === 'text' && typeof part.text === 'string' ? [part.text] : []
    })
    .join('\n')

  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

const CLARIFICATION_FIELDS = new Set([
  'label',
  'category',
  'question',
  'body',
  'options',
  'multiSelect',
  'askAgain',
])

export function isSimpleClarification(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false
  const args = input as Record<string, unknown>

  return (
    args.category === 'preference' &&
    Object.keys(args).every((field) => CLARIFICATION_FIELDS.has(field))
  )
}

export function shouldCheckPrivateClarification(tool: string | undefined, input: unknown): boolean {
  // Mexerica: a kept answer can also mean no card opens, so this waits for the result too.
  return (
    (config.mexericaReuseOpenClarifications || config.mexericaSavedAnswers) &&
    tool === 'request_user_decision' &&
    isSimpleClarification(input)
  )
}

export function isReusedClarification(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false
  const { requestId, reusedOpenQuestion } = result as Record<string, unknown>

  return typeof requestId === 'string' && requestId.length > 0 && reusedOpenQuestion === true
}

const TITLE_MAX = 120

/**
 * A call's title as one short line. Codex titles a shell call with its whole
 * command, which the call's input already carries, so every stored and
 * streamed command went out twice.
 */
export function oneLineTitle(title: string): string {
  const line = title.trimStart().split('\n', 1)[0] ?? ''

  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line
}

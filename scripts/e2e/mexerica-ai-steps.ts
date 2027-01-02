// Mexerica: what a message tells the simulated models (mexerica-ai-stub.ts, run-pi-provider.ts) to do.
export const GATEWAY_URL = 'https://gateway.ai.cloudflare.com/v1/e2e/e2e/compat'

export type Step = {
  text?: string
  tool?: string
  /** A string may hold `{{pattern}}`: the first group of that pattern in what the model was sent. */
  args?: unknown
  /** Prompt tokens, how many of them were cached, and output tokens. */
  usage?: [prompt: number, cached: number, output: number]
  /** Answers with this error instead, `times` times (always by default). */
  status?: number
  times?: number
  /** Waits before answering, or closes the connection halfway through the answer. */
  delayMs?: number
  cut?: boolean
  /** Writes the text word by word, this many ms apart. */
  slowMs?: number
}

/** The step that runs a tool of Mexerica's which Pi reaches through the dispatcher (lean-tools.ts). */
export const dispatched = (tool: string, args: Record<string, unknown>) => ({
  tool: 'mcp__nuphos_tools__nuphos_tool',
  args: { tool, arguments: args },
})

export const steps = (say: string, list: Step[]) =>
  `${say}\nE2E_STEPS${JSON.stringify(list)}E2E_END`

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part: { text?: string }) => part.text ?? '').join('\n')
      : ''

/** What the server writes to an agent that has to make a call, or an answer, once more. */
const GOES_BACK = /make that same call once more|answer that request again/u

const refused = new Map<string, number>()
/** What the model does when a message holds these words, for one a person would really write. */
const planned = Object.entries(
  JSON.parse(process.env.MEXERICA_E2E_ANSWERS ?? '{}') as Record<string, Step[]>,
)

/** What the model does next: one step per tool result since the person's last message. */
export function nextStep(
  messages: { role: string; content?: unknown }[],
  isResult: (message: { role: string; content?: unknown }) => boolean = ({ role }) =>
    role === 'tool',
): Step {
  // Pi hands an image a tool read over as a message of the person's.
  const fromTool = (m: { content?: unknown }) =>
    /^Attached image\(s\) from tool/u.test(textOf(m.content))
  const asked = messages.findLastIndex((m) => m.role === 'user' && !isResult(m) && !fromTool(m))
  // A new session gets earlier messages in the same one; the current one is after its own header.
  const saidIn = (message?: { content?: unknown }) =>
    textOf(message?.content).split('</nuphos_message_metadata>').at(-1)!
  const now = saidIn(messages[asked])
  // Told to go on after a crash, a model goes back to what the person had asked before.
  const said = GOES_BACK.test(now)
    ? (messages
        .slice(0, asked)
        .filter((m) => m.role === 'user')
        .map(saidIn)
        .findLast((text) => text.includes('E2E_STEPS')) ?? now)
    : now
  const list =
    /E2E_STEPS(\[.*\])E2E_END/su.exec(said)?.[1] ??
    JSON.stringify(planned.find(([words]) => said.includes(words))?.[1])

  if (!list) return { text: 'ok' }
  // A channel hands the message over inside a JSON string, so its quotes arrive escaped.
  const source = list.startsWith('[{\\') ? (JSON.parse(`"${list}"`) as string) : list
  const step = (JSON.parse(source) as Step[])[messages.slice(asked).filter(isResult).length]

  if (!step) return { text: 'ok' }
  if (step.status) {
    const key = `${String(messages.length)}:${list}`
    const seen = (refused.get(key) ?? 0) + 1

    refused.set(key, seen)
    if (seen > (step.times ?? Infinity)) return { ...step, status: undefined }
  }
  if (!step.args) return step
  const sent = messages.map(({ content }) => textOf(content)).join('\n')
  const found = (pattern: string) =>
    new RegExp(JSON.parse(`"${pattern}"`) as string, 'u').exec(sent)?.[1] ?? 'NOT-FOUND'
  // `{{#pattern}}` alone in a string is a number: a tool that takes one refuses its text.
  const filled = JSON.stringify(step.args)
    .replaceAll(/"\{\{#([^{}]+)\}\}"/gu, (_, pattern: string) => found(pattern))
    .replaceAll(/\{\{([^{}]+)\}\}/gu, (_, pattern: string) =>
      JSON.stringify(found(pattern)).slice(1, -1),
    )

  return { ...step, args: JSON.parse(filled) as unknown }
}

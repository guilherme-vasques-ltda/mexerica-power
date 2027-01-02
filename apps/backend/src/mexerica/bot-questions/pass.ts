export const MAX_PASSES = 3
export const MAX_WAITING = 20

export type BotPass = { passes: number; waiting: string[][]; chainId?: string }

export function nextPass(current: BotPass | undefined, sender: string, target: string) {
  const pass = current ?? { passes: 0, waiting: [] }
  const waiting = pass.waiting ?? []

  if (sender === target) return { pass, question: false }
  const replies = waiting.filter((stack) => stack.at(-1) === target)

  if (replies.length)
    return {
      pass: { ...pass, waiting: replies.map((stack) => stack.slice(0, -1)) },
      question: false,
    }
  if (pass.passes >= MAX_PASSES) return undefined

  return {
    pass: {
      ...pass,
      passes: pass.passes + 1,
      waiting: (waiting.length ? waiting : [[]]).map((stack) => [...stack, sender]),
    },
    question: true,
  }
}

export function mergePasses(passes: BotPass[]): BotPass | undefined {
  if (!passes.length) return undefined
  const waiting = new Map<string, string[]>()

  for (const pass of passes) {
    for (const stack of pass.waiting ?? []) {
      waiting.set(JSON.stringify(stack), stack)
      if (waiting.size === MAX_WAITING) break
    }
    if (waiting.size === MAX_WAITING) break
  }

  return {
    passes: Math.max(...passes.map((pass) => pass.passes)),
    waiting: [...waiting.values()],
  }
}

export function keptBotPass(metadata: { source?: string; botPass?: unknown }) {
  if (
    metadata.source !== 'agent.thread' ||
    !metadata.botPass ||
    typeof metadata.botPass !== 'object'
  )
    return {}
  const { passes, waiting, chainId } = metadata.botPass as Partial<BotPass>

  if (typeof passes !== 'number' || !Number.isInteger(passes) || passes < 0 || passes > MAX_PASSES)
    return {}
  if (
    waiting !== undefined &&
    (!Array.isArray(waiting) ||
      !waiting.every(
        (stack) => Array.isArray(stack) && stack.every((id) => typeof id === 'string'),
      ))
  )
    return {}

  return {
    botPass: {
      passes,
      waiting: (waiting ?? []).slice(0, MAX_WAITING),
      ...(typeof chainId === 'string' && /^[a-f0-9]{64}$/.test(chainId) ? { chainId } : {}),
    },
  }
}

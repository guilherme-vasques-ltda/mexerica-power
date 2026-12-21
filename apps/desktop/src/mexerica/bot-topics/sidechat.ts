// /sidechat in a Bot's own chat (MEP-1539): the task goes to a new topic of the Bot, never to the
// Bot itself. A model named in the task is looked up among the real connections' models; one it
// names twice, or one no connection offers, is asked for instead of guessed or swapped.

export type ModelChoice = {
  runtimeId: string
  modelId: string
  /** The model's own name, as the connection lists it. */
  name: string
  /** Where it runs, as the composer's picker names it. */
  place: string
}

export type SidechatModel =
  | { kind: 'default' }
  | { kind: 'resolved'; choice: ModelChoice }
  | { kind: 'ask'; reason: 'ambiguous' | 'unavailable'; candidates: ModelChoice[] }

const COMMAND = /^\s*\/sidechat(?=\s|$)/iu

/** The task after `/sidechat`, trimmed; null when the text is not the command. */
export function sidechatTask(text: string): string | null {
  return COMMAND.test(text) ? text.replace(COMMAND, '').trim() : null
}

// Model families people name in a task. One of them with no match among the connections is a
// model asked for that is not there: the person picks instead of getting another in silence.
const FAMILIES = new Set([
  'gpt',
  'o1',
  'o3',
  'o4',
  'claude',
  'opus',
  'sonnet',
  'haiku',
  'fable',
  'gemini',
  'grok',
  'llama',
  'mistral',
  'codestral',
  'qwen',
  'deepseek',
  'kimi',
  'glm',
  'minimax',
])

const words = (value: string) =>
  value
    .toLocaleLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** The ways a model may be written: its name and id, and either without a leading maker. */
function phrases(choice: ModelChoice): string[][] {
  const out: string[][] = []

  for (const source of [choice.name, choice.modelId.split('/').pop() ?? choice.modelId]) {
    const all = words(source)

    if (all.length > 0) out.push(all)
    // "Claude Opus 5.5" is also "Opus 5.5"; a bare "Opus" alone stays ambiguous by design.
    if (all.length > 2 && all.slice(1).some((word) => /\d/.test(word))) out.push(all.slice(1))
  }

  return out
}

const versionLike = (word: string | undefined) => word !== undefined && /\d/.test(word)

/**
 * How many words of the task the phrase covers where it appears whole, else 0. A phrase followed by
 * more of a version ("Opus 5" in "Opus 5.5") is a different model, not this one.
 */
function matchLength(said: readonly string[], phrase: readonly string[]): number {
  for (let at = 0; at + phrase.length <= said.length; at++) {
    if (
      phrase.every((word, index) => said[at + index] === word) &&
      !versionLike(said[at + phrase.length])
    )
      return phrase.length
  }

  return 0
}

/**
 * The model the task names among `choices`: the longest name written in it wins, so "Opus 5.5"
 * beats "Opus 5". The same model on two connections, or two models at that length, is ambiguous.
 */
export function resolveSidechatModel(task: string, choices: readonly ModelChoice[]): SidechatModel {
  const said = words(task)
  let best = 0
  let found: ModelChoice[] = []

  for (const choice of choices) {
    const length = Math.max(0, ...phrases(choice).map((phrase) => matchLength(said, phrase)))

    if (length === 0 || length < best) continue
    if (length > best) found = []
    best = length
    found.push(choice)
  }
  if (found.length === 1) return { kind: 'resolved', choice: found[0] }
  if (found.length > 1) return { kind: 'ask', reason: 'ambiguous', candidates: found }
  // Only a family named, as "Opus": its one model is it; several are asked for; none is missing.
  // A family with a version no connection lists ("Opus 9") is missing, never its nearest kin.
  const family = said.filter((word) => FAMILIES.has(word))

  if (family.length === 0) return { kind: 'default' }
  const versioned = said.some((word, index) => FAMILIES.has(word) && versionLike(said[index + 1]))
  const kin = choices.filter((choice) =>
    phrases(choice).some((phrase) => family.some((word) => phrase.includes(word))),
  )

  if (versioned)
    return { kind: 'ask', reason: 'unavailable', candidates: kin.length > 0 ? kin : [...choices] }
  if (kin.length === 1) return { kind: 'resolved', choice: kin[0] }
  if (kin.length > 1) return { kind: 'ask', reason: 'ambiguous', candidates: kin }

  return { kind: 'ask', reason: 'unavailable', candidates: [...choices] }
}

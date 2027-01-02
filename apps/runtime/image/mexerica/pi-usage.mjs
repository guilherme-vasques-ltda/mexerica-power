// Mexerica: what one turn spent in Pi, in the shape Codex and Claude Code report it. pi-acp reports
// only how full the context is; Pi writes the usage of every call it makes to the session's file,
// which only grows, so a turn is what the file gained since the turn started. That leaves out a
// reopened history and counts a summary once.
import { readFileSync, statSync } from 'node:fs'

/** Where the session's file ends now: zero for a session Pi has not written yet. */
export function piTurnStart(file) {
  return (file && statSync(file, { throwIfNoEntry: false })?.size) || 0
}

const entries = (bytes) =>
  bytes
    .toString('utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })

/** The model an entry names: a reply's own, or the one the conversation changed to. */
function modelOf(entry) {
  const { provider, model, modelId } = entry.message?.role === 'assistant' ? entry.message : entry
  const id = model ?? modelId
  return provider && id ? `${provider}/${id}` : undefined
}

function add(count, usage) {
  const { input = 0, output = 0, cacheRead = 0, cacheWrite = 0, reasoning } = usage
  count.inputTokens += input
  count.cachedInputTokens += cacheRead
  count.cachedWriteTokens += cacheWrite
  count.outputTokens += output
  count.totalTokens += input + output + cacheRead + cacheWrite
  if (reasoning) count.reasoningOutputTokens = (count.reasoningOutputTokens ?? 0) + reasoning
}

const empty = () => ({
  totalTokens: 0,
  inputTokens: 0,
  cachedInputTokens: 0,
  cachedWriteTokens: 0,
  outputTokens: 0,
})

/** The turn's `usage` and `_meta.quota`, or undefined when it made no call Pi has a count for. */
export function piTurnUsage(file, start, read = readFileSync) {
  if (!file) return undefined
  let bytes
  try {
    bytes = read(file)
  } catch {
    return undefined
  }
  // A summary names no model: it was written by the one the conversation was on.
  let model = entries(bytes.subarray(0, start)).map(modelOf).findLast(Boolean) ?? 'unknown'
  const total = empty()
  const models = new Map()
  for (const entry of entries(bytes.subarray(start))) {
    model = modelOf(entry) ?? model
    // A reply, a tool that called a model itself, a summary, or usage Pi recorded apart.
    const usage = entry.message?.usage ?? entry.usage
    if (!usage) continue
    if (!models.has(model)) models.set(model, empty())
    add(total, usage)
    add(models.get(model), usage)
  }
  if (!total.totalTokens) return undefined
  return {
    usage: {
      totalTokens: total.totalTokens,
      inputTokens: total.inputTokens,
      cachedReadTokens: total.cachedInputTokens,
      cachedWriteTokens: total.cachedWriteTokens,
      outputTokens: total.outputTokens,
      ...(total.reasoningOutputTokens ? { thoughtTokens: total.reasoningOutputTokens } : {}),
    },
    quota: {
      token_count: total,
      model_usage: [...models]
        .filter(([, count]) => count.totalTokens)
        .map(([name, token_count]) => ({ model: name, token_count })),
    },
  }
}

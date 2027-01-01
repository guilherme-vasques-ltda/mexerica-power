// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { completeSteps } from './context-budget'
import { isObject } from './context-budget-content'
import { normalize } from './notebooks/terms'

const collections = new Map([
  ['personal_notes_find', 'notes'],
  ['personal_tasks_list', 'tasks'],
  ['notebook_search', 'items'],
  ['bot_documents_list', 'documents'],
  ['memory_get', 'results'],
])

// A turn-local signal, never a cache. A different field, another audience,
// a new version or a partially read source can require another lookup.
function observations(name: string, content: unknown, limit: number) {
  const field = collections.get(name)

  if (!field || typeof content !== 'string' || content.length > 128 * 1024) return
  try {
    const data: unknown = JSON.parse(content)

    if (
      !isObject(data) ||
      data.ok === false ||
      data.error ||
      data.more ||
      data.hasMore ||
      data.nextCursor ||
      data.incomplete ||
      data.truncated ||
      data.partial ||
      data.nextPage ||
      data.teamExperience
    )
      return
    const items = data[field]

    if (!Array.isArray(items) || items.length > 20) return
    if (
      name === 'memory_get' &&
      (data.kind !== 'search' || data.ok !== true || items.length >= limit)
    )
      return
    // Listings are leads. A title is not proof that the requested detail is absent.
    if (name !== 'memory_get') return items.length === 0 ? [] : undefined
    const keys: string[] = []

    for (const row of items) {
      if (
        !isObject(row) ||
        row.stale ||
        row.reference ||
        row.validUntil ||
        row.expiresAt ||
        row.truncated ||
        row.partial ||
        row.incomplete ||
        !row.memoryId ||
        !row.updatedAt ||
        !row.text ||
        row.scope !== 'personal'
      )
        return

      const { matchedBy: _method, ...evidence } = row

      keys.push(JSON.stringify(evidence))
    }

    return keys
  } catch {
    return
  }
}

function oneDetail(question: string) {
  const q = normalize(question.trim())

  if (!q.endsWith('?') || q.indexOf('?') !== q.length - 1) return false
  if (
    /\b(?:compare|comparar|ambos|cada|tambem|empresa|regra|publicada|wiki|projeto|projetos|equipe)\b/u.test(
      q,
    ) ||
    /\b(?:time|bot|autorizacao|autoriza\w*|aprov\w*|excecao|politica|todos|todas)\b/u.test(q)
  )
    return false
  // A single interrogative clause, possibly preceded by background.
  const last = q.split(/[.!]\s+/u).at(-1) ?? ''

  return (
    /^(?:(?:em|de|por|para|a) )?(?:que|qual|quando|onde|quem|quant[oa]s?|como)\b/u.test(last) &&
    !/\b(?:e|ou|depois|ainda|mais|outro|outra)\b|[,;:]/u.test(last)
  )
}

// Reserve a response after repeated unsuccessful reads, only when the
// complete current turn is a private, read-only, single-detail lookup.
// Never remove a tool to which the model could bring a new lead.
export function exhaustedDetail(messages: unknown[], question: string, prefix: string) {
  if (messages.length < 7 || !oneDetail(question)) return 'keep'
  const start = messages.findLastIndex((m) => isObject(m) && m.role === 'user')

  if (start < 0 || messages.length - start > 25) return 'keep'
  const turn = messages.slice(start)
  const analysis = completeSteps(turn)

  if (!('steps' in analysis) || analysis.steps.length < 3) return 'keep'
  let next = 2
  let misses = 0
  const seen = new Set<string>()
  const empty = new Set<string>()

  for (const step of analysis.steps) {
    if (step[0]!.index !== next) return 'keep'
    const request = turn[next - 1]

    if (!isObject(request) || request.name || !Array.isArray(request.tool_calls)) return 'keep'
    let fresh = false

    for (const { name, message } of step) {
      if (message.isError || message.error || !name.startsWith(prefix)) return 'keep'
      const tool = name.slice(prefix.length)
      const call: unknown = request.tool_calls.find(
        (c: unknown) => isObject(c) && c.id === message.tool_call_id,
      )

      if (
        !isObject(call) ||
        !isObject(call.function) ||
        typeof call.function.arguments !== 'string'
      )
        return 'keep'
      let limit = 8

      try {
        const input: unknown = JSON.parse(call.function.arguments)

        if (!isObject(input) || typeof input.query !== 'string' || !input.query.trim())
          return 'keep'
        if (tool === 'memory_get') {
          if (input.scope !== 'personal' || input.memoryId || input.tags) return 'keep'
          if (input.limit !== undefined) {
            if (
              typeof input.limit !== 'number' ||
              !Number.isInteger(input.limit) ||
              input.limit < 1 ||
              input.limit > 20
            )
              return 'keep'
            limit = input.limit
          }
        }
      } catch {
        return 'keep'
      }
      const keys = observations(tool, message.content, limit)

      if (!keys) return 'keep'
      if (!keys.length) empty.add(tool)
      for (const k of keys) {
        if (!seen.has(k)) fresh = true
        seen.add(k)
      }
    }
    misses = fresh ? 0 : misses + 1
    next += 1 + step.length
  }

  if (next !== turn.length + 1 || !seen.size || misses < 2) return 'keep'
  // A single personal detail has already been checked against both alternate
  // records. Preserve named sources or instructions to continue looking.
  const q = normalize(question)
  const requested =
    /\b(?:consult\w*|busque|procure|verifique|pesquise|confira)\b/u.test(q) ||
    /\b(?:notas?|caderno|arquivos?|documentos?|agenda|tarefas?)\b/u.test(q) ||
    /\b(?:crm|contato\w*|pessoas?|diretorio)\b/u.test(q)

  if (empty.has('personal_notes_find') && empty.has('notebook_search') && !requested)
    return 'complete'

  return 'personal'
}

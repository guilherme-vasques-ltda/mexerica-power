import { redactSecrets } from '@/lib/secrets/scan'

import { completeViaMexericaAi } from '../berga/autopilot-gateway'
import { skipAutomaticRecall } from '../memory-guidance'

import { sensitiveText } from './evidence'
import { memoryModelOptions, selectMemoryModel } from './model-config'
import { searchMayLeave } from './query-source'
import { allows, preferences } from './settings'

import type { Owner } from './settings'

const system =
  'Select the smallest useful continuous phrase from this personal memory search. Copy the exact words and spelling without adding anything. Keep names and the subject. If nothing can be narrowed, output SKIP. Output only the phrase or SKIP.'

const protectedWords = new Set([
  'nao',
  'nunca',
  'sem',
  'exceto',
  'salvo',
  'somente',
  'apenas',
  'not',
  'never',
  'without',
  'except',
  'unless',
  'only',
  'no',
  'senha',
  'token',
  'chave',
  'password',
  'secret',
])

// A search about health, faith, politics or money stays on this server.
const intimateWords = new Set(
  'hiv aids exame exames doenca cancer gravidez gravida aborto depressao ansiedade terapia tratamento remedio remedios psiquiatra psicologo voto votei votar religiao divorcio banco cartao salario divida carteira disease pregnancy pregnant abortion depression anxiety therapy treatment medicine psychiatrist vote voted divorce salary debt wallet'.split(
    ' ',
  ),
)

const protectedTerms = (query: string) =>
  query
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/u)
    .some((word) => protectedWords.has(word) || intimateWords.has(word))

export function canNarrow(query: string) {
  return (
    query.length <= 140 &&
    /^[\p{L}\p{M} ]+\??$/u.test(query) &&
    query.split(/ +/u).length >= 4 &&
    // A wallet recovery phrase has at least 12 plain words.
    query.split(/ +/u).length < 12 &&
    !protectedTerms(query) &&
    !sensitiveText(query) &&
    !skipAutomaticRecall(query)
  )
}

export function narrowedPhrase(query: string, completion: string | null) {
  const selected = completion?.trim()
  const words = query.trim().replace(/\?$/u, '').split(/ +/u)

  if (!selected || selected === 'SKIP') return
  const part = selected.split(/ +/u)
  const offset = words.findIndex((_, i) => part.every((word, j) => words[i + j] === word))

  if (part.length < 2 || part.length >= words.length || offset < 0) return
  // A title or person can distinguish otherwise identical memories.
  if (words.some((word, i) => i > 0 && /^\p{Lu}/u.test(word) && !part.includes(word))) return

  return selected
}

const calls = new Set<string>()

/** One call for the whole turn, however long it runs. */
function claim(key: string) {
  if (calls.has(key)) return false
  if (calls.size >= 2048) calls.delete(calls.keys().next().value ?? '')
  calls.add(key)

  return true
}

export async function memoryQueryFallback(
  owner: Owner,
  conversationId: string,
  turnKey: string,
  query: string,
  allowed: () => Promise<boolean>,
  deps = {
    catalog: memoryModelOptions,
    saved: preferences,
    mayLeave: searchMayLeave,
    complete: completeViaMexericaAi,
  },
) {
  if (!canNarrow(query)) return
  const catalog = await deps.catalog(owner.userId)

  if (!catalog.length) return
  const prefs = await deps.saved(owner)
  const selection = selectMemoryModel(prefs.memoryModel, catalog)

  if (!selection || !allows(prefs, conversationId) || (await redactSecrets(query)).matches.length)
    return
  if (!(await deps.mayLeave(owner, conversationId, query))) return
  if (!(await allowed()) || !claim(JSON.stringify([owner, conversationId, turnKey]))) return
  const text = await deps.complete(owner, system, query, AbortSignal.timeout(2500), {
    routeId: selection.id,
    effort: selection.effort,
    // Reasoning counts here too: with less, Muse on Low often ends before it answers.
    maxTokens: 2048,
    zeroRetention: true,
    retry: { delaysMs: [] },
  })

  return narrowedPhrase(query, text)
}

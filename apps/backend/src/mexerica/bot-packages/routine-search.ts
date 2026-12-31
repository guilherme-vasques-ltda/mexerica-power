// A package routine runs with nobody watching and may hold a company's data, so what it sends out to
// search or to open a page is checked here. Only words the package itself brought may leave: they are
// public, and a company's name, document or amount is not among them.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { teams } from '@/lib/identity/shared'

import { loadRecipeCatalog, selectRecipes } from '../websearch/catalog'
import { createWebSearchEngine, WebSearchError } from '../websearch/engine'
import { groupRisk } from '../whatsapp/group-dlp'

import { readPackage } from './context'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { WebSearchEngine } from '../websearch/engine'
import type { InstalledPackage } from './model'

const TOKEN = /[\p{L}\d]+/gu
const JOINED_NUMBER = /(?<!\d)\d+[.,][\d.,]*\d/gu
const PUBLIC_NUMBER = /^(?:\d{1,3}|(?:19|20)\d{2})$/u
const MONEY = /[$€£]|\b(?:reais|brl|usd|mil|milhao|milhoes|bilhao|bilhoes)\b/u
const TURNS_KEPT = 200

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/[\p{M}\p{Cf}]/gu, '')
    .normalize('NFKC')
    .toLowerCase()
// A plural or the other gender of a word the package uses is that same word.
const tokens = (text: string) =>
  (plain(text).match(TOKEN) ?? []).map((token) =>
    /^\p{L}{5,}$/u.test(token) ? token.replace(/(?:[aeo]s?|s)$/u, '') : token,
  )
const numbers = (text: string) => plain(text).match(JOINED_NUMBER) ?? []

/** Pages each turn's own searches returned: their addresses are public already. */
const found = new Map<string, Set<string>>()

function remember(turn: string, urls: readonly string[]) {
  const seen = found.get(turn) ?? new Set()

  for (const url of urls) seen.add(url)
  found.delete(turn)
  found.set(turn, seen)
  if (found.size > TURNS_KEPT) found.delete(found.keys().next().value!)
}

export const packageWords = ({ skills }: Pick<InstalledPackage, 'skills'>): ReadonlySet<string> =>
  new Set(
    skills.flatMap((skill) =>
      skill.files.flatMap(({ text }) => [...tokens(text), ...numbers(text)]),
    ),
  )

/** Whether the text can leave the server. It never says what it found. */
export async function isPublicText(
  text: string,
  words: ReadonlySet<string>,
  teamName = '',
): Promise<boolean> {
  const sent = tokens(text)
  const company = tokens(teamName)

  if (MONEY.test(plain(text)) || (await groupRisk(text))) return false
  if (company.length > 1 && ` ${sent.join(' ')} `.includes(` ${company.join(' ')} `)) return false

  return (
    sent.every((token) => words.has(token) || PUBLIC_NUMBER.test(token)) &&
    numbers(text).every((number) => words.has(number))
  )
}

function addressText(url: string): string | null {
  try {
    const { username, password, pathname, search, hash } = new URL(url)

    return username || password ? null : decodeURIComponent(pathname + search + hash)
  } catch {
    return null
  }
}

const refused = () =>
  new WebSearchError(
    'private_data_refused',
    'Nothing was sent. Leave out company and personal names, CPF, CNPJ, amounts, passwords and keys. Try again with general terms only, such as the tax, the rule or the agency.',
  )

export function guardRoutineSearch(
  engine: WebSearchEngine,
  read: () => Promise<{ words: ReadonlySet<string>; teamName?: string }>,
): WebSearchEngine {
  let known: ReturnType<typeof read> | undefined
  const check = async (text: string | null) => {
    known ??= read()
    const { words, teamName } = await known

    if (text === null || !(await isPublicText(text, words, teamName))) throw refused()
  }

  return {
    async search(input, scope) {
      await check(input.query)
      const result = await engine.search(input, scope)

      if (scope.turnKey)
        remember(
          scope.turnKey,
          result.items.map((item) => item.url),
        )

      return result
    },
    async fetchPage(input, scope) {
      if (!scope.turnKey || !found.get(scope.turnKey)?.has(input.url))
        await check(addressText(input.url))

      return engine.fetchPage(input, scope)
    },
    searchSocial: () => Promise.reject(refused()),
  }
}

export const routineSearchEngine = (ctx: PreviewToolContext): WebSearchEngine =>
  guardRoutineSearch(createWebSearchEngine(), async () => {
    const [context, team] = await Promise.all([
      readPackage(ctx.sessionId, ctx.teamId),
      ctx.teamId
        ? teams().findOne({ _id: new ObjectId(ctx.teamId) }, { projection: { name: 1 } })
        : null,
    ])

    return {
      words: context ? packageWords(context.installed) : new Set(),
      teamName: team?.name,
    }
  })

/** The web tools a routine can really use: a search needs a service that is on for this server. */
export function routineWebTools(settings = config.mexericaWebsearch): string[] {
  if (!settings.enabled) return []
  const { enabledRecipes, paidFallback, keys } = settings
  const searches = selectRecipes(loadRecipeCatalog(), {
    kind: 'search',
    enabledRecipes,
    paidFallback,
  }).some(({ secretRef }) => !secretRef?.required || keys[secretRef.provider])

  return searches ? ['web_search', 'web_fetch'] : ['web_fetch']
}

/** What a routine is told of the web, so its summary never passes for a search it did not make. */
export function routineWebNote(available = routineWebTools()): string {
  if (available.includes('web_search'))
    return 'You may also search the public web, with general terms only: never a company or personal name, CPF, CNPJ, amount, password or key.'
  const read = available.length
    ? 'Web search is off in this run; you can only open public pages whose address you already have.'
    : 'This run has no internet access: only the package references.'

  return `${read} If the task asks for recent changes, rules or anything else from the internet, say so near the start of the result, in one plain sentence and in the language of the result: this run did not search the internet, recent changes may be missing, and the official sources need checking.`
}

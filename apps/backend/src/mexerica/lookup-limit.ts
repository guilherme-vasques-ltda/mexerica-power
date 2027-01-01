// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { documentOnly } from './automatic-context-sources'
import { normalize } from './notebooks/terms'

// A per-turn restriction can only remove a read. Existing tools retain all
// audience, membership, source, consent and freshness checks.
const reads = new Map([
  ['personal_notes_find', 'notes'],
  ['personal_people_find', 'people'],
  ['personal_tasks_list', 'tasks'],
  ['wiki_search', 'wiki'],
  ['wiki_read', 'wiki'],
  ['project_wiki_search', 'wiki'],
  ['notebook_search', 'notebook'],
  ['memory_get', 'memory'],
  ['memory_search', 'memory'],
  ['team_directory', 'directory'],
  ['list_tasks', 'tasks'],
  ['bot_documents_list', 'documents'],
  ['bot_documents_read', 'documents'],
])
const areas = new Map([
  ['notas', 'notes'],
  ['notes', 'notes'],
  ['wiki', 'wiki'],
  ['memoria', 'memory'],
  ['memorias', 'memory'],
  ['memory', 'memory'],
  ['memories', 'memory'],
  ['crm', 'people'],
  ['pessoas', 'people'],
  ['contatos', 'people'],
  ['people', 'people'],
  ['caderno', 'notebook'],
  ['tarefas', 'tasks'],
  ['tasks', 'tasks'],
  ['diretorio', 'directory'],
])

const qualifiers = new Set(
  'em no na nas nos a as o os pelo pela pelos pelas in the my minha minhas'.split(' '),
)

function sourceName(text?: string) {
  if (!text) return
  const words = text.split(' ')
  let skip = 0

  while (skip < 3 && qualifiers.has(words[skip] ?? '')) skip++

  return words.slice(skip).join(' ')
}

export function lookupLimit(input: string) {
  const q = normalize(input)
    .trim()
    .replace(/\r?\n+/gu, ', ')
    .replace(/\s+/gu, ' ')
    .replace(/([,!?;])(?=\S)/gu, '$1 ')

  if (documentOnly(q.replace(/^por favor,? /u, ''))) return 'supplied'
  if (
    /^(?:nao (?:busque|pesquise|procure) nada|sem (?:usar )?ferramentas|no tools)\b/u.test(q) ||
    /(?:^|[,.!?;] )sem (?:usar |consultar )?(?:ferramentas|fontes)(?=$|[,.!?;:])/u.test(q)
  )
    return 'none'
  if (/\b(?:nao|not|don't) (?:use |consulte )?(?:so|apenas|somente|exclusivamente|only)\b/u.test(q))
    return
  const direct = q.replace(
    /\b(?:usando|consultando|using) (?=(?:apenas|somente|exclusivamente|so|only) )/gu,
    ', ',
  )
  const match =
    /(?:^|[,.!?;] )(?:use |consulte |busque |procure )?(?:apenas|somente|exclusivamente|so|only) (.+)/u.exec(
      direct,
    )
  const target = sourceName(match?.[1])

  if (!target) return
  const team = /^(?:memorias? (?:da equipe|do time|compartilhad[ao]s?)|team memor(?:y|ies))\b/u
  const personal = /^(?:memorias? (?:pessoal|pessoais)|personal memor(?:y|ies))\b/u
  const source =
    team.exec(target)?.[0] ?? personal.exec(target)?.[0] ?? /^([a-z]+)\b/u.exec(target)?.[1]

  if (!source) return
  const limit = team.test(source) ? 'team' : personal.test(source) ? 'personal' : areas.get(source)

  if (!limit) return
  // A list of sources or an instruction with several steps is not exclusive.
  const rest = target.slice(source.length)

  if (/^(?: e | ou | and | or | ?[+&/])/u.test(rest)) return
  if (/^[.!?;] (?:use |consulte |busque |procure |search |check )/u.test(rest)) return
  if (
    /^[,;]/u.test(rest) &&
    rest.split(/[^a-z]+/u).some((token) => areas.has(token) && areas.get(token) !== limit)
  )
    return
  if (/\b(?:depois|em seguida|then|tambem)\b/u.test(q)) return

  return limit
}

export function outsideLookupLimit(limit: string | undefined, name: string, scope?: unknown) {
  const area = reads.get(name)

  if (area === 'memory' && (limit === 'team' || limit === 'personal'))
    return name !== 'memory_get' || scope !== limit

  return Boolean(limit && area && area !== limit)
}

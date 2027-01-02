// Each source of ⌘K asks the same place its own page does, so it finds only what the person can
// already open there. `null` is a source this server or this person does not have.
import { api, parseAtlasError } from '../../../api'
import { relativeTimeFromNow } from '../../../components/agent/panel/textUtils'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { hiddenAreas } from '../../areas/visibility'
import { driveEnabled, searchDocuments } from '../../drive/client'
import {
  denied,
  notesCapabilityQuery,
  notesScope,
  notesSearchQuery,
} from '../../personal-notes/client'
import { request } from '../../projects/client'

import { SOURCE_LIMIT } from './types'

import type { ProjectFilesFound } from '../../../../shared/mexerica/project-files'
import type { SkillScope } from '../../../api'
import type { SourceFound, SourceItem, SourceKey } from './types'

type Who = { teamId: string; userId: string }
type Search = (who: Who, query: string) => Promise<SourceFound | null>

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const wordsOf = (text: string) => plain(text).split(/\s+/u).filter(Boolean)
const scopeLabel = (scope: SkillScope) => (scope === 'personal' ? t('Personal') : t('Team'))

/** A list held whole: every match is counted, the first ones are shown. */
const cut = (items: SourceItem[], unseen: string[] = []): SourceFound => ({
  items: items.slice(0, SOURCE_LIMIT),
  count: items.length,
  more: false,
  unseen,
})

const missing = (error: unknown) => (error as { status?: unknown } | null)?.status === 404

async function drive({ teamId, userId }: Who, query: string, wiki: boolean) {
  const on = await queryClient.fetchQuery({
    queryKey: ['user', userId, 'mexerica-drive-enabled'],
    queryFn: driveEnabled,
    staleTime: 300_000,
  })

  if (!on) return null
  const found = await searchDocuments(teamId, wiki, query)

  return {
    items: found.items.map((item) => ({
      key: item.id,
      title: item.title || t('Untitled'),
      preview: item.folder || undefined,
      meta: relativeTimeFromNow(item.updatedAt),
      target: { kind: wiki ? ('wiki' as const) : ('documents' as const), id: item.id },
    })),
    count: found.total,
    more: false,
    unseen: found.unread
      ? [t('Wiki pages searched only by title: {count}', { count: found.unread })]
      : [],
  }
}

/** A word of the query the memory's own text has, else its longest one. */
function wordIn(text: string, query: string) {
  const has = text.toLowerCase()
  const longest = (words: string[]) => words.toSorted((a, b) => b.length - a.length)

  return (
    longest(query.split(/\s+/u)).find((word) => word && has.includes(word.toLowerCase())) ??
    longest(text.match(/[\p{L}\p{N}]+/gu) ?? [])[0] ??
    ''
  )
}

async function memories({ teamId }: Who, query: string): Promise<SourceFound | null> {
  const reply = await window.api.mexericaSearchMemories(teamId, query)

  if (!reply.ok) throw Object.assign(new Error(reply.message), { status: reply.status })
  const { items, hasMore } = reply.value

  return {
    items: items.map((item) => ({
      key: item.id,
      title: item.title || item.snippet,
      preview: item.title ? item.snippet : undefined,
      meta: scopeLabel(item.scope),
      target: { kind: 'memories', scope: item.scope, word: wordIn(item.snippet, query) },
    })),
    count: items.length,
    more: hasMore,
    unseen: [],
  }
}

const manifest = ({ teamId, userId }: Who, scope: SkillScope) =>
  queryClient.fetchQuery({
    queryKey: ['user', userId, 'mexerica-search-skills', teamId, scope],
    queryFn: () => api.teamSkillsGetManifest(teamId, scope),
    staleTime: 30_000,
    retry: false,
  })

async function skills(who: Who, query: string): Promise<SourceFound | null> {
  const words = wordsOf(query)
  const scopes = ['team', 'personal'] as const
  let lists

  try {
    lists = await Promise.all(scopes.map((scope) => manifest(who, scope)))
  } catch (error) {
    if (parseAtlasError(error).code === 'skills_store_unconfigured') return null
    throw error
  }

  return cut(
    lists.flatMap((list, at) =>
      list.skills
        .filter((skill) => {
          const text = plain(`${skill.name} ${skill.description ?? ''}`)

          return words.every((word) => text.includes(word))
        })
        .map((skill) => ({
          key: `${scopes[at]}:${skill.name}`,
          title: skill.name,
          preview: skill.description || undefined,
          meta: scopeLabel(scopes[at]),
          target: { kind: 'skills' as const, scope: scopes[at], name: skill.name },
        })),
    ),
  )
}

async function notes({ teamId, userId }: Who, query: string): Promise<SourceFound | null> {
  if (hiddenAreas(userId).has('notes')) return null
  const scope = notesScope(teamId, userId)

  try {
    if (!(await notesCapabilityQuery(scope).queryFn())) return null
    const found = await notesSearchQuery(scope, query).queryFn()

    return cut(
      found
        .filter((note) => !note.archived)
        .map((note) => ({
          key: note.id,
          title: note.title || t('Untitled note'),
          preview: note.preview || undefined,
          meta: relativeTimeFromNow(note.updatedAt),
          target: { kind: 'notes' as const, id: note.id },
        })),
    )
  } catch (error) {
    if (denied(error)) return null
    throw error
  }
}

const NAMED_PROJECTS = 3

async function files({ teamId }: Who, query: string): Promise<SourceFound | null> {
  const found = (await request(teamId, { kind: 'searchFiles', query })) as ProjectFilesFound
  const unseen: string[] = []

  if (found.partial) unseen.push(t('Some project files were not searched.'))
  if (found.away.length) {
    const named = found.away.slice(0, NAMED_PROJECTS).join(', ')
    const rest = found.away.length - NAMED_PROJECTS

    unseen.push(
      t('Not on this computer, so not searched: {projects}', {
        projects: rest > 0 ? `${named} ${t('+{count} more', { count: rest })}` : named,
      }),
    )
  }

  return {
    items: found.hits.map((hit) => ({
      key: `${hit.projectId}:${hit.path}`,
      title: hit.path.slice(hit.path.lastIndexOf('/') + 1),
      preview: hit.line ? `${hit.path}:${String(hit.line)} · ${hit.text ?? ''}` : hit.path,
      meta: hit.project,
      target: { kind: 'files', projectId: hit.projectId, path: hit.path },
    })),
    count: found.hits.length,
    more: found.more,
    unseen,
  }
}

const SEARCHES: Record<SourceKey, Search> = {
  documents: (who, query) => drive(who, query, false),
  wiki: (who, query) => drive(who, query, true),
  files,
  memories,
  skills,
  notes,
}

/** Past this a source counts as not answering, and the others are not held by it. */
export const SOURCE_TIMEOUT_MS = 10_000

export async function searchSource(
  key: SourceKey,
  who: Who,
  query: string,
  timeoutMs = SOURCE_TIMEOUT_MS,
): Promise<SourceFound | null> {
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      SEARCHES[key](who, query),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('The source took too long')), timeoutMs)
      }),
    ])
  } catch (error) {
    // An older server without the route: the source is not offered, as before it existed.
    if (missing(error)) return null
    throw error
  } finally {
    clearTimeout(timer)
  }
}

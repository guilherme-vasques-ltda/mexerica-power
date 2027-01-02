// Where a project's Wiki book lives under the Projects area:
// /teams/<team>/projects/<project>/book, .../book/<page-id>, .../book/<page-id>/<part-id>,
// .../book/_map, .../_changes, .../_notes.
import { openInApp } from '../../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes'

import type { ServerProject } from '../../projects/contract'

const PROJECT_ID = /^[a-f0-9-]{36}$/u
const PAGE_ID = /^[a-z0-9][a-z0-9-]{0,79}$/u

export type WikiView = 'home' | 'map' | 'changes' | 'notes'

export type WikiPlace =
  | { projectId: string; view: WikiView }
  | { projectId: string; view: 'page'; pageId: string; partId?: string }

const RESERVED: Record<string, WikiView> = { _map: 'map', _changes: 'changes', _notes: 'notes' }

/** The book place an address under Projects names, or null when it names something else. */
export function wikiPlaceOf(filter: string | undefined): WikiPlace | null {
  const parts = (filter ?? '').split('/')
  const [projectId, book, detail, part] = parts

  if (book !== 'book' || parts.length > 4 || !projectId || !PROJECT_ID.test(projectId)) return null
  if (!detail) return { projectId, view: 'home' }
  if (detail in RESERVED) return part ? null : { projectId, view: RESERVED[detail] }
  if (!PAGE_ID.test(detail) || (part && !PAGE_ID.test(part))) return null

  return { projectId, view: 'page', pageId: detail, ...(part ? { partId: part } : {}) }
}

export function wikiFilter(projectId: string, place: string): string {
  if (place === 'home') return `${projectId}/book`
  if (place === 'map') return `${projectId}/book/_map`
  if (place === 'changes') return `${projectId}/book/_changes`
  if (place === 'notes') return `${projectId}/book/_notes`

  return `${projectId}/book/${place}`
}

const hrefOf = (teamId: string, filter: string) =>
  pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.projects', { filter }))
    .href

/** Opens the book, at its start or on one page, in the focused pane and in the history. */
export function openProjectWiki(teamId: string, projectId: string, pageId?: string) {
  const safe = pageId && PAGE_ID.test(pageId) ? pageId : undefined
  const filter = wikiFilter(projectId, safe ?? 'home')

  openInApp(hrefOf(teamId, filter))
}

/** Opens one book place (a page or a fixed view) in the focused pane and in the history. */
export function openWikiPlace(teamId: string, projectId: string, place: string) {
  openInApp(hrefOf(teamId, wikiFilter(projectId, place)))
}

/** The app address of one Wiki page, for links in the text and copies. */
export function wikiPageHref(
  teamId: string,
  projectId: string,
  pageId: string,
  partId?: string,
): string {
  const page = `/teams/${encodeURIComponent(teamId)}/projects/${encodeURIComponent(projectId)}/book/${encodeURIComponent(pageId)}`

  return partId ? `${page}/${encodeURIComponent(partId)}` : page
}

/** The page id a Wiki link points at, when the link is one of this project's pages. */
export function wikiPageOfHref(
  href: string,
  teamId: string,
  projectId: string,
): string | undefined {
  const expected = `/teams/${encodeURIComponent(teamId)}/projects/${encodeURIComponent(projectId)}/book/`
  const path = href.split(/[?#]/)[0] ?? ''

  if (!path.startsWith(expected)) return undefined
  const id = path.slice(expected.length)

  return id !== '_map' && id !== '_changes' && id !== '_notes' && PAGE_ID.test(id) ? id : undefined
}

/** The file or folder on GitHub, on the branch the project follows. */
export function fileUrl(project: Pick<ServerProject, 'repos'>, repo: string, path = ''): string {
  const branch = project.repos.find(({ fullName }) => fullName === repo)?.branch ?? 'HEAD'
  const place = [...branch.split('/'), ...path.split('/').filter(Boolean)]

  return `https://github.com/${repo}/blob/${place.map(encodeURIComponent).join('/')}`
}

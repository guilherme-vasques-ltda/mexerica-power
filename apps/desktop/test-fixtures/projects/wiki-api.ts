import { estado, updatedAt } from './wiki-common'
import { detailedVersion, notes, versionItems } from './wiki-history'
import { initialDoc } from './wiki-states'

import type { WikiBlock } from '../../shared/mexerica/project-wiki.ts'
import type { ProjectResponse } from '../../src/mexerica/projects/contract'

let current = initialDoc()

const runtimeInstances = [
  {
    id: 'r-demo',
    provider: 'claude-code',
    label: 'Claude Code in Notebook',
    kind: 'local',
    status: 'active',
    createdAt: updatedAt,
    local: {
      ownerUserId: 'ana',
      deviceId: 'notebook',
      deviceLabel: 'Notebook',
      signedIn: true,
    },
  },
  {
    id: 'r-codex',
    provider: 'codex',
    label: 'Codex in Notebook',
    kind: 'local',
    status: 'active',
    createdAt: updatedAt,
    local: {
      ownerUserId: 'ana',
      deviceId: 'notebook',
      deviceLabel: 'Notebook',
      signedIn: true,
    },
  },
  {
    id: 'r-office',
    provider: 'codex',
    label: 'Codex in Escritório',
    kind: 'local',
    status: 'active',
    createdAt: updatedAt,
    local: {
      ownerUserId: 'ana',
      deviceId: 'office',
      deviceLabel: 'Escritório',
      signedIn: true,
    },
  },
]

const projectResponse = (value: unknown): ProjectResponse => ({ ok: true, value })

export const api = {
  atlasListRuntimeInstances: async () => runtimeInstances,
  appOpenExternal: async () => {},
  mexericaProjects: async (
    _team: string,
    op: { kind: string; [key: string]: unknown },
  ): Promise<ProjectResponse> => {
    if (op.kind === 'capabilities')
      return projectResponse({ projects: 1, projectsArea: 1, projectWikiPages: 1, projectNotes: 1 })
    if (op.kind === 'wiki') {
      if (estado === 'carregando') return new Promise<ProjectResponse>(() => {})
      if (estado === 'semacesso')
        return { ok: false, status: 403, message: 'Forbidden', code: 'project_wiki_not_permitted' }

      return projectResponse(current)
    }
    if (op.kind === 'wikiVersions')
      return projectResponse({ revision: current.revision, items: versionItems })
    if (op.kind === 'wikiVersion') return projectResponse(detailedVersion(Number(op.revision)))
    if (op.kind === 'notes') return projectResponse({ items: notes })
    if (op.kind === 'saveWikiSettings') {
      current = { ...current, auto: { ...current.auto, ...(op.settings as object) } }

      return projectResponse(current)
    }
    if (op.kind === 'refreshWiki')
      return projectResponse({ queued: true, revision: current.revision })
    if (op.kind === 'patchWikiBlock') {
      const blockId = String(op.blockId)
      const exist = current.blocks.find((item) => item.id === blockId)

      if (!exist)
        return {
          ok: false,
          status: 404,
          message: 'Not found',
          code: 'project_wiki_block_not_found',
        }
      const next: WikiBlock = {
        id: exist.id,
        page: exist.page,
        ...(exist.heading ? { heading: exist.heading } : {}),
        text: String(op.text),
        by: 'ana',
        sources: exist.sources,
      }

      current = {
        ...current,
        revision: current.revision + 1,
        blocks: current.blocks.map((item) => (item.id === blockId ? next : item)),
      }

      return projectResponse({ revision: current.revision, block: next })
    }
    if (op.kind === 'answerWikiSuggestion') {
      const blockId = String(op.blockId)
      const exist = current.blocks.find((item) => item.id === blockId)

      if (!exist)
        return {
          ok: false,
          status: 404,
          message: 'Not found',
          code: 'project_wiki_block_not_found',
        }
      const next: WikiBlock = {
        id: exist.id,
        page: exist.page,
        ...(exist.heading ? { heading: exist.heading } : {}),
        text: op.suggestion === 'accept' ? (exist.outdated?.suggestion ?? exist.text) : exist.text,
        by: exist.by,
        sources: exist.sources,
      }

      current = {
        ...current,
        revision: current.revision + 1,
        blocks: current.blocks.map((item) => (item.id === blockId ? next : item)),
      }

      return projectResponse({ revision: current.revision, block: next })
    }
    if (op.kind === 'undoWikiVersion') {
      const revision = current.revision + 1

      current = { ...current, revision }

      return projectResponse({
        ...current,
        undo: { revision, undone: [], notUndone: [] },
      })
    }

    return projectResponse({})
  },
}

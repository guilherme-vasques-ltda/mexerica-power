// The project Wiki as the app calls it: operations main turns into the Wiki routes.
// Unknown fields are ignored and a broken answer becomes a refusal in words.
import { ProjectBridgeError, projectRequest as request } from '../project-bridge.ts'

import {
  parseWikiBlockAnswer,
  parseWikiUndo,
  parseWikiVersion,
  parseWikiVersions,
} from './parse-versions.ts'
import { parseWikiAnswer } from './parse.ts'

import type {
  WikiAnswer,
  WikiBlock,
  WikiBlockAnswer,
  WikiSettingsInput,
  WikiUndoAnswer,
  WikiVersionSummary,
  WikiVersions,
} from '../../../../shared/mexerica/project-wiki.ts'

const broken = () => new ProjectBridgeError('Unexpected Wiki answer', 0)

function answer(value: unknown): WikiAnswer {
  const parsed = parseWikiAnswer(value)

  if (!parsed) throw broken()

  return parsed
}

function blockAnswer(value: unknown): WikiBlockAnswer {
  const parsed = parseWikiBlockAnswer(value)

  if (!parsed) throw broken()

  return parsed
}

export async function readWiki(teamId: string, projectId: string): Promise<WikiAnswer> {
  return answer(await request(teamId, { kind: 'wiki', projectId }))
}

export async function saveWikiSettings(
  teamId: string,
  projectId: string,
  settings: WikiSettingsInput,
): Promise<WikiAnswer> {
  return answer(await request(teamId, { kind: 'saveWikiSettings', projectId, settings }))
}

export async function refreshWiki(teamId: string, projectId: string): Promise<void> {
  const value = (await request(teamId, { kind: 'refreshWiki', projectId })) as {
    queued?: unknown
  } | null

  if (value?.queued !== true) throw broken()
}

export async function patchWikiBlock(
  teamId: string,
  projectId: string,
  blockId: string,
  expectedRevision: number,
  text: string,
): Promise<WikiBlockAnswer> {
  return blockAnswer(
    await request(teamId, {
      kind: 'patchWikiBlock',
      projectId,
      blockId,
      expectedRevision,
      text,
    }),
  )
}

export async function answerWikiSuggestion(
  teamId: string,
  projectId: string,
  block: Pick<WikiBlock, 'id'>,
  expectedRevision: number,
  suggestion: 'accept' | 'dismiss',
): Promise<WikiBlockAnswer> {
  return blockAnswer(
    await request(teamId, {
      kind: 'answerWikiSuggestion',
      projectId,
      blockId: block.id,
      expectedRevision,
      suggestion,
    }),
  )
}

export async function listWikiVersions(teamId: string, projectId: string): Promise<WikiVersions> {
  const parsed = parseWikiVersions(await request(teamId, { kind: 'wikiVersions', projectId }))

  if (!parsed) throw broken()

  return parsed
}

export async function readWikiVersion(
  teamId: string,
  projectId: string,
  revision: number,
): Promise<WikiVersionSummary> {
  const parsed = parseWikiVersion(
    await request(teamId, { kind: 'wikiVersion', projectId, revision }),
  )

  if (!parsed) throw broken()

  return parsed
}

export async function undoWikiVersion(
  teamId: string,
  projectId: string,
  revision: number,
  expectedRevision: number,
): Promise<WikiUndoAnswer> {
  const parsed = parseWikiUndo(
    await request(teamId, {
      kind: 'undoWikiVersion',
      projectId,
      revision,
      expectedRevision,
    }),
  )

  if (!parsed) throw broken()

  return parsed
}

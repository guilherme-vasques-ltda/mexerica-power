// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { sensitive } from './sources.ts'

import type { MemoryProject, ProjectCommand } from '../../src/mexerica/project-memory/contract.ts'

export function projectSettings(draft: MemoryProject, previous?: MemoryProject): MemoryProject {
  const { folders, enabled, wikiId, personalId } = draft
  const name = draft.name.trim()
  const note = draft.note.trim()

  if (
    !name ||
    name.length > 80 ||
    note.length > 800 ||
    sensitive(note) ||
    sensitive(name) ||
    /[\p{Cc}\p{Cf}]/u.test(name) ||
    /\p{Cf}/u.test(note) ||
    typeof enabled !== 'boolean' ||
    (draft.sharedId !== undefined &&
      (typeof draft.sharedId !== 'string' || !/^[a-f0-9]{24}$/.test(draft.sharedId))) ||
    ![wikiId, personalId].every((id) => typeof id === 'string' && /^[\w-]{0,128}$/.test(id)) ||
    !Array.isArray(folders) ||
    !folders.length ||
    folders.length > 8 ||
    new Set(folders).size !== folders.length
  )
    throw new Error('Invalid project')
  const decisions = (draft.decisions ?? []).map(({ sessionId, messageId, text }) => {
    const original = previous?.decisions?.find(
      (d) => d.sessionId === sessionId && d.messageId === messageId,
    )

    if (!original || !text.trim() || text.length > 500 || sensitive(text))
      throw new Error('Invalid decision')

    return { ...original, text: text.trim() }
  })

  if (decisions.length > 24) throw new Error('Too many decisions')

  return {
    decisions,
    id: previous?.id ?? randomUUID(),
    revision: randomUUID(),
    name,
    note,
    enabled,
    wikiId,
    personalId,
    ...(draft.sharedId ? { sharedId: draft.sharedId } : {}),
    folders,
  }
}
export function remember(
  project: MemoryProject,
  cmd: Extract<ProjectCommand, { kind: 'remember' }>,
) {
  const { sessionId, messageId } = cmd
  const text = cmd.text.trim()

  if (
    !text ||
    text.length > 500 ||
    ![sessionId, messageId].every(
      (value) => typeof value === 'string' && value.length > 0 && value.length < 256,
    )
  )
    throw new Error('Invalid decision')
  if (sensitive(text)) return false
  const rest = (project.decisions ?? []).filter(
    (d) => d.text !== text && (d.sessionId !== sessionId || d.messageId !== messageId),
  )

  if (rest.length >= 24) throw new Error('Too many decisions')
  project.decisions = [{ sessionId, messageId, text, observedAt: Date.now() }, ...rest]
  project.revision = randomUUID()

  return true
}

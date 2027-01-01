// What a project says besides its code: notes and decisions, deliverable titles and finished Works.
// Each one is a source of its own, so a page knows which of them it was written from.
import { conversationAccess } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { getTeamMembers } from '@/lib/identity/teams'
import { entries } from '@/mexerica/notebooks/store'
import { redactReportText } from '@/mexerica/redaction'
import { covers } from '@/mexerica/wiki-source'

import { canEditProject } from '../access'
import { deliverables } from '../deliverables/store'
import { noteTarget } from '../notes'

import { sourceKey } from './schema'

import type { ProjectDoc } from '../schema'
import type { WikiSource } from './schema'
import type { AgentConversation } from '@/lib/agent/db/shared'

export type WikiItem = { key: string; source: WikiSource; at: Date; text: string }

const ITEM_CHARS = 2_000

const item = (source: WikiSource, at: Date, data: Record<string, unknown>): WikiItem => ({
  key: sourceKey(source),
  source,
  at,
  text: JSON.stringify({ id: sourceKey(source), ...data }),
})
const clean = (text: string) => redactReportText(text).slice(0, ITEM_CHARS)

/** The project's own words: its name and the instructions the team wrote. */
export const projectBrief = (project: ProjectDoc) =>
  [
    `Project: ${redactReportText(project.name)}`,
    ...(project.instructions.trim()
      ? [`Instructions the team wrote for it:\n${redactReportText(project.instructions)}`]
      : []),
  ].join('\n')

/** Oldest change first. A note counts only while its last editor may edit the project. */
export async function projectItems(project: ProjectDoc, ownerId: string): Promise<WikiItem[]> {
  const editors = new Set([project.createdBy])

  for (const member of await getTeamMembers(project.teamId))
    if (canEditProject(project, member.id, member.role)) editors.add(member.id)
  const [notes, files, rooms] = await Promise.all([
    entries()
      .find({
        teamId: project.teamId,
        target: noteTarget(project._id),
        audience: 'project',
        sealed: { $exists: false },
        purged: { $ne: true },
        forgottenAt: null,
        kind: { $in: ['note', 'decision'] },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray(),
    deliverables()
      .find({ teamId: project.teamId, projectId: project._id, deletedAt: { $exists: false } })
      .project<{ _id: string; title: string; kind: string; status: string; updatedAt: Date }>({
        title: 1,
        kind: 1,
        status: 1,
        updatedAt: 1,
      })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray(),
    agentConversations()
      .find({
        teamId: project.teamId,
        mexericaProjectId: project._id,
        kind: { $exists: false },
        avatar: { $exists: false },
        // A cited Agent's side conversation is not the project's work (MEP-2961).
        projectVisit: { $exists: false },
        $or: [
          { memberSettledAt: { $exists: true } },
          { 'taskCompletion.members.0': { $exists: true } },
          { 'taskReport.status': 'done' },
        ],
      })
      .project<AgentConversation>({
        sessionId: 1,
        userId: 1,
        teamId: 1,
        kind: 1,
        mexericaProjectId: 1,
        generalAccess: 1,
        public: 1,
        participantIds: 1,
        avatar: 1,
        external: 1,
        botTopicOf: 1,
        title: 1,
        taskReport: 1,
        memberSettledAt: 1,
        lastActiveAt: 1,
      })
      .sort({ lastActiveAt: -1 })
      .limit(40)
      .toArray(),
  ])

  return [
    ...notes
      .filter((row) => row.text && editors.has(row.editorId ?? row.authorId))
      .map((row) =>
        item({ kind: 'note', id: row._id }, row.updatedAt, {
          kind: row.kind,
          text: clean(row.text),
        }),
      ),
    ...files.map((row) =>
      item({ kind: 'deliverable', id: row._id }, row.updatedAt, {
        kind: row.kind,
        title: clean(row.title),
        status: row.status,
      }),
    ),
    ...rooms
      .filter((room) => covers(room, project) && conversationAccess(room, ownerId, false))
      .map((room) =>
        item({ kind: 'work', sessionId: room.sessionId }, finishedAt(room), {
          kind: 'finished work',
          title: clean(room.title ?? ''),
          ...(room.taskReport?.status === 'done'
            ? { outcome: clean(room.taskReport.summary) }
            : {}),
        }),
      ),
  ].sort((a, b) => a.at.getTime() - b.at.getTime())
}

function finishedAt(room: AgentConversation): Date {
  const times = [
    ...Object.values(room.memberSettledAt ?? {}),
    ...(room.taskReport ? [room.taskReport.at] : []),
  ].map((at) => new Date(at).getTime())

  return times.length ? new Date(Math.max(...times)) : new Date(room.lastActiveAt)
}

import { db } from '@/lib/db'

type GroupScope = { teamId: string; sessionId: string }
type SubjectScope = GroupScope & { subjectId: string }
type Subject = { id: string; title: string }
type Message = { id: string; text: string; senderId: string; name: string; createdAt: Date }

type SubjectRow = GroupScope & Subject & { _id: string; kind: 'subject'; createdAt: Date }
type MessageRow = SubjectScope & Message & { _id: string; kind: 'message' }

export const groupSubjects = () =>
  db().collection<SubjectRow | MessageRow>('mexerica_group_subjects')

const key = (parts: string[]) => JSON.stringify(parts)
const subjectKey = ({ teamId, sessionId, subjectId }: SubjectScope) =>
  key([teamId, sessionId, subjectId])

export function ensureGroupSubjectIndexes() {
  return groupSubjects().createIndexes([
    { key: { teamId: 1, sessionId: 1, kind: 1, createdAt: 1, _id: 1 } },
    { key: { teamId: 1, sessionId: 1, kind: 1, subjectId: 1, createdAt: -1, _id: -1 } },
    { key: { senderId: 1 }, sparse: true },
    { key: { sessionId: 1 } },
  ])
}

export async function listGroupSubjects(group: GroupScope) {
  return (
    await groupSubjects()
      .find<SubjectRow>({ ...group, kind: 'subject' })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
  ).map(({ id, title }) => ({ id, title }))
}

export async function createGroupSubject(group: GroupScope, subject: Subject) {
  const _id = subjectKey({ ...group, subjectId: subject.id })
  const row: SubjectRow = { ...group, ...subject, _id, kind: 'subject', createdAt: new Date() }
  const saved = await groupSubjects().findOneAndUpdate(
    { _id },
    { $setOnInsert: row },
    { upsert: true, returnDocument: 'after' },
  )

  return saved?.kind === 'subject' ? { id: saved.id, title: saved.title } : subject
}

export async function groupSubjectExists(scope: SubjectScope) {
  return Boolean(await groupSubjects().findOne({ _id: subjectKey(scope), kind: 'subject' }))
}

const PAGE_SIZE = 50

export async function listSubjectMessages(scope: SubjectScope, before?: string) {
  const base = { ...scope, kind: 'message' as const }
  const cursor = before ? await groupSubjects().findOne<MessageRow>({ ...base, _id: before }) : null

  if (before && !cursor) return { messages: [], next: null }
  const older = cursor
    ? {
        $or: [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ],
      }
    : {}
  const rows = await groupSubjects()
    .find<MessageRow>({ ...base, ...older })
    .sort({ createdAt: -1, _id: -1 })
    .limit(PAGE_SIZE + 1)
    .toArray()
  const next = rows.length > PAGE_SIZE ? (rows[PAGE_SIZE - 1]?._id ?? null) : null

  return {
    messages: rows.slice(0, PAGE_SIZE).map(({ _id, text, senderId, name, createdAt }) => ({
      id: _id,
      text,
      senderId,
      name,
      createdAt: createdAt.toISOString(),
    })),
    next,
  }
}

export async function addSubjectMessage(scope: SubjectScope, message: Omit<Message, 'createdAt'>) {
  const _id = key([scope.teamId, scope.sessionId, scope.subjectId, message.senderId, message.id])
  const row: MessageRow = { ...scope, ...message, _id, kind: 'message', createdAt: new Date() }

  await groupSubjects().updateOne({ _id }, { $setOnInsert: row }, { upsert: true })
}

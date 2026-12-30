export type GroupSubject = { id: string; title: string }
export type GroupSubjects = { subjects: GroupSubject[]; canWrite: boolean }
export type SubjectMessage = {
  id: string
  text: string
  senderId: string
  name: string
  createdAt: string
}
export type SubjectMessages = { messages: SubjectMessage[]; next: string | null }

export type GroupSubjectScope = { teamId: string; channelId: string }
export type SubjectScope = GroupSubjectScope & { subjectId: string }

export type WindowGroupSubjectsApi = {
  listGroupSubjects: (scope: GroupSubjectScope) => Promise<GroupSubjects | null>
  createGroupSubject: (scope: GroupSubjectScope, subject: GroupSubject) => Promise<GroupSubject>
  listSubjectMessages: (scope: SubjectScope, before?: string) => Promise<SubjectMessages>
  addSubjectMessage: (
    scope: SubjectScope,
    message: { id: string; text: string },
  ) => Promise<unknown>
}

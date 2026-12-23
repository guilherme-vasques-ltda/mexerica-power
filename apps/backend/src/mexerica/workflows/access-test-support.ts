// Shared fixtures of the workflow suites: the team and the project whoever runs a workflow needs.
import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'
import { projects } from '@/mexerica/projects/store'

export async function seedTeam(teamId: string, people: string[]) {
  const at = new Date()

  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Workflow test',
    avatarUrl: '',
    ownerID: new ObjectId(people[0]),
    contactEmails: [],
    createdAt: at,
    updatedAt: at,
    members: people.map((id) => ({ userId: new ObjectId(id), role: 'EDITOR', joinedAt: at })),
  })
}

export async function seedProject(teamId: string, projectId: string, createdBy: string) {
  const at = new Date()

  await projects().deleteOne({ _id: projectId })
  await projects().insertOne({
    _id: projectId,
    teamId,
    name: 'Workflow test',
    folder: projectId,
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy,
    revision: 1,
    createdAt: at,
    updatedAt: at,
  })
}

export async function removeAccess(teamId: string) {
  await projects().deleteMany({ teamId })
  await teams().deleteOne({ _id: new ObjectId(teamId) })
}

import { canSeeProject } from '@/mexerica/projects/access'
import { reposForBots } from '@/mexerica/projects/schema'

import type { Owner } from '@/mexerica/memory-control/settings'
import type { ProjectDoc } from '@/mexerica/projects/schema'

export type FileFact = {
  id: string
  memoryRevision: number
  textHash: string
  repo: string
  branch: string
  path: string
  lastKnownCommit: string
}

type FileTarget = Pick<FileFact, 'repo' | 'branch' | 'path'> & Owner & { projectId: string }
type FileRead = FileTarget & { at: string; ancestor?: string }
type Observation = FileTarget & {
  commit: string
  state: 'file' | 'absent' | 'unknown'
  descendsFrom?: string
}
export type ReadPath = (request: FileRead, signal: AbortSignal) => Promise<Observation | undefined>
export type FileEvidence = FileTarget & { before: string; after: string; projectRevision: number }

const sha = /^[0-9a-f]{40}$/u
const safePath = (path: string) =>
  path.length <= 400 &&
  path.split('/').every((part) => /^[a-zA-Z0-9._-]+$/u.test(part) && part !== '.' && part !== '..')

export function fileEvidenceTarget(
  owner: Owner,
  project: ProjectDoc | undefined,
  fact: FileFact,
): FileTarget | undefined {
  if (
    project?.teamId !== owner.teamId ||
    !canSeeProject(project, owner.userId) ||
    !reposForBots(project.repos).some(
      (r) => r.fullName === fact.repo && r.branch === fact.branch,
    ) ||
    !safePath(fact.path) ||
    !sha.test(fact.lastKnownCommit)
  )
    return

  return { ...owner, projectId: project._id, repo: fact.repo, branch: fact.branch, path: fact.path }
}

function matches(target: FileTarget, observation?: Observation): observation is Observation {
  return (
    observation !== undefined &&
    observation.userId === target.userId &&
    observation.teamId === target.teamId &&
    observation.projectId === target.projectId &&
    observation.repo === target.repo &&
    observation.branch === target.branch &&
    observation.path === target.path &&
    sha.test(observation.commit)
  )
}

export async function verifyMissingFile(
  target: FileTarget,
  lastKnownCommit: string,
  projectRevision: number,
  read: ReadPath,
  signal: AbortSignal,
): Promise<FileEvidence | undefined> {
  signal.throwIfAborted()
  const before = await read({ ...target, at: lastKnownCommit }, signal)

  signal.throwIfAborted()
  if (!matches(target, before) || before.commit !== lastKnownCommit || before.state !== 'file')
    return
  const after = await read({ ...target, at: 'head', ancestor: before.commit }, signal)

  signal.throwIfAborted()
  if (
    !matches(target, after) ||
    after.commit === before.commit ||
    after.descendsFrom !== before.commit ||
    after.state !== 'absent'
  )
    return

  return { ...target, before: before.commit, after: after.commit, projectRevision }
}

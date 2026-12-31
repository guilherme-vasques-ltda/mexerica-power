import { draftOf, withNewRepos } from '../../projects/save.ts'

import type { ProjectDraft, ServerProject } from '../../projects/contract.ts'

/** What the person changed and has not saved, over the project as it was when they started. */
export type ProjectEdits = { from: ServerProject; patch: Partial<ProjectDraft> }

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** The project with the person's changes over it. Repositories linked meanwhile join theirs. */
export function draftWith(project: ServerProject, edits: ProjectEdits | undefined): ProjectDraft {
  const { from, patch } = edits ?? { from: project, patch: {} }

  return {
    ...draftOf(project),
    ...patch,
    ...(patch.repos && { repos: withNewRepos(patch.repos, from.repos, project.repos) }),
  }
}

/**
 * The revision a save goes over. A field the person changed that also changed elsewhere keeps the
 * one they started from, so the server refuses it instead of writing over the other change.
 */
export function revisionOf(project: ServerProject, edits: ProjectEdits | undefined): number {
  if (!edits) return project.revision
  const { from, patch } = edits
  const clashes = (Object.keys(patch) as (keyof ProjectDraft)[]).some((field) =>
    field === 'repos'
      ? from.repos.some((repo) => !project.repos.some((now) => same(now, repo)))
      : !same(from[field], project[field]),
  )

  return clashes ? from.revision : project.revision
}

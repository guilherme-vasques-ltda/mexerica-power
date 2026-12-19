import type { ProjectRepo } from './contract'

/** A repository as kept: its name and branch, and whether Bots get it when the server says. */
export const repoEntry = (repo: ProjectRepo): ProjectRepo => ({
  fullName: repo.fullName,
  branch: repo.branch,
  ...(typeof repo.useWithBots === 'boolean' ? { useWithBots: repo.useWithBots } : {}),
})

/** The well-formed repositories of a project the server sent. */
export const repoEntries = (repos: unknown[]): ProjectRepo[] =>
  repos
    .filter((item): item is ProjectRepo => {
      const repo = item as Partial<ProjectRepo> | null

      return typeof repo?.fullName === 'string' && typeof repo.branch === 'string'
    })
    .map(repoEntry)

/** Whether the project's tasks and Bots get this repository: yes unless turned off. */
export const usedWithBots = (repo: ProjectRepo) => repo.useWithBots !== false

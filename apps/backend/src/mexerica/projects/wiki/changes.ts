// What changed in each repository since the book last covered it. The covered commit always moves on;
// a page that did not fit in an update keeps the commit it has to be compared from.
import { RunFailure } from './run-errors'
import { ignoredChange } from './update-filter'

import type { ChangedFile } from './repo-files'
import type { WikiRun } from './run'

export type Comparison = {
  files: ChangedFile[]
  commits: string[]
  /** The list of files is incomplete, so every page of the repository may be affected. */
  whole: boolean
}
export type RepoChange = {
  repo: string
  head: string
  etag?: string
  /** The commit the book covered until now. */
  covered: string
  /** By the commit compared from, oldest first: one for each waiting page's, then the covered one. */
  since: Map<string, Comparison>
}

export async function repoChanges(run: WikiRun): Promise<RepoChange[]> {
  const { deps, project, wiki } = run
  const changes: RepoChange[] = []

  for (const { fullName, branch } of run.repos) {
    const covered = wiki.heads[fullName]

    if (!covered) continue
    try {
      const commit = await deps.branchCommit(project.teamId, fullName, branch)

      if (!commit) throw new RunFailure('repo_unavailable', true)
      const head = commit.sha

      if (!head) continue
      const compare = async (from: string): Promise<Comparison> => {
        if (from === head) return { files: [], commits: [], whole: false }
        const found = await deps.compare(project.teamId, fullName, from, head)

        return {
          files: (found?.files ?? []).filter((file) => !ignoredChange(file.filename)),
          commits: found?.commits ?? [],
          whole: !found || found.truncated,
        }
      }
      const since: RepoChange['since'] = new Map()
      const waiting = (wiki.waiting ?? []).flatMap((row) =>
        row.repo === fullName && row.from ? [row.from] : [],
      )

      for (const from of new Set([...waiting, covered])) since.set(from, await compare(from))
      changes.push({
        repo: fullName,
        head,
        ...(commit.etag ? { etag: commit.etag } : {}),
        covered,
        since,
      })
    } catch {
      run.unread += 1
    }
  }

  return changes
}

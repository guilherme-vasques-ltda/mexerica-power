// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { localGitPaths } from '../github-git/network.ts'

import { checkReady } from './publish.ts'

import type { WorktreePublishOverview } from '../../../shared/mexerica/worktree-publish-overview.ts'
import type { PublishContext } from './publish.ts'

export async function publishOverview(
  ctx: PublishContext,
  id: string,
  signal?: AbortSignal,
): Promise<WorktreePublishOverview> {
  const initial = ctx.store.get(id)

  return ctx.store.serialize(initial.repositoryId, async () => {
    const record = ctx.store.get(id)
    const status = await checkReady(ctx, record)
    const files = await localGitPaths(
      record.worktreeRoot,
      ['diff', '--cached', '--no-renames', '--name-only', '-z', '--'],
      { signal },
    )

    ctx.guard()

    return {
      savedCount: status.ahead,
      selectedCount: files.length,
      selectedFiles: files.slice(0, 30),
      draftCount: status.modified + status.untracked,
    }
  })
}

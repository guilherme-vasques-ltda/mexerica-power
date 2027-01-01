// Moving a sub-issue among its sisters. It shows at once and goes back when Linear says no.
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { offlineFallback } from '../actions'
import { issuesCall } from '../client'
import { childrenQuery } from '../queries'

import { reordered } from './order'

import type { IssuePage } from '../../../../shared/mexerica/project-issues/model'
import type { Where } from '../queries'

/** The new order, cut into pages of the same sizes. */
function repaged(pages: IssuePage[], list: IssuePage['issues']) {
  const rest = [...list]

  return pages.map((page) => ({ ...page, issues: rest.splice(0, page.issues.length) }))
}

export function useReorder(at: Where, parentId: string) {
  return async (id: string, to: number) => {
    const { queryKey } = childrenQuery(at, parentId)

    await queryClient.cancelQueries({ queryKey })
    const before = queryClient.getQueryData(queryKey)
    const next =
      before &&
      reordered(
        before.pages.flatMap((page) => page.issues),
        id,
        to,
      )

    if (!before || !next) return
    queryClient.setQueryData(queryKey, { ...before, pages: repaged(before.pages, next.list) })
    try {
      await issuesCall(at.teamId, {
        kind: 'projectIssueUpdate',
        projectId: at.projectId,
        issueId: id,
        changes: { subIssueSortOrder: next.order },
      })
    } catch (error) {
      queryClient.setQueryData(queryKey, before)
      toast.apiError(t('Linear did not save {id}', { id: next.moved.identifier }), error, {
        fallback: offlineFallback(),
      })
    }
    void queryClient.invalidateQueries({ queryKey })
  }
}

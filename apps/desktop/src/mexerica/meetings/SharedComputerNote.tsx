import { useQuery } from '@tanstack/react-query'

import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { summaryComputerQuery } from '../personal-notes/client'

import type { NotesScope } from '../personal-notes/contract'

/** Said before the transcript leaves, when the Claude that may read it is on someone else's computer. */
export function SharedComputerNote({ scope }: { scope: NotesScope }) {
  const { data } = useQuery(summaryComputerQuery(scope), queryClient)

  if (!data) return null

  return (
    <span className="block w-full text-[12px] text-secondary">
      {t('The transcript may go to Claude on a shared computer.')}
    </span>
  )
}

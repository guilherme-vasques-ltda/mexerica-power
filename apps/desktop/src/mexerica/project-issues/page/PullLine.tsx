import { GitPullRequest } from 'lucide-react'

import { t } from '../../../i18n'

import type { IssueTask } from '../../../../shared/mexerica/project-issues/model'

const pullWord = (state: string) =>
  state === 'merged' ? t('Merged') : state === 'closed' ? t('Closed') : t('Open|state')

export function PullLine({ pull }: { pull: IssueTask['pulls'][number] }) {
  return (
    <button
      type="button"
      onClick={() => window.open(pull.url, '_blank', 'noopener,noreferrer')}
      className="flex min-h-[34px] w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 text-start text-[13px] outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
    >
      <GitPullRequest
        className={`h-4 w-4 shrink-0 ${pull.state === 'merged' ? 'text-status-success' : 'text-secondary'}`}
        aria-hidden
      />
      <b className="min-w-0 truncate font-semibold text-main" dir="auto">
        {pull.title || pull.key}
      </b>
      <span className="shrink-0 text-secondary">{pullWord(pull.state)}</span>
    </button>
  )
}

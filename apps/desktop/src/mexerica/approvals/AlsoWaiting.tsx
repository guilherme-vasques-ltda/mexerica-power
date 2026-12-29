import { t } from '../../i18n'

import { approvalAction } from '../chat/approval-copy'

import { whatItAsks } from './what-it-asks'

import type { AskedRequest } from './what-it-asks'

/** The requests behind the one in front, a line each: every one gets its own card in its turn. */
export function AlsoWaiting({
  approvals,
}: {
  approvals: readonly (AskedRequest & { waitId: string; toolCallId: string })[]
}) {
  if (approvals.length === 0) return null

  return (
    <section className="rounded-xl border border-line-control px-3 py-2 text-[12.5px] text-secondary">
      <h3 className="font-medium">{t('Next, one at a time')}</h3>
      <ul className="mt-1 flex flex-col gap-0.5">
        {approvals.map((approval) => (
          <li
            key={approval.waitId}
            data-tool-call-id={approval.toolCallId}
            className="break-words text-main"
          >
            {approvalAction(whatItAsks(approval).action) ??
              t('A request that does not say what it would do')}
          </li>
        ))}
      </ul>
    </section>
  )
}

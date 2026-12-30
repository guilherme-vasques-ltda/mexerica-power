// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { ApprovalSource } from '../../mexerica/approval-source/ApprovalSource'
import { FileChanges } from '../../mexerica/approvals/FileChanges'
import { ToolRiskNotice } from '../../mexerica/outside-signals/ToolRiskNotice'
import { PocketCode } from '../../mexerica/pocket/PocketCode'

import type { ApprovalSourceRequest } from '../../../shared/mexerica/approval-source'
import type { AskedChange } from '../../../../../packages/file-changes/src/title.ts'
import type { ToolRisk } from '../../mexerica/outside-signals/tool-risk'

/** What a tool approval asks about: why the agent runs the call, and what it was given, in full as the Task panel shows it. */
export function ToolApprovalDetails({
  description,
  input,
  command,
  changes,
  risk,
  source,
}: {
  description?: string
  input?: unknown
  /** The exact command, apart from the rest of the input. */
  command?: string
  /** The files it would change, in place of its input. */
  changes?: AskedChange[]
  risk?: ToolRisk
  source?: ApprovalSourceRequest
}) {
  if (!description && command === undefined && !changes && input === undefined && !risk && !source)
    return null

  return (
    <div className="flex flex-col gap-2">
      {description && <p className="break-words text-[13px] text-secondary">{description}</p>}
      <ToolRiskNotice risk={risk} />
      {command !== undefined && <PocketCode command label={t('Command|noun')} value={command} />}
      {changes && <FileChanges changes={changes} />}
      {input !== undefined && <PocketCode label={t('Data')} value={input} />}
      {source && <ApprovalSource request={source} />}
    </div>
  )
}

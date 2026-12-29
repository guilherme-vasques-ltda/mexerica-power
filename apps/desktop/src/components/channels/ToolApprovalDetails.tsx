import { t } from '../../i18n'
import { FileChanges } from '../../mexerica/approvals/FileChanges'
import { ToolRiskNotice } from '../../mexerica/outside-signals/ToolRiskNotice'
import { CodeSection } from '../agent/panel/CommandTerminalView'

import type { AskedChange } from '../../../../backend/src/mexerica/file-approval/title.ts'
import type { ToolRisk } from '../../mexerica/outside-signals/tool-risk'

/** What a tool approval asks about: why the agent runs the call, and what it was given, in full as the Task panel shows it. */
export function ToolApprovalDetails({
  description,
  input,
  command,
  changes,
  risk,
}: {
  description?: string
  input?: unknown
  /** The exact command, apart from the rest of the input. */
  command?: string
  /** The files it would change, in place of its input. */
  changes?: AskedChange[]
  risk?: ToolRisk
}) {
  if (!description && command === undefined && !changes && input === undefined && !risk) return null

  return (
    <div className="mt-2 flex flex-col gap-2">
      {description && <p className="break-words text-[13px] text-secondary">{description}</p>}
      <ToolRiskNotice risk={risk} />
      {command !== undefined && <CodeSection label={t('Command|noun')} value={command} />}
      {changes && <FileChanges changes={changes} />}
      {input !== undefined && <CodeSection label={t('Input')} value={input} />}
    </div>
  )
}

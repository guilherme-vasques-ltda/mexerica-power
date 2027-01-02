// Labels for the tools of Mexerica's own integrations, each read by its own module.

import { calendarToolLabel } from './agendas/tool-labels.ts'
import { calendlyToolLabel } from './calendly/tool-labels.ts'
import { imageToolLabel } from './images/tool-labels.ts'
import { linearToolLabel } from './linear/tool-labels.ts'
import { officialApprovalLabel } from './official-mcp/tool-labels.ts'
import { tregToolLabel } from './official-mcp/treg-tool-labels.ts'
import { ottoToolLabel } from './otto/tool-labels.ts'
import { researchToolLabel } from './research/tool-labels.ts'
import { todoistToolLabel } from './todoist/tool-labels.ts'
import { audioToolLabel } from './voice/audio-tool-labels.ts'

/** The label of an integration tool, or null when no integration owns the name. */
export function integrationToolLabel(tool: string): string | null {
  return (
    calendarToolLabel(tool) ??
    calendlyToolLabel(tool) ??
    ottoToolLabel(tool) ??
    linearToolLabel(tool) ??
    todoistToolLabel(tool) ??
    officialApprovalLabel(tool) ??
    tregToolLabel(tool) ??
    audioToolLabel(tool) ??
    researchToolLabel(tool) ??
    imageToolLabel(tool)
  )
}

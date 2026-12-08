// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { LazyAddAgentDialog } from '../../../views/settings/LazyAddAgentDialog'

/** The composer's "Add new agent": the dialog opens in place and selects what it added. */
export function useAddAgent(teamId: string | undefined, select: (runtimeId: string) => void) {
  const [open, setOpen] = useState(false)

  return {
    dialog: open && teamId && (
      <LazyAddAgentDialog teamId={teamId} onClose={() => setOpen(false)} onAdded={select} />
    ),
    control: teamId ? { onAddAgent: () => setOpen(true) } : {},
  }
}

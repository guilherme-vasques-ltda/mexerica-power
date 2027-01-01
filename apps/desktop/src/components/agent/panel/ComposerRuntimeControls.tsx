import { ComposerSecondaryControls } from './composerControls'
import { ComposerPlan } from './ComposerPlan'

import type { ModelControl } from './ModelSelector'
import type { ComponentProps } from 'react'

/** What the AI runs with: its plan, then the computer, the access and the permission. */
export function ComposerRuntimeControls({
  picker,
  ...controls
}: ComponentProps<typeof ComposerSecondaryControls> & { picker?: ModelControl }) {
  const { runtimeControl, agentMenuOpen, setAgentMenuOpen, menuAnchor } = controls

  return (
    <>
      {runtimeControl && (
        <ComposerPlan
          {...{ control: runtimeControl, picker, open: agentMenuOpen }}
          onOpen={() => setAgentMenuOpen(true)}
          inMenu={Boolean(menuAnchor)}
        />
      )}
      <ComposerSecondaryControls {...controls} />
    </>
  )
}

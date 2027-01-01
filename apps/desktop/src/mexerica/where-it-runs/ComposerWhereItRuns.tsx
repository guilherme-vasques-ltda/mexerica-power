// Mexerica (MEP-2769): the message box's chip in an open conversation: a menu that moves it, with
// the full list of AIs anchored on the same button.
import { Monitor } from 'lucide-react'
import { useRef, useState } from 'react'

import { RuntimeSelector } from '../../components/agent/panel/RuntimeSelector'
import { selectedAgentReachability } from '../../components/agent/panel/runtimeControlSignOut'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { useAgentDevices } from '../../views/settings/useAgentDevices'
import { BergaMenuEntry } from '../berga/screen/menuEntries'

import { places } from './places'
import { WhereItRunsMenu } from './WhereItRunsMenu'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { Place } from './places'
import type { RefObject } from 'react'

function moveLabel(place: Place, all: Place[]) {
  if (place.kind === 'this') return t('Move to this computer')
  if (place.kind === 'cloud' && all.filter((entry) => entry.kind === 'cloud').length === 1)
    return t('Move to the cloud')

  return t('Move to {name}', { name: place.name })
}

function statusOf(control: RuntimeControl) {
  if (control.unavailable) return { tone: 'error' as const, label: t('Unavailable') }
  const reachability = selectedAgentReachability(control)

  if (reachability === 'offline') return { tone: 'error' as const, label: t('Computer offline') }

  return reachability === 'signIn'
    ? { tone: 'warning' as const, label: t('Computer online · runtime needs sign-in') }
    : null
}

export function ComposerWhereItRuns({
  control,
  agentMenuOpen,
  setAgentMenuOpen,
  menuAnchor,
}: {
  control: RuntimeControl
  agentMenuOpen: boolean
  setAgentMenuOpen: (open: boolean) => void
  /** Berga's new screen: no chip; a row of the AI menu opens both lists on that menu's button. */
  menuAnchor?: RefObject<HTMLElement | null>
}) {
  const thisComputer = useThisComputer()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const devices = useAgentDevices(() => 5_000, control.teamId, {
    metrics: true,
    enabled: open && Boolean(control.teamId),
    teamId: control.teamId,
  })
  const found = places({
    options: control.options ?? [],
    devices: devices.list?.devices ?? [],
    value: control.value,
    thisComputer,
    quotas: control.quotas,
  })
  const current = found.current ?? { kind: 'other' as const, name: t('Choose runtime') }

  const change = (next: boolean) => {
    if (next) setAgentMenuOpen(false)
    setOpen(next)
  }

  return (
    <>
      {menuAnchor && (
        <BergaMenuEntry
          id="computer"
          label={t('Runs on {name}', { name: current.name })}
          hint={statusOf(control)?.label}
          icon={<Monitor aria-hidden className="size-3.5" />}
          onSelect={() => change(true)}
        />
      )}
      <WhereItRunsMenu
        current={current}
        places={found.places}
        itemLabel={(place) => moveLabel(place, found.places)}
        onPick={(place) => {
          if (place.runtimeId && !control.selectDisabled)
            void control.onSelect?.(place.runtimeId, place.access)
        }}
        onSettings={control.onSettings}
        status={statusOf(control)}
        open={open && !agentMenuOpen}
        onOpenChange={change}
        triggerRef={trigger}
        anchor={menuAnchor}
      />
      <RuntimeSelector
        {...control}
        menuOpen={agentMenuOpen}
        onMenuOpenChange={setAgentMenuOpen}
        anchor={menuAnchor ?? trigger}
      />
    </>
  )
}

import { createContext, useContext, useRef } from 'react'

import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { BoxAgentSetup } from '../../views/settings/BoxAgentSetup'
import { RuntimeLoginDialog } from '../../views/settings/RuntimeLoginDialog'
import { programName } from '../ai-for-bots/model'

import { ConnectAiCrumbs } from './ConnectAiCrumbs'

import type { PlanOpening } from './PlanRuntimeCards'
import type { Modal } from '../../components/Modal'
import type { ComponentProps, ReactNode } from 'react'

type Trail = (leave: (() => void) | undefined) => ReactNode

const TrailContext = createContext<{ trail: Trail; heading: 'h1' | 'h2' }>({
  trail: () => null,
  heading: 'h1',
})

/** A dialog's parts laid out as a page; leaving by the trail leaves the way its Cancel does. */
function PageFrame({
  title,
  description,
  headerLeading,
  footer,
  children,
  onClose,
}: ComponentProps<typeof Modal>) {
  const { trail, heading: Heading } = useContext(TrailContext)

  return (
    <section aria-label={title}>
      {trail(onClose)}
      <div className="mb-6 flex items-center gap-3">
        {headerLeading}
        <div className="min-w-0">
          <Heading className="text-[20px] font-semibold text-main">{title}</Heading>
          {description && <p className="mt-1 text-[13px] text-tertiary">{description}</p>}
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-line-control">
        {children}
        {footer && <div className="border-t border-line-control">{footer}</div>}
      </div>
    </section>
  )
}

/** Signing in to a subscription on this computer, as a page of Connect your AI. */
export function PlanSetupPage({
  opening,
  heading,
  onAdd,
  onDone,
}: {
  opening: PlanOpening
  heading: 'h1' | 'h2'
  onAdd: () => void
  onDone: () => void
}) {
  const { teamId, provider, device, agents, signIn } = opening
  const back = useRef(onDone)
  const done = () => {
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    back.current()
  }
  const away = (leave: (() => void) | undefined, to: () => void) => () => {
    back.current = to
    if (leave) leave()
    else to()
  }
  const trail: Trail = (leave) => (
    <ConnectAiCrumbs
      trail={[
        { label: t('Add connection'), go: away(leave, onAdd) },
        { label: programName(provider) },
      ]}
      onHome={away(leave, onDone)}
    />
  )

  return (
    <TrailContext.Provider value={{ trail, heading }}>
      {signIn ? (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={signIn}
          signedIn={signIn.local?.signedIn === true}
          frame={PageFrame}
          onClose={done}
        />
      ) : (
        <BoxAgentSetup
          teamId={teamId}
          device={device}
          provider={provider}
          agents={agents}
          frame={PageFrame}
          onDone={done}
        />
      )}
    </TrailContext.Provider>
  )
}

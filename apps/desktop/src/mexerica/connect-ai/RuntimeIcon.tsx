import { ProviderMark } from './logos/ProviderLogo'
import { useConnectAiCard } from './state'

import type { ReactNode } from 'react'

/** A runtime's icon: the card's mark for an OpenCode added by Connect your AI, else its own. */
export function ConnectAiRuntimeIcon({
  runtimeId,
  className,
  children,
}: {
  runtimeId: string
  className?: string
  children: ReactNode
}) {
  const card = useConnectAiCard(runtimeId)

  return card ? <ProviderMark id={card} className={className} /> : children
}

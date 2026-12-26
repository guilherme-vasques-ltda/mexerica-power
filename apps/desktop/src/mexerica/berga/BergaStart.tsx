// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ComputerOffer } from './ComputerOffer'
import { openControlTower } from './navigation'
import { useBergaShell, useOpenBergaChat } from './shell'
import { BergaWelcome } from './Welcome'

/** Start in the main column. Creating a specialist is always a separate choice. */
export function BergaStart({
  teamId,
  userId,
  select,
  create,
}: {
  teamId: string
  userId: string
  select: (id: string) => void
  create: () => void
}) {
  const [offer, setOffer] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const { openComputers } = useBergaShell(teamId, userId)
  const chat = useOpenBergaChat(teamId, userId, select)

  async function openChat() {
    if ((await chat.open()) === 'needs-computer') setOffer(true)
  }

  return (
    <div className="flex flex-col items-center gap-6 pb-16">
      <BergaWelcome />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button ref={anchor} disabled={chat.pending} onClick={() => void openChat()}>
          {chat.pending ? t('Opening…') : t('Chat with Berga')}
        </Button>
        <Button variant="secondary" disabled={chat.pending} onClick={create}>
          {t('New Bot')}
        </Button>
      </div>
      <ComputerOffer
        anchor={anchor}
        open={offer}
        onOpenChange={setOffer}
        onOpenComputers={openComputers}
        onOpenTower={() => openControlTower(teamId)}
      />
    </div>
  )
}

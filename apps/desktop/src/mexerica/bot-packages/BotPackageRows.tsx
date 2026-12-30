import { useState } from 'react'

import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { BotPackageDialog } from './BotPackageDialog'
import { packageText } from './texts'

import type { BotPackageCard } from './contract'

/** The complete Bots at the top of "Start from a template"; nothing where the server takes none. */
export function BotPackageRows({
  packages,
  teamId,
  onOpen,
  onNavigate,
}: {
  packages: BotPackageCard[]
  teamId: string
  onOpen: (sessionId: string) => void
  onNavigate?: () => void
}) {
  const [picked, setPicked] = useState<BotPackageCard | null>(null)

  if (packages.length === 0 && !picked) return null

  return (
    <section className="space-y-2" aria-label={packageText.complete()}>
      <div className="border-b border-line-control pb-1.5">
        <h3 className="text-[12.5px] font-medium text-secondary">{packageText.complete()}</h3>
        <p className="text-xs text-tertiary">{packageText.completeHint()}</p>
      </div>
      {packages.map((card) => (
        <button
          key={card.id}
          type="button"
          onClick={() => setPicked(card)}
          className="flex w-full items-start gap-3 rounded-xl border border-line-control p-3 text-start hover:bg-[var(--sidebar-overlay-hover)]"
        >
          <MexeriquinhaImage
            art={mexeriquinhaArt(card.id, card.role)}
            state="livre"
            blinkOnHover
            size={40}
            className="size-10 shrink-0 object-contain"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="block font-medium">{card.name}</span>
            <span dir="auto" className="block text-secondary">
              {card.summary}
            </span>
          </span>
        </button>
      ))}
      {picked && (
        <BotPackageDialog
          teamId={teamId}
          card={picked}
          onClose={() => setPicked(null)}
          onNavigate={() => {
            setPicked(null)
            onNavigate?.()
          }}
          onOpen={onOpen}
        />
      )}
    </section>
  )
}

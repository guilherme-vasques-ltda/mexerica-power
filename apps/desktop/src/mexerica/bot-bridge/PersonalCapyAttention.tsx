import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { ChatColumn } from '../../components/agent/panel/ChatColumn'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { captainAttention } from './personal-capy-attention'
import { useCapyHealth } from './personal-capy-health'
import { needsYouText } from './personal-capy-needs-you'
import { useCapy } from './personal-capy-queries'
import { NeedsYouMark } from './PersonalCapyNeedsYou'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { CapyHealth } from './personal-capy-health'
import type { Ask, Captain, Front, Scope } from './personal-capy-queries'

const reasonText = (ask?: Ask) => ask?.text || t('Waiting for your answer')

/** Who has to act in this conversation, and a way to the pending item. */
export function CapyAttention({
  scope,
  target,
  captain,
  health,
  reply,
}: {
  scope: Scope
  target: CapyTarget
  captain?: Captain
  /** Of the history read the captain came from. */
  health: CapyHealth
  reply: () => void
}) {
  // The crew is only read when the answer can depend on it.
  const wanted = Boolean(
    captain &&
    ((captain.crewNeedsYou ?? 0) > 0 ||
      (captain.status === 'waiting' && captain.needsYou === false)),
  )
  const op = { kind: 'capy-crew', ...target } as const
  const crew = useCapy<{ items: Front[] }>(scope, op, wanted)
  // A list that stopped updating is not quoted; the count of the fresh history still is.
  const current = !useCapyHealth(scope, op).failure
  const items = wanted && current && crew.isSuccess ? crew.data.items : undefined
  const attention = captain && captainAttention(captain, items, health)
  // Stale or without access, nobody is claimed; the line above the message box says why.
  const unknown = attention?.kind === 'stale' || attention?.kind === 'no-access'
  const needy = (!unknown && items?.filter((front) => front.needsYou)) || []
  const headline =
    attention?.kind === 'crew' ? t('Waiting for its jobs') : attention && needsYouText(attention)

  return (
    <ChatColumn className="shrink-0">
      <div className={headline ? 'mb-1 rounded-lg bg-surface-muted px-3 py-2' : undefined}>
        <div className="flex items-start gap-2">
          {headline && attention?.kind !== 'crew' && <NeedsYouMark label={headline} />}
          {/* Always mounted, and it only changes when the words do, so a poll is not announced. */}
          <p role="status" className="min-w-0 flex-1 break-words">
            {headline && <span className="font-medium text-main">{headline}</span>}
            {attention?.kind === 'person' && (
              <bdi className="block text-secondary">{reasonText(captain?.ask)}</bdi>
            )}
          </p>
          {attention?.kind === 'person' && (
            <Button size="xs" variant="secondary" onClick={reply}>
              {t('Reply')}
            </Button>
          )}
        </div>
        {needy.length > 0 && (
          <ul className="mt-1 max-h-40 overflow-y-auto scrollbar-thin">
            {needy.map((front) => (
              <PendingTask key={front.id} front={front} />
            ))}
          </ul>
        )}
      </div>
    </ChatColumn>
  )
}

// This app cannot show a task's conversation, and Capy gives no address for it: open it here.
function PendingTask({ front }: { front: Front }) {
  const [open, setOpen] = useState(false)

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full min-w-0 items-start gap-1.5 rounded px-1 py-0.5 text-start hover:bg-state-hover"
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          aria-hidden
          className={`mt-0.5 size-3.5 shrink-0 text-tertiary ${open ? 'rotate-90' : 'rtl:rotate-180'}`}
        />
        <span className="min-w-0 flex-1">
          <bdi className="block truncate text-main">{front.title || t('Untitled task')}</bdi>
          <bdi className={`block text-secondary ${open ? 'break-words' : 'truncate'}`}>
            {reasonText(front.ask)}
          </bdi>
        </span>
      </button>
      {open && (
        <p className="ps-6 text-[12px] text-secondary">{t('Open this job in Capy to answer.')}</p>
      )}
    </li>
  )
}

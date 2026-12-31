import { Check } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { hasComputer } from '../computer/here'

import { ComputerRow } from './ComputerRow'
import { useFirstUse } from './useFirstUse'

import type { ReactNode } from 'react'

/**
 * The way from a new account to its first Bot, in three lines: an AI, this computer, the Bot.
 * It stands where the "New Bot" buttons would, while a step before the Bot is still open.
 * Returns nothing once all is ready, so the usual buttons show.
 */
export function FirstUseGuide({
  teamId,
  onConnectAi,
}: {
  teamId: string
  onConnectAi: () => void
}) {
  const { loading, ai, computer, next } = useFirstUse(teamId)

  if (loading || next === 'bot') return null

  return (
    <ol className="mt-8 w-full max-w-[460px] space-y-3" aria-label={t('Start with your first Bot')}>
      <Step done={ai}>
        <span className="min-w-0 flex-1 text-main">
          {ai ? t('Your AI is connected') : t('Connect your AI')}
        </span>
        {!ai && <Button onClick={onConnectAi}>{t('Connect')}</Button>}
      </Step>
      {hasComputer() && (
        <Step done={computer === 'ready'} muted={!ai && computer === 'ready'}>
          <ComputerRow link={computer} marker={false} />
        </Step>
      )}
      <Step done={false} muted>
        <span className="min-w-0 flex-1 text-tertiary">{t('Create your first Bot')}</span>
      </Step>
    </ol>
  )
}

function Step({
  done,
  muted = false,
  children,
}: {
  done: boolean
  muted?: boolean
  children: ReactNode
}) {
  return (
    <li
      className={`flex min-h-10 items-center gap-3 rounded-lg border border-line-control px-3 py-2 text-[13.5px] ${muted ? 'opacity-70' : ''}`}
    >
      <span
        aria-hidden="true"
        className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-control"
      >
        {done && <Check className="size-3.5 text-success" />}
      </span>
      {children}
    </li>
  )
}

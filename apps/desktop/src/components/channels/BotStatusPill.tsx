// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'

import { t } from '../../i18n'
import { BotMotion } from '../../mexerica/chat/BotMotion'
import { formatElapsed } from '../agent/panel/voiceDictation'

import { showBotQuestion } from './showBotQuestion'
import { useBotWork, useTicking } from './useBotWork'

import type { BotMotionState } from '../../mexerica/chat/BotMotion'
import type { BotWork, Step } from './botWork'
import type { RefObject } from 'react'

function motionFor(work: BotWork): BotMotionState {
  if (work.kind === 'asking') return 'asking'
  if (work.kind === 'waiting') return 'waiting'
  if (work.kind === 'onboarding') return 'loading'
  if (work.kind === 'turn' && work.step.kind === 'thinking') return 'thinking'

  return 'working'
}

function stepText(step: Step): string {
  if (step.kind === 'words') return step.text
  if (step.kind === 'command') return t('Working…')
  // A step's title already says what it does ("Context compacting"), as the chat shows it.
  if (step.kind === 'tool') return step.title

  return t('Thinking…')
}

function askingText(work: BotWork & { kind: 'asking' }): string {
  if (!work.question) return t('Needs your input')
  if (work.count > 1)
    return t('Needs your input ({count}): {q}', {
      count: work.count,
      q: work.question,
    })

  return t('Needs your input: {q}', { q: work.question })
}

function waitingText(work: BotWork & { kind: 'waiting' }): string {
  const names = work.kids.map((kid) => kid.conversation.title).join(', ')

  return work.kids.length === 1
    ? t('Waiting on 1 Task: {names}', { names })
    : t('Waiting on {count} Tasks: {names}', {
        count: work.kids.length,
        names,
      })
}

/** The line the pill says outright, kept to what someone here can act on. */
function saidText(work: Exclude<BotWork, { kind: 'turn' }>): string {
  if (work.kind === 'onboarding') return t('Getting started')
  if (work.kind === 'asking') return askingText(work)
  if (work.kind === 'waiting') return waitingText(work)

  return t('Working in the background')
}

/**
 * What the pill says outright, and the name it goes by. A turn's own step is
 * the Bot's business: the chat's own line is where it is said, and the pill
 * shows only the fruit — but the step still names it, so it is not left unnamed.
 */
function pillWords(work: BotWork): { text: string; name: string } {
  if (work.kind === 'turn') return { text: '', name: stepText(work.step) }
  const said = saidText(work)

  return { text: said, name: said }
}

function pillClass(asking: boolean, pressable: boolean): string {
  return clsx(
    'titlebar-no-drag hidden h-[26px] max-w-[min(420px,100%)] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] leading-[18px] font-normal outline-none focus-visible:ring-1 focus-visible:ring-line-focus @[120px]:inline-flex',
    asking ? 'bg-status-attention/[0.08] text-status-attention' : 'bg-state-hover text-tertiary',
    pressable && (asking ? 'hover:bg-status-attention/[0.12]' : 'hover:bg-state-selected'),
  )
}

/**
 * Beside the Bot's name in its chat's title bar, while the Bot or a Task under
 * it works: what still waits for someone here and for how long, as its sidebar
 * row knows it. Nothing is drawn, and no room is kept, while the Bot rests.
 */
export function BotStatusPill({
  teamId,
  botId,
  channelId,
  chat,
  onOpenTask,
  onOpenLink,
}: {
  teamId: string
  /** The chat's Bot; a chat without one draws nothing. */
  botId: string | undefined
  channelId: string
  /** The chat's scroller, where an open question's card is found. */
  chat: RefObject<HTMLElement | null>
  /** Opens the Bot's Task page; absent for a viewer who may not open it. */
  onOpenTask?: (botId: string) => void
  onOpenLink?: (href: string) => boolean
}) {
  const { work, since } = useBotWork(teamId, botId, channelId)
  const now = useTicking(work !== null && since !== undefined)

  if (!work || !botId) return null
  const { text, name } = pillWords(work)
  const asking = work.kind === 'asking'
  const onClick = asking
    ? () => showBotQuestion(chat.current, teamId, work.id, onOpenLink)
    : undefined
  // A Bot getting started opens its Task too, so a stalled setup can be seen.
  const openWork = !asking && onOpenTask ? () => onOpenTask(botId) : onClick
  const Pill = openWork ? 'button' : 'div'

  return (
    // Its own container, so the pill leaves altogether once under 120px remain.
    <div className="@container flex min-w-0 flex-1 items-center pl-0.5">
      <Pill
        type={openWork ? 'button' : undefined}
        onClick={openWork}
        role={openWork ? undefined : 'status'}
        // Its words name it, so a pill with just the fruit is not left unnamed.
        aria-label={name}
        className={pillClass(asking, openWork !== undefined)}
      >
        <BotMotion state={motionFor(work)} />
        {/* Empty for a turn, whose step the chat's own line says: no words, no room. */}
        <span className={clsx('min-w-0 truncate empty:hidden', asking && 'font-medium')}>
          {text}
        </span>
        {/* No run says when it started: no time rather than a wrong one. */}
        {since !== undefined && (
          <span className="shrink-0 tabular-nums opacity-70">{formatElapsed(now - since)}</span>
        )}
      </Pill>
    </div>
  )
}

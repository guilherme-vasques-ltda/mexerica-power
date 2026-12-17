import clsx from 'clsx'
import { ArrowLeft, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { AutonomyPanel } from './AutonomyPanel'
import { AutopilotPanel } from './AutopilotPanel'
import { botPresence, isTeammateBot } from './bot-presence'
import { BriefPanel } from './BriefPanel'
import { RouteEditor } from './RouteEditor'

import type { Autonomy, BergaBot } from './contract'

function presenceBadgeTone(tone: 'running' | 'warning' | 'danger') {
  if (tone === 'running') return 'bg-status-success/15 text-status-success'
  if (tone === 'warning') return 'bg-status-warning/15 text-status-warning'

  return 'bg-status-danger/15 text-status-danger'
}

function BotPlace({ bot, teammate }: { bot: BergaBot; teammate: boolean }) {
  if (teammate) {
    return (
      <p className="text-[12.5px] text-tertiary">
        {t("A teammate's Bot, reached through a group")}
      </p>
    )
  }
  const computer = [bot.runtime, bot.provider, bot.model].filter(Boolean).join(' · ')

  return (
    <div className="space-y-1 text-[12.5px]">
      {computer && (
        <p className="text-secondary">
          <span className="font-medium text-primary">{t('Computer')}:</span> {computer}
        </p>
      )}
      {bot.rule && (
        <p className="text-secondary">
          <span className="font-medium text-primary">{t('Rule')}:</span> {bot.rule}
        </p>
      )}
    </div>
  )
}

function Capabilities({ capabilities }: { capabilities: string[] }) {
  if (!capabilities.length) return null

  return (
    <ul aria-label={t('Capabilities')} className="flex flex-wrap gap-1.5">
      {capabilities.slice(0, 8).map((capability) => (
        <li
          key={capability}
          className="rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] text-secondary"
        >
          {capability}
        </li>
      ))}
    </ul>
  )
}

/** Compact horizontal strip of specialists: name, role and plain availability only. */
export function SpecialistsStrip({
  bots,
  selectedBotId,
  activeBotId,
  onSelectBot,
}: {
  bots: BergaBot[]
  selectedBotId?: string
  activeBotId: string
  onSelectBot: (botId: string) => void
}) {
  const available = bots.filter((bot) => bot.ready).length

  return (
    <section aria-label={t('Specialists')} className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-secondary">
          {t('Specialists')}
        </h2>
        {bots.length > 0 && (
          <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-secondary">
            {t('{available} of {total} available', { available, total: bots.length })}
          </span>
        )}
      </div>
      {bots.length > 0 ? (
        <ul className="grid grid-cols-1 gap-2.5 @[34rem]:grid-cols-2 @[54rem]:grid-cols-4">
          {bots.map((bot) => {
            const presence = botPresence(bot)
            const teammate = isTeammateBot(bot)
            const highlighted = selectedBotId === bot.botId || activeBotId === bot.botId

            return (
              <li key={bot.botId}>
                <button
                  type="button"
                  aria-current={selectedBotId === bot.botId || undefined}
                  onClick={() => onSelectBot(bot.botId)}
                  className={clsx(
                    'flex h-full w-full cursor-pointer flex-col gap-1.5 rounded-xl border p-3 text-left outline-none transition-colors',
                    'hover:border-line-control hover:bg-surface-sunken/50 focus-visible:ring-2 focus-visible:ring-line-focus',
                    bot.ready
                      ? 'border-line-control/70 bg-surface-raised'
                      : 'border-status-danger/30 bg-status-danger/5',
                    highlighted && 'ring-2 ring-action-primary/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[13.5px] font-semibold text-primary">
                      {bot.name || t('Untitled')}
                    </span>
                    <span
                      className={clsx(
                        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                        presenceBadgeTone(presence.tone),
                      )}
                    >
                      <StatusDot tone={presence.tone} label={presence.label} />
                      {presence.label}
                    </span>
                  </div>
                  {(bot.summary || teammate) && (
                    <span className="truncate text-[12px] text-secondary">
                      {bot.summary || t("A teammate's Bot, reached through a group")}
                    </span>
                  )}
                  {bot.unavailable && (
                    <span className="truncate text-[11.5px] font-medium text-status-warning">
                      {bot.unavailable}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-line-control/60 bg-surface-raised/60 px-4 py-3 text-[12.5px] text-secondary">
          {t(
            'No specialists yet. Tell Berga what you need: it suggests the first one and creates it only after you confirm.',
          )}
        </p>
      )}
    </section>
  )
}

/** Right-side drawer for one specialist's full technical details and routing rule. */
export function SpecialistDetail({
  bot,
  teamId,
  userId,
  onShowWork,
  onClose,
}: {
  bot: BergaBot
  teamId: string
  userId: string
  onShowWork: (botId: string) => void
  onClose: () => void
}) {
  const [routing, setRouting] = useState(false)
  const teammate = isTeammateBot(bot)
  const presence = botPresence(bot)

  return (
    <article aria-labelledby="berga-specialist-title" className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <IconButton
          label={t('Back to the list')}
          icon={<ArrowLeft aria-hidden />}
          onClick={onClose}
          className="@[56rem]:hidden"
        />
        <span
          className={clsx(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium',
            presenceBadgeTone(presence.tone),
          )}
        >
          <StatusDot tone={presence.tone} label={presence.label} />
          {presence.label}
        </span>
        <span className="flex-1" />
        <IconButton
          label={t('Close panel')}
          icon={<X aria-hidden />}
          onClick={onClose}
          className="hidden @[56rem]:inline-flex"
        />
      </div>
      <div>
        <h2 id="berga-specialist-title" className="text-[17px] font-semibold text-primary">
          {bot.name || t('Untitled')}
        </h2>
        {bot.summary && <p className="mt-1 text-[13px] text-secondary">{bot.summary}</p>}
        {bot.unavailable && (
          <p className="mt-2 rounded-lg border border-status-warning/30 bg-status-warning/10 px-3 py-2 text-[12.5px] text-status-warning">
            {bot.unavailable}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => onShowWork(bot.botId)}>
          {t('Show its work')}
        </Button>
        {!teammate && (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={routing}
            onClick={() => setRouting(!routing)}
          >
            {t('Computer and rule')}
          </Button>
        )}
      </div>
      <BotPlace bot={bot} teammate={teammate} />
      <Capabilities capabilities={bot.capabilities} />
      {routing && !teammate && <RouteEditor teamId={teamId} userId={userId} botId={bot.botId} />}
    </article>
  )
}

/** Right-side drawer holding automations, diagnostics and notice preferences out of the main view. */
export function TowerSettingsPanel({
  teamId,
  userId,
  autonomy,
  onOpenSession,
  onClose,
}: {
  teamId: string
  userId: string
  autonomy?: Autonomy
  onOpenSession: (sessionId: string) => void
  onClose: () => void
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2 border-b border-line-control/60 pb-3">
        <IconButton
          label={t('Back to the list')}
          icon={<ArrowLeft aria-hidden />}
          onClick={onClose}
          className="@[56rem]:hidden"
        />
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-primary">
          {t('Rules and notices')}
        </h2>
        <IconButton label={t('Close panel')} icon={<X aria-hidden />} onClick={onClose} />
      </div>
      {autonomy && (
        <AutonomyPanel
          autonomy={autonomy}
          teamId={teamId}
          userId={userId}
          onOpenSession={onOpenSession}
        />
      )}
      <AutopilotPanel teamId={teamId} userId={userId} onOpenSession={onOpenSession} />
      <BriefPanel teamId={teamId} userId={userId} onOpenSession={onOpenSession} />
    </div>
  )
}

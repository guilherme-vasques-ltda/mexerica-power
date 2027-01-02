import { ArrowRight } from 'lucide-react'

import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'

import { learningProgress } from './autonomy-labels'
import { BotFace } from './AutonomyIntro'
import { readLabel, shortTime } from './labels'

import type { Faces } from './AutonomyIntro'
import type { AutonomyLearning, BergaBot } from './contract'

const FIRST = 3

function LearningRow({ entry, faces }: { entry: AutonomyLearning; faces: Faces }) {
  const last = shortTime(entry.approvedAt.at(-1) ?? entry.changedAt)

  return (
    <li className="space-y-0.5 py-1.5 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-primary [overflow-wrap:anywhere]">
        {entry.kind === 'handoff' ? (
          <>
            <ArrowRight aria-hidden className="size-3.5 text-secondary rtl:rotate-180" />
            <span className="sr-only">{t('To')}</span>
            <BotFace bot={faces?.find((row) => isBotRow(row) && row.title === entry.target)} />
            <bdi>{entry.target}</bdi>
          </>
        ) : (
          readLabel(entry)
        )}
        <span className="ms-auto text-xs font-medium text-secondary">{t('Learning|approval')}</span>
      </div>
      <p className="text-xs tabular-nums text-secondary">
        {learningProgress(entry)}
        {last && <span className="whitespace-nowrap"> · {last}</span>}
      </p>
    </li>
  )
}

/** Requests still being counted, the closest to a suggestion first. Nothing to act on. */
export function AutonomyLearningList({
  entries,
  faces,
}: {
  entries: AutonomyLearning[]
  faces: Faces
}) {
  if (entries.length === 0) return null
  const row = (entry: AutonomyLearning) => (
    <LearningRow key={entry.id} entry={entry} faces={faces} />
  )
  const rest = entries.slice(FIRST)

  return (
    <div>
      <ul className="divide-y divide-line-control/40">{entries.slice(0, FIRST).map(row)}</ul>
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-secondary">
            {t('More being learned')} · {rest.length}
          </summary>
          <ul className="divide-y divide-line-control/40">{rest.map(row)}</ul>
        </details>
      )}
    </div>
  )
}

/** Own Bots without a record. It says nothing about how good they are. */
export function AutonomyNoRecord({
  bots,
  faces,
  days,
}: {
  bots: BergaBot[]
  faces: Faces
  days: number
}) {
  if (bots.length === 0) return null

  return (
    <section aria-label={t('No history yet|approval')} className="space-y-1.5 text-[12.5px]">
      <h3 className="text-[13px] font-semibold text-primary">{t('No history yet|approval')}</h3>
      <p className="text-secondary">
        {t('No request from these Bots to count in the last {days} days.', { days })}
      </p>
      <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
        {bots.map((bot) => (
          <li
            key={bot.botId}
            className="flex items-center gap-1.5 text-primary [overflow-wrap:anywhere]"
          >
            <BotFace bot={faces?.find((row) => row.sessionId === bot.botId)} />
            <bdi>{bot.name}</bdi>
          </li>
        ))}
      </ul>
    </section>
  )
}

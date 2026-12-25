import { BookOpen, Package } from 'lucide-react'

import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { providerName } from '../bot-packages/contract'
import { packageText } from '../bot-packages/texts'
import { useBotPackage } from '../bot-packages/use-bot-packages'
import { BotPacksSection } from '../bot-packs/BotPacksSection'
import { requestSettingsSection } from '../settings-link/openSettings'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { SectionFold } from './section-fold'

import type { BotPackage } from '../bot-packages/contract'

function Requirement({ provider, own }: { provider: string; own: BotPackage }) {
  const state = own.requirements.find((row) => row.provider === provider)?.state
  const status =
    state === 'ready'
      ? packageText.ready()
      : state === 'missing'
        ? t('Unavailable')
        : packageText.unread()

  return (
    <span className={state === 'ready' ? 'text-status-success' : 'text-status-warning'}>
      {providerName(provider)} · {status}
    </span>
  )
}

/** Installed package metadata, not the possibly newer catalog template. */
function PackageSkills({ teamId, bot }: { teamId: string; bot: string }) {
  const read = useBotPackage(teamId, bot, true)
  const own = read.data

  if (read.isPending)
    return (
      <p role="status" className="text-xs text-secondary">
        {t('Loading…')}
      </p>
    )
  if (read.isError)
    return <ReadFailed text={packageText.readFailed()} onRetry={() => void read.refetch()} />
  if (!own?.skills.length) return null

  return (
    <SummarySection title={`${packageText.section()} · ${own.skills.length}`}>
      <ul className="space-y-3">
        {own.skills.map((skill) => (
          <li key={skill.key} className="flex gap-2.5">
            <Package aria-hidden className="mt-0.5 size-4 shrink-0 text-status-success" />
            <div className="min-w-0 space-y-1 break-words text-xs">
              <p className="text-[13px] font-medium text-main" dir="auto">
                {skill.key}
              </p>
              <p className="text-secondary" dir="auto">
                {skill.description}
              </p>
              {skill.needs.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <span className="text-tertiary">{packageText.connections()}</span>
                  {skill.needs.map((provider) => (
                    <Requirement key={provider} provider={provider} own={own} />
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </SummarySection>
  )
}

/** Owner-only. A personal library follows the person, never an individual Bot. */
export function BotSkills({
  teamId,
  bot,
  builtIn,
}: {
  teamId: string
  bot: string
  builtIn: boolean
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-44 flex-1 text-[13px] text-secondary">
          {builtIn
            ? t('The built-in AI does not load these skills.')
            : t('Personal skills apply to your own turns with Claude Code.')}
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => requestSettingsSection('workspace.skills')}
        >
          <BookOpen aria-hidden className="size-4" />
          {t('Manage skills')}
        </Button>
      </div>
      <SectionFold value="open">
        <PackageSkills teamId={teamId} bot={bot} />
        <BotPacksSection teamId={teamId} bot={bot} owned view="skills" />
      </SectionFold>
    </>
  )
}

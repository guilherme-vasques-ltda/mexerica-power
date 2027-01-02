// In a skill's pane: whether it really helps, by a test the person asks for.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { quotaWindowLabel } from '../../lib/runtimeQuota'
import { Gomos } from '../skill-verdict/Gomos'

import { AnswersDialog } from './AnswersDialog'
import { RunDialog } from './RunDialog'
import { StartDialog } from './StartDialog'
import { conclusionText, trialFailureText } from './texts'
import { useSkillTrial } from './useSkillTrial'

import type { SkillTrial } from '../../../shared/mexerica/skill-trial.ts'
import type { SkillScope } from '../../api'

const percent = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 1 })

function Spent({ trial: { ai, spent } }: { trial: SkillTrial }) {
  if (!spent)
    return (
      <p>
        {t('Waiting for {name} to say how much was used. It takes some minutes.', { name: ai })}
      </p>
    )
  if (spent.length === 0)
    return <p>{t('It was not possible to measure how much this test used.')}</p>

  return (
    <>
      {spent.map((window) => (
        <p key={window.id}>
          {t('{limit}: from {from}% to {to}% of the limit.', {
            limit: quotaWindowLabel({ ...window, usedPercent: window.to, resetsAt: null }),
            from: percent(window.from),
            to: percent(window.to),
          })}
        </p>
      ))}
      <p>{t('This is the use of the whole account at that time, not only of this test.')}</p>
    </>
  )
}

function Result({ trial }: { trial: SkillTrial }) {
  const total = trial.cases.length
  const { with: helped, without } = trial.score ?? { with: 0, without: 0 }
  const count = (n: number) => ({ count: String(n), total: String(total) })

  return (
    <>
      <div className="flex items-center gap-3">
        <Gomos done={helped} total={total} />
        <span className="text-[13px] font-semibold text-main">
          {t('With the skill: {count} of {total} right', count(helped))}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Gomos done={without} total={total} />
        <span className="text-[13px] font-semibold text-main">
          {t('Without it: {count} of {total}', count(without))}
        </span>
      </div>
      <p className="text-[13px] leading-5 text-main">{conclusionText(trial)}</p>
    </>
  )
}

const stateText = ({ status, failure }: SkillTrial) => {
  if (status === 'running') return t('The test is running.')

  return status === 'marking'
    ? t('The answers are ready. Say which ones are right.')
    : trialFailureText(failure)
}

export function SkillTrialSection({
  teamId,
  scope,
  name,
}: {
  teamId: string
  scope: SkillScope
  name: string
}) {
  const { offer, pending, start, stop, resume, mark } = useSkillTrial(teamId, scope, name)
  const [open, setOpen] = useState<'start' | 'trial' | null>(null)

  if (!offer) return null
  const { item, changed } = offer
  const close = () => setOpen(null)
  const finished = item?.status === 'finished'
  const again = finished || item?.status === 'stopped'

  return (
    <section className="space-y-2.5">
      <div className="text-[11px] uppercase tracking-wide text-tertiary">
        {t('Does it really help?')}
      </div>
      {!item && (
        <p className="text-[12.5px] leading-5 text-secondary">
          {t('Compare the answers of your AI with this skill and without it.')}
        </p>
      )}
      {item && finished && <Result trial={item} />}
      {item && !finished && (
        <p className="text-[12.5px] leading-5 text-secondary">{stateText(item)}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {item && (
          <Button type="button" size="sm" variant="secondary" onClick={() => setOpen('trial')}>
            {finished ? t('See answers') : t('Open')}
          </Button>
        )}
        {(!item || again) && (
          <Button
            type="button"
            size="sm"
            variant={item ? 'ghost' : 'secondary'}
            onClick={() => setOpen('start')}
          >
            {item ? t('Test again') : t('Test the skill')}
          </Button>
        )}
      </div>
      {item && finished && (
        <div className="space-y-0.5 text-[12px] leading-5 text-tertiary">
          <p>
            {t('Tested with {name}, {date}.', {
              name: item.ai,
              date: new Date(item.createdAt).toLocaleString(locale, {
                dateStyle: 'short',
                timeStyle: 'short',
              }),
            })}
          </p>
          {changed && <p>{t('The skill changed after this test.')}</p>}
          <Spent trial={item} />
        </div>
      )}
      {open === 'start' && (
        <StartDialog
          skill={name}
          offer={offer}
          pending={pending}
          onStart={(...request) =>
            void start(...request).then(
              () => setOpen('trial'),
              () => {},
            )
          }
          onClose={close}
        />
      )}
      {open === 'trial' && item && (item.status === 'running' || item.status === 'stopped') && (
        <RunDialog trial={item} pending={pending} onStop={stop} onResume={resume} onClose={close} />
      )}
      {open === 'trial' && item && (item.status === 'marking' || finished) && (
        <AnswersDialog key={item.id} trial={item} pending={pending} onMark={mark} onClose={close} />
      )}
    </section>
  )
}

// Before a skill comes in: whether it is good to use, why, where that is, and which AIs load it.
import clsx from 'clsx'
import { Check, ChevronDown, CircleCheck, OctagonX, TriangleAlert, X } from 'lucide-react'
import { useId, useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Button } from '../../components/ui/button'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { locale, t } from '../../i18n'
import { agentProvider } from '../../types/runtime'
import { skillProblemText } from '../skill-problem'

import { skillLoads } from './loads'
import { skillReasonText } from './reasons'
import { verdictOf } from '../../../shared/mexerica/skill-verdict.ts'

import type {
  CheckedSkill,
  SkillNote,
  SkillVerdict,
} from '../../../shared/mexerica/skill-verdict.ts'

const TONES = {
  ok: { Icon: CircleCheck, ink: 'text-status-success', fill: 'bg-status-success/10' },
  attention: { Icon: TriangleAlert, ink: 'text-status-warning', fill: 'bg-status-warning/10' },
  refused: { Icon: OctagonX, ink: 'text-status-danger', fill: 'bg-status-danger/10' },
}

function verdictWord(verdict: SkillVerdict) {
  if (verdict === 'ok') return t('Good to use')

  return verdict === 'attention' ? t('Attention') : t('Not recommended')
}

function reasonsOf({ problem, notes = [] }: CheckedSkill): string[] {
  const codes = [...(problem?.reason ? [problem.reason] : []), ...notes.map(({ code }) => code)]

  if (codes.length === 0 && problem) return [skillProblemText(problem.code)]

  const texts = codes.flatMap((code) =>
    code === 'remote_execution' || code === 'runs_remote_code'
      ? [skillReasonText(code), t('That program can change later.')]
      : [skillReasonText(code)],
  )

  return [...new Set(texts)]
}

/** One line for a list: the word and the first reason. */
export function SkillVerdictLine({ skill }: { skill: CheckedSkill }) {
  const verdict = verdictOf(skill)

  if (!verdict || verdict === 'ok') return null
  const { Icon, ink } = TONES[verdict]

  return (
    <span className="flex items-start gap-1 text-secondary">
      <Icon className={clsx('mt-px h-3.5 w-3.5 shrink-0', ink)} strokeWidth={2} />
      <span>
        <span className="font-medium text-main">{verdictWord(verdict)}.</span> {reasonsOf(skill)[0]}
      </span>
    </span>
  )
}

function Places({ id, notes }: { id: string; notes: readonly SkillNote[] }) {
  return (
    <ul id={id} className="mt-3 flex flex-col gap-2">
      {notes.map(({ code, path, line, text }) => (
        <li key={`${code} ${path}`} className="rounded-md bg-surface-sheet px-2.5 py-2">
          <div className="text-[12px] text-secondary">
            {line
              ? t('{file}, line {line}', { file: path, line: String(line) })
              : t('In {file}', { file: path })}
          </div>
          {text && (
            <pre
              dir="ltr"
              className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] text-main"
            >
              {text}
            </pre>
          )}
        </li>
      ))}
    </ul>
  )
}

function Gomos({ done, total }: { done: number; total: number }) {
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <svg key={i} viewBox="2 10 28 15" className="h-2.5 w-5 shrink-0">
          <path
            d="M3 11h26a13 13 0 0 1-26 0Z"
            className={i < done ? 'fill-line-brand' : 'fill-current text-tertiary/50'}
          />
          <path
            d="M6 13h8.6v8.2A10 10 0 0 1 6 13Zm11.4 0H26a10 10 0 0 1-8.6 8.2Z"
            className={i < done ? 'fill-avatar-white/60' : 'fill-surface-sheet/70'}
          />
        </svg>
      ))}
    </span>
  )
}

function WhereItLoads({ teamId, name, brief }: { teamId: string; name: string; brief: boolean }) {
  const { instances } = useRuntimeInstances(teamId)
  const rows = skillLoads(
    name,
    instances.map(({ provider }) => provider),
  )
  const done = rows.filter(({ loads }) => loads).length

  if (rows.length === 0) return null
  if (brief && done === rows.length)
    return (
      <p className="mt-3 text-[12.5px] leading-5 text-secondary">
        {t('Works in {names}.', {
          names: new Intl.ListFormat(locale).format(
            rows.map(({ provider }) => agentProvider(provider).label),
          ),
        })}
      </p>
    )

  return (
    <div className="mt-6 text-[13px]">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-main">
          {t('Works in {count} of {total} AIs', {
            count: String(done),
            total: String(rows.length),
          })}
        </span>
        <Gomos done={done} total={rows.length} />
      </div>
      <ul className="mt-1.5">
        {rows.map(({ provider, loads }) => (
          <li key={provider} className="flex h-8 items-center gap-2">
            <AgentProviderIcon provider={provider} className="h-4 w-4 shrink-0" />
            <span className="text-main">{agentProvider(provider).label}</span>
            <span className="ms-auto flex items-center gap-1.5 text-[12px] text-secondary">
              {loads ? (
                <Check className="h-3.5 w-3.5 text-status-success" strokeWidth={2.4} />
              ) : (
                <X className="h-3.5 w-3.5 text-status-danger" strokeWidth={2.4} />
              )}
              {loads ? t('Works') : t('Does not load: the name is too long')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function SkillVerdictCard({ teamId, skill }: { teamId: string; skill: CheckedSkill }) {
  const [open, setOpen] = useState(false)
  const places = useId()
  const verdict = verdictOf(skill)
  const notes = skill.notes ?? []

  if (!verdict)
    return skill.problem ? (
      <p className="text-[13px] text-secondary">{skillProblemText(skill.problem.code)}</p>
    ) : (
      <WhereItLoads teamId={teamId} name={skill.name} brief />
    )
  const { Icon, ink, fill } = TONES[verdict]

  return (
    <div>
      <section className={clsx('rounded-lg px-3 py-3', fill)}>
        <div className="flex items-start gap-3">
          <Icon className={clsx('h-5 w-5 shrink-0', ink)} strokeWidth={2} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-semibold leading-5 text-main">
                {verdictWord(verdict)}
              </h3>
              {notes.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  className="-my-0.5"
                  aria-expanded={open}
                  aria-controls={places}
                  onClick={() => setOpen(!open)}
                >
                  {t('See where')}
                  <ChevronDown
                    className={clsx(
                      'h-3.5 w-3.5 transition-transform motion-reduce:transition-none',
                      open && 'rotate-180',
                    )}
                    strokeWidth={2}
                  />
                </Button>
              )}
            </div>
            <div className="mt-1.5 space-y-1 text-[13px] leading-5 text-main">
              {verdict === 'ok' ? (
                <p>{t('No problems found.')}</p>
              ) : (
                reasonsOf(skill).map((reason) => <p key={reason}>{reason}</p>)
              )}
            </div>
            {open && <Places id={places} notes={notes} />}
          </div>
        </div>
      </section>
      {verdict === 'refused' ? (
        <p className="mt-3 text-[12.5px] leading-5 text-secondary">
          {t('That is why it cannot be installed.')}
        </p>
      ) : (
        <WhereItLoads teamId={teamId} name={skill.name} brief={verdict === 'ok'} />
      )}
    </div>
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import {
  targetText,
  editableSteps,
  eligibleDestinations,
  providerNames,
  safePluginLink,
  validSteps,
  statusText,
  foreignLinks,
} from './model'
import { PlanApproval, PlanHeader } from './PlanApproval'
import './plugins.css'

import type { Destination, Plan, PluginOp, StepInput } from './contract'

export function PluginPlanCard({
  plan,
  destinations,
  busy,
  stale = false,
  onOperation,
}: {
  plan: Plan
  destinations: Destination[]
  busy: boolean
  stale?: boolean
  onOperation: (op: PluginOp) => Promise<unknown>
}) {
  const [steps, setSteps] = useState(() => editableSteps(plan))
  const [follow, setFollow] = useState<number | null>(null)
  const [prompt, setPrompt] = useState('')
  const [result, setResult] = useState(false)
  const [stop, setStop] = useState<number | null>(null)
  const draft = plan.state === 'draft'
  const eligible = eligibleDestinations(destinations, plan)
  const dirty = JSON.stringify(steps) !== JSON.stringify(editableSteps(plan))
  const valid = validSteps(steps, destinations, plan)
  const change = (index: number, patch: Partial<StepInput>) =>
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, ...patch } : step)))
  const run = (op: PluginOp) => {
    void onOperation(op).catch(() => {})
  }

  return (
    <article className="plugin-plan" aria-label={t('Development plan')} data-plugin-plan={plan.id}>
      <PlanHeader plan={plan} busy={busy} run={run} />
      {draft && plan.readOverview && <ReadOverviewNotice steps={steps} />}
      <ol className="space-y-4">
        {steps.map((step, index) => {
          const saved = plan.steps[index]
          const destination = destinations.find((item) => item.id === step.destination)
          const link = safePluginLink(saved?.remote?.url)
          const pr = safePluginLink(saved?.remote?.pr)
          const canAct =
            destination?.grants[plan.botId] === 'approve' &&
            plan.state !== 'draft' &&
            plan.action !== 'stop' &&
            saved?.status !== 'unknown'
          const permanent = destination?.target.provider === 'devin'

          return (
            <li key={index} className="plugin-step">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`${plan.id}-${index}-owner`} className="font-medium">
                  {t('Step {number}', { number: index + 1 })}
                </label>
                {draft && !plan.action ? (
                  <AppSelect
                    id={`${plan.id}-${index}-owner`}
                    ariaLabel={t('Responsible for step {number}', { number: index + 1 })}
                    value={step.destination}
                    disabled={busy}
                    placeholder={t('Choose a responsible service')}
                    className="min-w-0 max-w-full"
                    size="sm"
                    onValueChange={(value) => change(index, { destination: value, result: false })}
                    options={[
                      { value: 'local', label: `Mexerica · ${t('Local')}` },
                      ...eligible.map((item) => ({
                        value: item.id,
                        label: `${providerNames[item.target.provider]} · ${item.name}`,
                      })),
                    ]}
                  />
                ) : (
                  <span className="text-sm text-secondary">{saved?.label ?? 'Mexerica'}</span>
                )}
              </div>
              {draft && destination && (
                <p className="text-sm text-secondary">
                  {destination.detail} · {targetText(destination.target)}
                  {destination.target.acuLimit !== undefined
                    ? ` · ${t('Limit: {count} ACUs', { count: destination.target.acuLimit })}`
                    : ''}
                </p>
              )}
              {draft && plan.action !== 'stop' ? (
                <textarea
                  aria-label={t('Instructions for step {number}', { number: index + 1 })}
                  value={step.prompt}
                  maxLength={8000}
                  rows={3}
                  disabled={busy}
                  onChange={(event) => change(index, { prompt: event.target.value })}
                />
              ) : (
                <p className="whitespace-pre-wrap text-sm">{step.prompt}</p>
              )}
              {draft && !plan.action && index > 0 && (
                <label className="flex items-center gap-2 text-sm text-secondary">
                  {t('Start')}
                  <AppSelect
                    value={step.after === undefined ? 'parallel' : String(step.after)}
                    disabled={busy}
                    ariaLabel={t('Start')}
                    size="sm"
                    className="min-w-0"
                    onValueChange={(value) =>
                      change(index, { after: value === 'parallel' ? undefined : Number(value) })
                    }
                    options={[
                      { value: 'parallel', label: t('In parallel (independent work)') },
                      ...steps.slice(0, index).map((_, previous) => ({
                        value: String(previous),
                        label: t('After step {number}', { number: previous + 1 }),
                      })),
                    ]}
                  />
                </label>
              )}
              {draft && step.destination !== 'local' && plan.action !== 'stop' && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={step.result}
                    disabled={busy}
                    onChange={(event) => change(index, { result: event.target.checked })}
                  />
                  {t('Allow the Bot to read this step’s result')}
                </label>
              )}
              {!draft && saved && (
                <>
                  <p className="text-sm text-secondary" role="status">
                    {statusText[saved.status]}
                    {!link && saved.remote?.id ? ' · ' + saved.remote.id : ''}
                    {saved.after !== undefined
                      ? ` · ${t('After step {number}', { number: saved.after + 1 })}`
                      : ''}
                  </p>
                  {saved.error && (
                    <p role="alert" className="text-sm text-error">
                      {saved.error}
                    </p>
                  )}
                  {step.result && saved.remote?.summary && (
                    <p className="whitespace-pre-wrap text-sm">{saved.remote.summary}</p>
                  )}
                  <div className="flex flex-wrap gap-3 text-sm">
                    {link && (
                      <a href={link} target="_blank" rel="noreferrer">
                        {t('Open in service')} ↗
                      </a>
                    )}
                    {step.result && pr && (
                      <a href={pr} target="_blank" rel="noreferrer">
                        {t('Review changes')} ↗
                      </a>
                    )}
                    {canAct &&
                      saved.remote &&
                      destination.actions.includes('followUp') &&
                      !(permanent && saved.status === 'stopped') &&
                      !(
                        destination.target.provider === 'cursor' &&
                        ['running', 'waiting'].includes(saved.status)
                      ) && (
                        <button
                          disabled={busy || stale}
                          onClick={() => {
                            setFollow(index)
                            setPrompt('')
                            setResult(false)
                          }}
                        >
                          {t('New instruction')}
                        </button>
                      )}
                    {canAct &&
                      saved.remote &&
                      ['running', 'waiting'].includes(saved.status) &&
                      destination.actions.includes('stop') && (
                        <button disabled={busy || stale} onClick={() => setStop(index)}>
                          {permanent ? t('Terminate permanently') : t('Interrupt')}
                        </button>
                      )}
                  </div>
                  {stop === index && (
                    <div className="plugin-notice">
                      <p>
                        {permanent
                          ? t(
                              'This permanently terminates the Devin session. It cannot be resumed.',
                            )
                          : t(
                              'Interrupt this work? Work already performed remains in the service.',
                            )}
                      </p>
                      <div className="flex gap-3">
                        <button
                          className="plugin-button"
                          disabled={busy}
                          onClick={() => {
                            run({ kind: 'stop', id: plan.id, index })
                            setStop(null)
                          }}
                        >
                          {t('Prepare interruption')}
                        </button>
                        <button onClick={() => setStop(null)}>{t('Back')}</button>
                      </div>
                    </div>
                  )}
                  {follow === index && (
                    <div className="space-y-2">
                      <textarea
                        aria-label={t('New instruction')}
                        value={prompt}
                        maxLength={8000}
                        onChange={(event) => setPrompt(event.target.value)}
                      />
                      <p className="text-sm text-secondary">
                        {t(
                          'A new instruction may resume work and consume credits. Review the new card before sending.',
                        )}
                      </p>
                      <label className="flex gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={result}
                          onChange={(event) => setResult(event.target.checked)}
                        />
                        {t('Allow the Bot to read this step’s result')}
                      </label>
                      <button
                        className="plugin-button"
                        disabled={busy || !prompt.trim()}
                        onClick={() => {
                          void onOperation({ kind: 'followUp', id: plan.id, index, prompt, result })
                            .then(() => setFollow(null))
                            .catch(() => {})
                        }}
                      >
                        {t('Prepare instruction')}
                      </button>
                      <button onClick={() => setFollow(null)}>{t('Back')}</button>
                    </div>
                  )}
                </>
              )}
            </li>
          )
        })}
      </ol>
      {draft && (
        <PlanApproval
          {...{ plan, steps, setSteps, destinations, busy, stale, dirty, valid, run }}
        />
      )}
    </article>
  )
}

/** A card the Bot wrote after reading conversations of a project: check it, links first. */
function ReadOverviewNotice({ steps }: { steps: StepInput[] }) {
  const links = foreignLinks(steps.map((step) => step.prompt).join('\n'))

  return (
    <div className="plugin-notice plugin-warning" role="note">
      <p>
        {t(
          'This request was put together after reading conversations of a project. Check the text.',
        )}
      </p>
      {links.length > 0 && (
        <>
          <p className="mt-2 font-medium">{t('Links outside GitHub in this request:')}</p>
          <ul className="mt-1 list-disc pl-5">
            {links.map((link) => (
              <li key={link}>
                <mark className="plugin-link-mark">{link}</mark>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

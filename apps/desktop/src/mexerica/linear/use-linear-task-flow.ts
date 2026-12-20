import { useState } from 'react'

import { validLinearTaskRequest } from '../../../shared/mexerica/linear-task.ts'
import { t } from '../../i18n/index.ts'

import { linearTaskProblem } from './task-copy.ts'

import type { LinearTaskOption, LinearTaskPreview } from '../../../shared/mexerica/linear-task.ts'
import type { useLinearTask } from './use-linear-task.ts'

type Draft = Extract<LinearTaskPreview, { kind: 'draft' }>
export type LinearTaskFields = {
  request: string
  projectId: string
  botId: string
  moveIssue: boolean
}
export type LinearTaskStep =
  | { kind: 'no-account' }
  | { kind: 'checking' }
  | { kind: 'existing'; sessionId: string }
  | { kind: 'draft'; preview: Draft }
  | { kind: 'stopped'; text: string; check: boolean }
  | { kind: 'unsure'; sessionId: string }

const pick = (current: string, options: LinearTaskOption[]) =>
  options.some((option) => option.id === current) ? current : (options[0]?.id ?? '')

const fresh = (): LinearTaskFields => ({
  request: t('Work on this issue and tell me what you changed.'),
  projectId: '',
  botId: '',
  moveIssue: true,
})

/**
 * The steps of starting a private Task from a Linear issue. Nothing is written until `start`;
 * checking again keeps what the person typed, and changing the account throws the check away.
 */
export function useLinearTaskFlow(
  task: ReturnType<typeof useLinearTask>,
  onStarted: (sessionId: string) => void,
) {
  const [accountId, setAccountId] = useState('')
  const [step, setStep] = useState<LinearTaskStep>({ kind: 'checking' })
  const [fields, setFields] = useState(fresh)
  const [problem, setProblem] = useState<string | null>(null)

  const check = async (id: string) => {
    setAccountId(id)
    setProblem(null)
    if (!id) return setStep({ kind: 'no-account' })
    setStep({ kind: 'checking' })
    try {
      const preview = await task.preview(id)

      if (!preview) return
      if (preview.kind === 'existing')
        return setStep({ kind: 'existing', sessionId: preview.sessionId })
      setFields((now) => ({
        ...now,
        projectId: pick(now.projectId, preview.projects),
        botId: pick(now.botId, preview.bots),
      }))
      setStep({ kind: 'draft', preview })
    } catch (err) {
      const { text, next } = linearTaskProblem(err)

      setStep({ kind: 'stopped', text, check: next !== 'stop' })
    }
  }

  const open = () => {
    setFields(fresh())
    void check(task.accounts[0]?.id ?? '')
  }

  const ready =
    step.kind === 'draft' &&
    validLinearTaskRequest(fields.request) &&
    fields.projectId !== '' &&
    fields.botId !== ''

  const start = async () => {
    if (step.kind !== 'draft' || !ready || task.sending) return
    setProblem(null)
    try {
      const result = await task.confirm({ draft: step.preview.draft, accountId, ...fields })

      if (!result) return
      if (result.kind === 'started' && ['unavailable', 'uncertain'].includes(result.linear))
        return setStep({ kind: 'unsure', sessionId: result.sessionId })
      onStarted(result.sessionId)
    } catch (err) {
      const { text, next } = linearTaskProblem(err)

      if (next === 'retry') setProblem(text)
      else setStep({ kind: 'stopped', text, check: next === 'check' })
    }
  }

  return {
    accountId,
    step,
    fields,
    problem,
    ready,
    open,
    check,
    start,
    edit: (change: Partial<LinearTaskFields>) => setFields((now) => ({ ...now, ...change })),
  }
}

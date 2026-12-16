import { CircleCheck, CircleX, LoaderCircle } from 'lucide-react'

import { OPENROUTER_DECISION_MODELS } from '../../../../../packages/skyberga/src/v1.3.ts'
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { ConnectionTest } from './bridge.ts'
import type { SkyKey } from './copy.ts'

export type TestState = 'idle' | 'testing' | ConnectionTest

const REASONS: Record<Extract<ConnectionTest, { ok: false }>['reason'], SkyKey> = {
  offline: 'No answer',
  invalid_key: 'Key refused',
  gemini_invalid_key: 'Key refused',
  missing_key: 'Key missing',
  budget_exhausted: 'Monthly limit reached',
  consent_required: 'Your permission is missing',
}

/** The answer of a connection test: what worked, or the reason in a few words and its code. */
export function TestResult({ state }: { state: TestState }) {
  if (state === 'idle' || state === 'testing') return null
  if (state.ok)
    return (
      <p role="status" className="flex items-center gap-1.5 text-[12px] text-status-success">
        <CircleCheck aria-hidden size={14} className="shrink-0" />
        {state.model
          ? sky('Connection working · {model} answered in {ms} ms', {
              model:
                state.model === OPENROUTER_DECISION_MODELS[1]
                  ? sky('Gemini Decision 2')
                  : state.model,
              ms: Math.round(state.latencyMs),
            })
          : sky('Connection working · answered in {ms} ms', { ms: Math.round(state.latencyMs) })}
      </p>
    )
  const reason = sky(REASONS[state.reason])

  return (
    <p role="alert" className="flex items-center gap-1.5 text-[12px] text-status-danger">
      <CircleX aria-hidden size={14} className="shrink-0" />
      {state.status === undefined
        ? reason
        : sky('{reason} · {code}', { reason, code: state.status })}
    </p>
  )
}

export function TestButton({
  state,
  disabled,
  onTest,
}: {
  state: TestState
  disabled: boolean
  onTest: () => void
}) {
  const testing = state === 'testing'

  return (
    <Button size="sm" variant="secondary" disabled={disabled || testing} onClick={onTest}>
      {testing && (
        <LoaderCircle aria-hidden size={13} className="animate-spin motion-reduce:animate-none" />
      )}
      {sky(testing ? 'Testing…' : 'Test connection')}
    </Button>
  )
}

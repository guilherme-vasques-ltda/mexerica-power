import { useRef, useState } from 'react'

import {
  isJevKeySource,
  JEV_MODELS,
  OPENROUTER_DECISION_MODELS,
} from '../../../../../packages/skyberga/src/v1.3.ts'
import type { OpenRouterDecisionModel } from '../../../../../packages/skyberga/src/v1.3.ts'

import { Button } from '../../components/ui/button'
import { sky, skyLanguage } from './copy.ts'
import { isDirectSource, keyView, sourceKeyMissing, sourceStatus } from './jev-view.ts'
import { selectedOpenRouterModel } from './settings-shape.ts'
import { JevConsent } from './JevConsent'
import { JevKey } from './JevKey'
import { LearnMore } from './LearnMore'
import { JevOptions } from './JevOptions'
import { JevStatusLine } from './JevStatusLine'
import { TestButton, TestResult } from './JevTest'

import type {
  ConnectionTest,
  JevKeySource,
  JevSource as Source,
  SkybergaSettingsState,
} from './bridge.ts'
import type { DirectSource } from './jev-view.ts'
import type { TestState } from './JevTest'

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat(skyLanguage(), { style: 'currency', currency }).format(cents / 100)
}

/** This month's Mexerica Cloud spend against its limit, when main knows it. */
function Spend({ spend }: { spend: NonNullable<SkybergaSettingsState['cloudSpend']> }) {
  const ratio = spend.capCents > 0 ? Math.min(1, spend.spentCents / spend.capCents) : 0
  const text = sky('{spent} of {cap} this month', {
    spent: money(spend.spentCents, spend.currency),
    cap: money(spend.capCents, spend.currency),
  })

  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-label={sky('Spending this month')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuetext={text}
        className="h-1 overflow-hidden rounded-full bg-surface-muted"
      >
        <span
          className="block h-full rounded-full bg-action-primary"
          style={{ width: `${String(ratio * 100)}%` }}
        />
      </div>
      <p className="text-[12px] tabular-nums text-tertiary">{text}</p>
    </div>
  )
}

/**
 * Where quick decisions come from: Mexerica Cloud, or the person's own key for TypeSafe,
 * OpenRouter, Gemini Decisions or OpenAI Decisions. It is one of the five, by the person's
 * choice only, and the one in use is marked on its own option. A test is its own explicit
 * step: it calls the chosen source and no other, never follows from saving a key, and never
 * runs without consent, and its result speaks only for the key it was asked with: a key saved
 * since drops it. The warning about no silent switching never leaves the page.
 */
export function JevSource({
  settings,
  sources,
  disabled,
  onSource,
  onOpenRouterModel,
  onConsent,
  onAskKey,
  onReuse,
  onTest,
}: {
  settings: SkybergaSettingsState
  /** The sources this surface offers. All five unless said otherwise. */
  sources?: readonly Source[]
  disabled: boolean
  onSource: (source: Source) => void
  onOpenRouterModel: (model: OpenRouterDecisionModel) => void
  onConsent: (consent: boolean) => void
  /** Opens main's key window for that source. Resolves when it closes: true if a key was saved. */
  onAskKey: (source: JevKeySource) => Promise<boolean>
  /** Asks main to use, or to stop using, the key Mexerica already holds for that source. */
  onReuse: (source: DirectSource, on: boolean) => void
  onTest: (source: Source) => Promise<ConnectionTest>
}) {
  const [test, setTest] = useState<{ of: string; state: TestState }>({ of: '', state: 'idle' })
  const [asking, setAsking] = useState(false)
  // Counts the tests asked. A test answers only if no newer one was asked after it.
  const runs = useRef(0)
  const { source, consent } = settings.decision
  const routerModel = source === 'openrouter' ? selectedOpenRouterModel(settings) : undefined
  const missingKey = sourceKeyMissing(settings)
  const view = keyView(settings)
  // A result speaks for the source, its key and the consent it was asked under, and no other.
  const tested = `${source}/${routerModel ?? ''}/${view.kind}/${String(consent)}`
  const shown = test.of === tested ? test.state : 'idle'

  // Once any of these changes, the result is dropped for good, a test still on its way
  // included: going back to the same source does not bring an old answer back.
  if (test.of !== '' && test.of !== tested) setTest({ of: '', state: 'idle' })

  async function runTest() {
    const mine = ++runs.current

    setTest({ of: tested, state: 'testing' })
    const state = await onTest(source).catch((): ConnectionTest => ({
      ok: false,
      reason: 'offline',
    }))

    // A newer test was asked meanwhile: this answer is not that test's.
    if (runs.current !== mine) return
    if (routerModel && state.ok && state.model !== undefined && state.model !== routerModel) {
      setTest({ of: '', state: 'idle' })

      return
    }
    setTest((kept) =>
      kept.of === tested && kept.state === 'testing' ? { of: tested, state } : kept,
    )
  }

  async function askKey(of: JevKeySource) {
    setAsking(true)
    // Saving a key calls no source. The person tests it, if they want, with the button below.
    const saved = await onAskKey(of).catch(() => false)

    // A key saved in that window is another key. What was tested, or is still being tested,
    // was the old one: its result is dropped and never shown as this key working.
    if (saved) setTest({ of: '', state: 'idle' })
    setAsking(false)
  }

  return (
    <>
      <div className="space-y-2.5 px-4 py-3">
        <JevStatusLine settings={settings} />
        <JevOptions
          settings={settings}
          sources={sources}
          disabled={disabled}
          inUse={sourceStatus(settings, sky).inUse}
          onSource={onSource}
        />
        {source === 'cloud' && settings.cloudSpend && <Spend spend={settings.cloudSpend} />}
        {source === 'cloud' && !settings.cloudSpend && (
          <p className="text-[12px] text-tertiary">
            {sky('I could not read this month’s spending.')}
          </p>
        )}
        {routerModel && (
          <div
            role="group"
            aria-label={sky('OpenRouter model')}
            className="flex flex-wrap items-center gap-2"
          >
            <span className="text-[12px] text-secondary">{sky('OpenRouter model')}</span>
            {OPENROUTER_DECISION_MODELS.map((model) => (
              <Button
                key={model}
                size="sm"
                variant={model === routerModel ? 'primary' : 'secondary'}
                aria-pressed={model === routerModel}
                disabled={disabled}
                onClick={() => {
                  if (routerModel === model) return
                  runs.current++
                  setTest({ of: '', state: 'idle' })
                  onOpenRouterModel(model)
                }}
              >
                {sky(model === JEV_MODELS.openrouter ? 'Jev (TypeSafe)' : 'Gemini Decision 2')}
              </Button>
            ))}
            <span className="basis-full text-[12px] text-tertiary">
              {sky('Only models made for decisions are listed.')}
            </span>
          </div>
        )}
        {isJevKeySource(source) && (
          <JevKey
            openrouterModel={routerModel}
            source={source}
            view={view}
            consent={consent}
            disabled={disabled}
            asking={asking}
            onAsk={() => void askKey(source)}
            onReuse={(on) => {
              // Asked only for the chosen source, and only by this click.
              if (isDirectSource(source)) onReuse(source, on)
            }}
            onCloud={() => onSource('cloud')}
          />
        )}
        {missingKey && consent && (
          <p role="status" className="text-[12px] font-semibold text-status-warning">
            {sky(
              'The key is missing. Until then Skyberga decides only with what this Mac resolves.',
            )}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <TestButton
            state={shown}
            disabled={disabled || !consent || missingKey}
            onTest={() => void runTest()}
          />
          <TestResult state={shown} />
        </div>
        <LearnMore>
          <p role="note">
            {sky('No silent switching.')}{' '}
            {sky(
              'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.',
            )}
          </p>
          <p>
            {sky(
              'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.',
            )}
          </p>
        </LearnMore>
      </div>
      <JevConsent
        source={source}
        consent={consent}
        // A key Mexerica already holds is asked for only after the permission: it does not lock it.
        disabled={
          disabled || (missingKey && !consent && !(view.kind === 'none' && view.offer === 'reuse'))
        }
        onChange={onConsent}
      />
    </>
  )
}

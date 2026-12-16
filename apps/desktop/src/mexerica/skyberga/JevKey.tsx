import { TriangleAlert } from 'lucide-react'

import { JEV_MODELS } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { OpenRouterDecisionModel } from '../../../../../packages/skyberga/src/v1.3.ts'
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import { FOUND_COPY, isDirectSource } from './jev-view.ts'

import type { JevKeySource } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { KeyView } from './jev-view.ts'

type KeyCopy = { title: SkyKey; add: SkyKey; replace: SkyKey; slot?: string }

const KEY_COPY: Record<JevKeySource, KeyCopy> = {
  byok: {
    title: 'TypeSafe key',
    // The name the TypeSafe key has always had here. It names the slot, never the value.
    slot: 'TYPESAFE_API_KEY',
    add: 'Add the TypeSafe key',
    replace: 'Replace the TypeSafe key',
  },
  openrouter: {
    title: 'OpenRouter key',
    add: 'Add the OpenRouter key',
    replace: 'Replace the OpenRouter key',
  },
  gemini: { title: 'Gemini key', add: 'Add the Gemini key', replace: 'Replace the Gemini key' },
  openai: { title: 'OpenAI key', add: 'Add the OpenAI key', replace: 'Replace the OpenAI key' },
}

/** Whether there is a key to use, and whose: Skyberga's own, Mexerica's, or none. */
const KEY_STATUS: Record<KeyView['kind'], 'saved' | 'mexerica' | 'missing'> = {
  own: 'saved',
  reusing: 'mexerica',
  reuse_gone: 'missing',
  none: 'missing',
}

function statusLine(view: KeyView): SkyKey {
  if (view.kind === 'own') return 'Saved in the macOS Keychain. It is never shown again.'
  if (view.kind === 'reusing') return 'Using the key already saved in Mexerica.'
  if (view.kind === 'reuse_gone')
    return 'The key saved in Mexerica is no longer there. No other key is used in its place.'

  return 'No key saved.'
}

export type JevKeyProps = {
  /** Whose key this is. */
  source: JevKeySource
  openrouterModel?: OpenRouterDecisionModel
  /** Where that key stands. All the renderer ever learns about it. */
  view: KeyView
  consent: boolean
  disabled: boolean
  /** Main's key window is open. */
  asking: boolean
  /** Ask main to open its key window for this source. */
  onAsk: () => void
  /** Ask main to use, or to stop using, the key Mexerica already holds for this source. */
  onReuse: (on: boolean) => void
  /** Choose Mexerica Cloud instead, for a sign-in that has no API. */
  onCloud: () => void
}

/** The key Mexerica already holds: offered, in use, or gone. Never used without being asked. */
function MexericaKey({ source, view, consent, disabled, onReuse, onCloud }: JevKeyProps) {
  if (!isDirectSource(source)) return null
  const found = FOUND_COPY[source]

  if (view.kind === 'reusing' || view.kind === 'reuse_gone')
    return (
      <div data-mexerica-key={view.kind} className="flex flex-wrap items-center gap-2 text-[12px]">
        {view.kind === 'reusing' && !view.ready && (
          <p role="status" className="font-semibold text-status-warning">
            {sky('It is used only while the permission below is on.')}
          </p>
        )}
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled}
          aria-label={sky('Stop using the key saved in Mexerica')}
          onClick={() => onReuse(false)}
        >
          {sky('Stop using it')}
        </Button>
      </div>
    )
  if (view.kind !== 'none' || view.offer === null) return null
  if (view.offer === 'reuse')
    return (
      <div data-mexerica-key="offered" className="space-y-1.5 text-[12px]">
        <p className="text-secondary">{sky(found.reuse)}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="xs" disabled={disabled || !consent} onClick={() => onReuse(true)}>
            {sky('Use the key already saved in Mexerica')}
          </Button>
          {!consent && (
            <span className="text-tertiary">{sky('Give the permission below first.')}</span>
          )}
        </div>
      </div>
    )

  return (
    <div data-mexerica-key="oauth_only" className="space-y-1.5 text-[12px]">
      <p role="note" className="flex gap-1.5 text-secondary">
        <TriangleAlert aria-hidden size={13} className="mt-0.5 shrink-0 text-status-warning" />
        <span>
          {sky(found.oauthOnly)} {sky('Add a key of your own, or use Mexerica Cloud.')}
        </span>
      </p>
      <Button size="xs" variant="secondary" disabled={disabled} onClick={onCloud}>
        {sky('Use Mexerica Cloud')}
      </Button>
    </div>
  )
}

/**
 * One of the person's own keys, of which this page knows one thing: where it stands. There is
 * no field for it here. The button asks main to open its own window for that source, the key
 * is typed there and goes straight to the Keychain, and it never passes through this page: not
 * as text, not as state, not as a mask of its length. Each source has its own key: one is
 * never used for another. A key Mexerica already holds is used only after the person asks.
 */
export function JevKey(props: JevKeyProps) {
  const { source, view, disabled, asking, onAsk } = props
  const copy = KEY_COPY[source]
  const saved = view.kind === 'own'
  // While Mexerica's key is the one asked for, that is the only choice shown: stop first.
  const ownKey = view.kind === 'own' || view.kind === 'none'

  return (
    <div
      data-jev-key={source}
      className="space-y-1.5 rounded-lg border border-line-control bg-surface-sunken p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-[12px]">
          <p className="font-semibold text-main">
            {sky(copy.title)}
            {copy.slot && (
              <code className="ml-1.5 font-mono text-[11.5px] font-normal text-tertiary">
                {copy.slot}
              </code>
            )}
          </p>
          <p className="mt-0.5 text-tertiary">
            {sky('Model')}{' '}
            <code className="font-mono text-[11.5px] text-main">
              {props.openrouterModel && props.openrouterModel !== JEV_MODELS.openrouter
                ? sky('Gemini Decision 2')
                : JEV_MODELS[source]}
            </code>
          </p>
          <p
            data-key-status={KEY_STATUS[view.kind]}
            data-key-view={view.kind}
            className="mt-0.5 text-tertiary"
          >
            {sky(statusLine(view))}
          </p>
        </div>
        {ownKey && (
          <Button
            size="xs"
            variant="secondary"
            disabled={disabled || asking}
            aria-label={sky(saved ? copy.replace : copy.add)}
            onClick={onAsk}
          >
            {sky(saved ? 'Replace' : 'Add key')}
          </Button>
        )}
      </div>
      <MexericaKey {...props} />
      {ownKey && (
        <p role={asking ? 'status' : undefined} className="text-[12px] text-tertiary">
          {asking
            ? sky('Type the key in the Mexerica window that opened.')
            : sky(
                'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.',
              )}
        </p>
      )}
    </div>
  )
}

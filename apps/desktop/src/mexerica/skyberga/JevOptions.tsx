import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { Cloud, KeyRound, Orbit, Route, Sparkles } from 'lucide-react'

import { isJevSource, JEV_SOURCES } from '../../../../../packages/skyberga/src/v1.3.ts'

import { sky } from './copy.ts'
import { FOUND_COPY, isDirectSource, keyView } from './jev-view.ts'

import type { JevSource as Source } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { Keys } from './jev-view.ts'

const OPTION =
  'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 outline-none transition-colors ' +
  'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60'

/** The five sources, in the contract's order: what each is called and what it is. */
const OPTIONS: Record<Source, { icon: typeof Cloud; title: SkyKey; text: SkyKey }> = {
  cloud: {
    icon: Cloud,
    title: 'Mexerica Cloud',
    text: 'Included in your plan, with a spending limit per person.',
  },
  byok: {
    icon: KeyRound,
    title: 'Your TypeSafe key',
    text: 'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.',
  },
  openrouter: {
    icon: Route,
    title: 'OpenRouter',
    text: 'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.',
  },
  gemini: {
    icon: Sparkles,
    title: 'Gemini Decisions',
    text: 'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.',
  },
  openai: {
    icon: Orbit,
    title: 'OpenAI Decisions',
    text: 'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.',
  },
}

/** The source Mexerica recommends, and the one an installed Desktop starts with. */
export const RECOMMENDED_SOURCE: Source = 'byok'

function Recommended() {
  return (
    <span
      data-jev-recommended
      className="ml-2 inline-flex shrink-0 items-center rounded-full border border-action-primary/40 px-1.5 py-px align-middle text-[11px] font-semibold text-action-primary"
    >
      {sky('Recommended')}
    </span>
  )
}

/** Said on the chosen option: that it is deciding right now, or that it is chosen and is not. */
function InUse({ inUse }: { inUse: boolean }) {
  return (
    <span
      data-jev-option={inUse ? 'in-use' : 'not-in-use'}
      className={clsx(
        'ml-2 inline-flex shrink-0 items-center rounded-full border px-1.5 py-px align-middle text-[11px] font-semibold',
        inUse
          ? 'border-status-success/40 text-status-success'
          : 'border-status-warning/40 text-status-warning',
      )}
    >
      {sky(inUse ? 'In use now' : 'Chosen, not in use')}
    </span>
  )
}

/**
 * What main found about that provider, in one line on its option, chosen or not: a key
 * Mexerica already holds, or a subscription sign-in that has no API. It only says so. Nothing
 * is used until the person chooses the source and asks.
 */
function foundNote(settings: Keys, source: Source): { kind: string; text: SkyKey } | null {
  if (!isDirectSource(source)) return null
  const view = keyView(settings, source)

  if (view.kind !== 'none' || view.offer === null) return null

  return view.offer === 'reuse'
    ? { kind: 'mexerica_key', text: FOUND_COPY[source].reuse }
    : { kind: 'oauth_only', text: FOUND_COPY[source].oauthOnly }
}

/**
 * The choice among the sources offered here. One is chosen, by the person only, and only the
 * chosen one can carry "In use now".
 */
export function JevOptions({
  settings,
  sources = JEV_SOURCES,
  disabled,
  inUse,
  onSource,
}: {
  settings: Keys
  /** The sources this surface offers, in the order shown. */
  sources?: readonly Source[]
  disabled: boolean
  /** The source deciding right now, or null when none is. */
  inUse: Source | null
  onSource: (source: Source) => void
}) {
  const chosen = settings.decision.source

  return (
    <RadioGroup
      value={chosen}
      disabled={disabled}
      aria-label={sky('Jev source')}
      onValueChange={(next: string) => {
        // Only one of the known sources is ever asked for.
        if (isJevSource(next) && sources.includes(next)) onSource(next)
      }}
      className="grid gap-2"
    >
      {sources.map((source) => {
        const { icon: Icon, title, text } = OPTIONS[source]
        const selected = source === chosen
        const note = foundNote(settings, source)

        return (
          <Radio.Root
            key={source}
            value={source}
            data-jev-source={source}
            className={clsx(
              OPTION,
              selected ? 'border-action-primary bg-state-selected' : 'border-line-control',
            )}
          >
            <span className="mt-0.5 shrink-0 text-secondary">
              <Icon aria-hidden size={15} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-main">
                {sky(title)}
                {source === RECOMMENDED_SOURCE && <Recommended />}
                {selected && <InUse inUse={inUse === source} />}
              </span>
              <span className="mt-0.5 block text-[12px] text-tertiary">{sky(text)}</span>
              {note && (
                <span data-jev-note={note.kind} className="mt-1 block text-[12px] text-secondary">
                  {sky(note.text)}
                </span>
              )}
            </span>
          </Radio.Root>
        )
      })}
    </RadioGroup>
  )
}

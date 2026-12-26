import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { AppWindow, Eye, MousePointerClick } from 'lucide-react'

import {
  allowsSessionMode,
  isSessionMode,
  SKYBERGA_MODES,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { isWindows } from '../../lib/platform'

import { sky } from './copy.ts'
import { MODE_COPY } from './mode.ts'

import type { SkybergaMode } from './mode.ts'

// Show me only draws on the screen, and nothing draws there on Windows yet.
const MODES = SKYBERGA_MODES.filter((name) => name !== 'show' || !isWindows)
const ICONS = { show: Eye, background: AppWindow, act: MousePointerClick }
// Sized by its words, never cut: the three fit side by side in a panel 320 pt wide.
const ITEM =
  'inline-flex h-6 min-w-0 flex-auto cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md px-1.5 ' +
  'text-[12px] font-medium outline-none transition-colors duration-[120ms] motion-reduce:transition-none ' +
  'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50'

/**
 * Show me, Background or Act, and under them what the chosen one does. Show me lit is a wash
 * of Orange (it only points); Background and Act lit are filled, the look of something that
 * does. Both need Settings to allow acting: until main says so, and while that is being read
 * again, neither can be chosen. The panel only reports the choice: the mode shown is the
 * session's.
 */
export function ModeToggle({
  mode,
  locked,
  actAllowed,
  onChange,
}: {
  mode: SkybergaMode
  /** Nothing to choose right now: no session, pointing, or a stopped one. */
  locked: boolean
  /** Settings allows the modes that act. Off, only Show me can be chosen. */
  actAllowed: boolean
  onChange: (mode: SkybergaMode) => void
}) {
  const off = sky('Turn it on in Settings › Skyberga')

  return (
    <div className="min-w-0">
      <RadioGroup
        value={mode}
        onValueChange={(next: string) => {
          if (isSessionMode(next)) onChange(next)
        }}
        disabled={locked}
        aria-label={sky('Mode')}
        className="flex w-full min-w-0 gap-0.5 rounded-lg border border-line-control bg-surface-sheet p-0.5"
      >
        {MODES.map((name) => {
          const Icon = ICONS[name]
          const allowed = allowsSessionMode(name, actAllowed)
          const lit = mode === name
          const filled = lit && name !== 'show'

          return (
            <Radio.Root
              key={name}
              value={name}
              disabled={!allowed}
              data-mode={name}
              title={allowed ? sky(MODE_COPY[name].line) : off}
              aria-description={allowed ? sky(MODE_COPY[name].line) : off}
              className={clsx(
                ITEM,
                filled && 'bg-action-primary text-inverse',
                lit && !filled && 'bg-state-selected text-main',
                !lit && 'text-secondary hover:text-main',
              )}
            >
              <Icon aria-hidden size={13} className="shrink-0" />
              {sky(MODE_COPY[name].label)}
            </Radio.Root>
          )
        })}
      </RadioGroup>
      <p data-mode-line={mode} className="mt-1 px-1 text-[11.5px] leading-4 text-tertiary">
        {sky(MODE_COPY[mode].line)}
      </p>
    </div>
  )
}

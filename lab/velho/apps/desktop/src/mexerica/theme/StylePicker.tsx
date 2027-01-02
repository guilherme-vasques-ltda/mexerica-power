// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { Check } from 'lucide-react'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import { toast } from '../../components/ui/toast'
import { useTheme } from '../../hooks/useTheme'
import { t } from '../../i18n'

import { graphite, porcelain } from './classicPalettes'
import { mexericaLight } from './lightPalette'
import { useAppStyle } from './useAppStyle'

import type { AppStyle } from './style'
import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'

const STYLES: { id: AppStyle; light: Theme; dark: Theme }[] = [
  { id: 'mexerica', light: mexericaLight, dark: themes.dark },
  { id: 'classic', light: porcelain, dark: graphite },
]

const solid = (palette: Theme, key: string) => {
  const value = palette[key]

  return typeof value === 'string' ? value : value?.color
}

function styleName(id: AppStyle): string {
  return id === 'classic' ? t('Classic') : 'Mexerica'
}

/** A still drawing of the style from its own colours, light above and dark below. */
function Miniature({ light, dark }: { light: Theme; dark: Theme }) {
  return (
    <span aria-hidden className="flex h-14 w-full overflow-hidden rounded-md">
      {[light, dark].map((palette, i) => (
        <span
          key={i}
          className="flex flex-1 flex-col gap-1 p-1.5"
          style={{ background: solid(palette, 'surface.canvas') }}
        >
          <span
            className="h-1.5 w-full rounded-full"
            style={{ background: solid(palette, 'line.brand') }}
          />
          <span
            className="flex flex-1 flex-col gap-1 rounded p-1"
            style={{ background: solid(palette, 'surface.sheet') }}
          >
            <span
              className="h-1 w-3/4 rounded-full"
              style={{ background: solid(palette, 'text.primary') }}
            />
            <span
              className="h-1 w-1/2 rounded-full"
              style={{ background: solid(palette, 'text.secondary') }}
            />
            <span
              className="mt-auto h-1.5 w-1/3 rounded-full"
              style={{ background: solid(palette, 'action.primary') }}
            />
          </span>
        </span>
      ))}
    </span>
  )
}

/** Style (Mexerica or Classic) beside the light/dark mode, which it never changes. */
export function StylePicker() {
  const { style, setStyle } = useAppStyle()
  const { preference, resolved } = useTheme()
  const current = resolved === 'light' ? t('Porcelain') : t('Graphite')

  const choose = (next: string) => {
    if (next !== 'mexerica' && next !== 'classic') return
    if (!setStyle(next)) {
      toast.error(
        t('Could not save the style on this device'),
        t('It applies until the app closes.'),
      )
    }
  }

  return (
    <div className="mb-6">
      <p id="mexerica-style-label" className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Style')}
      </p>
      <RadioGroup
        value={style}
        onValueChange={(next: string) => choose(next)}
        aria-labelledby="mexerica-style-label"
        className="grid grid-cols-2 gap-2"
      >
        {STYLES.map((option) => {
          const active = style === option.id

          return (
            <Radio.Root
              key={option.id}
              value={option.id}
              className={clsx(
                'flex cursor-pointer flex-col gap-2 rounded-lg border p-2 text-left text-[13px] outline-none transition-colors',
                'focus-visible:ring-2 focus-visible:ring-line-focus',
                active
                  ? 'border-action-primary bg-state-selected text-primary'
                  : 'border-line-control text-secondary hover:text-primary',
              )}
            >
              <Miniature light={option.light} dark={option.dark} />
              <span className="flex items-center justify-between gap-2 font-medium">
                {styleName(option.id)}
                {active && (
                  <span className="inline-flex items-center gap-1 text-[12px] text-primary">
                    <Check aria-hidden className="size-3.5" />
                    {t('In use')}
                  </span>
                )}
              </span>
            </Radio.Root>
          )
        })}
      </RadioGroup>
      {style === 'classic' && (
        <p className="mt-2 text-[12.5px] text-secondary">
          {t('Light uses Porcelain. Dark uses Graphite.')}
          {preference === 'system' &&
            ` ${t('Following the system: {name} now.', { name: current })}`}
        </p>
      )}
    </div>
  )
}

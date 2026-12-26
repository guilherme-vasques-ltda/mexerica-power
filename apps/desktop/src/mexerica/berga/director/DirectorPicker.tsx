import { Combobox } from '@base-ui/react/combobox'
import { Popover } from '@base-ui/react/popover'
import { Tabs } from '@base-ui/react/tabs'
import clsx from 'clsx'
import { Check, ChevronDown, Cpu, RotateCcw, Search } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import {
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../../components/ui/combobox'
import { useSuspendTitlebarDrag } from '../../../hooks/useSuspendTitlebarDrag'
import { t } from '../../../i18n'
import { providerMarkFor } from '../../connect-ai/logos/marks'
import { ProviderMark } from '../../connect-ai/logos/ProviderLogo'

import type { ReactNode, RefObject } from 'react'

export type ModelOption = {
  value: string
  provider: string
  name: string
  detail?: string
  recommended?: boolean
}

type Props = {
  label: string
  reset: string
  options: ModelOption[]
  value?: string
  disabled: boolean
  compact?: boolean
  adding?: boolean
  hideReset?: boolean
  onChange: (value?: string) => void
  onBrowse?: (provider?: string) => void
  notice?: ReactNode
}

function Mark({ provider }: { provider?: string }) {
  const id = provider && providerMarkFor(provider === 'Claude Code' ? 'anthropic' : provider)

  return id ? (
    <ProviderMark id={id} className="size-4 shrink-0" />
  ) : (
    <Cpu aria-hidden className="size-4 shrink-0 text-secondary" />
  )
}

function Choices({
  options,
  value,
  onChange,
  input,
  notice,
}: Pick<Props, 'options' | 'value' | 'onChange' | 'notice'> & {
  input: RefObject<HTMLInputElement | null>
}) {
  const [query, setQuery] = useState('')
  const common = options.every((option) => option.detail === options[0]?.detail)
    ? options[0]?.detail
    : undefined
  const needle = query.trim().toLowerCase()
  const visible = options.filter(({ name, detail }) =>
    [name, detail].some((text) => text?.toLowerCase().includes(needle)),
  )

  return (
    <Combobox.Root
      inline
      open
      autoHighlight
      items={visible.map((item) => item.value)}
      filter={null}
      value={value ?? null}
      inputValue={query}
      onInputValueChange={setQuery}
      onValueChange={(next) => {
        if (next !== null) onChange(next)
      }}
    >
      <div className="mx-1 mt-1 shrink-0 rounded-md bg-surface-sunken px-1 focus-within:ring-1 focus-within:ring-inset focus-within:ring-line-focus">
        <ComboboxInput
          ref={input}
          aria-label={t('Search models')}
          placeholder={t('Search models')}
          showTrigger={false}
          variant="ghost"
          endAdornment={<Search aria-hidden className="me-2 size-4 shrink-0 text-tertiary" />}
        />
      </div>
      {notice}
      {common && (
        <p className="mx-3 mt-2 truncate text-xs text-secondary" title={common}>
          {common}
        </p>
      )}
      <ComboboxEmpty role="status" className="px-3 empty:hidden">
        {t('No matching models')}
      </ComboboxEmpty>
      <ComboboxList
        aria-label={t('Select model')}
        aria-description={common}
        className="min-h-0 !max-h-none flex-1 p-1"
      >
        {visible.map(({ value: id, name, detail, recommended }) => (
          <ComboboxItem
            key={id}
            value={id}
            title={[name, detail].filter(Boolean).join(' · ')}
            className="!min-h-9 !cursor-pointer rounded-md"
          >
            <span className="flex flex-wrap items-center justify-between gap-x-2">
              <span className="whitespace-normal break-words [overflow-wrap:anywhere]">{name}</span>
              {recommended && <span className="text-xs text-secondary">{t('Recommended')}</span>}
            </span>
            {detail && !common && (
              <span className="block text-xs text-secondary [overflow-wrap:anywhere] whitespace-normal">
                {detail}
              </span>
            )}
          </ComboboxItem>
        ))}
      </ComboboxList>
    </Combobox.Root>
  )
}

/** Browsing providers only previews their models. A model or the explicit reset commits. */
export function DirectorPicker({
  label,
  reset,
  options,
  value,
  disabled,
  compact,
  adding,
  hideReset,
  onChange,
  onBrowse,
  notice,
}: Props) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const selected = options.find((option) => option.value === value)
  const providers = [...new Set(options.map((entry) => entry.provider))]
  const current =
    preview && providers.includes(preview) ? preview : (selected?.provider ?? providers[0])
  const title = adding ? label : (selected?.name ?? (value ? t('Unavailable connection') : reset))
  const detail = [selected?.provider, selected?.detail].filter(Boolean).join(' · ')
  const changeOpen = (next: boolean) => {
    setOpen(next)
    setPreview(undefined)
    onBrowse?.(next ? (selected?.provider ?? providers[0]) : undefined)
  }
  const choose = (next?: string) => {
    if (disabled) return
    changeOpen(false)
    if (adding || next !== value) onChange(next)
  }

  useSuspendTitlebarDrag(open)

  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Popover.Trigger
        disabled={disabled || (!providers.length && !value && (!adding || hideReset))}
        aria-label={label}
        aria-description={adding ? undefined : [title, detail].filter(Boolean).join(' · ')}
        title={adding ? undefined : [title, detail].filter(Boolean).join(' · ')}
        className={clsx(
          'flex w-full min-w-0 items-center gap-3 rounded-lg border border-line-control bg-surface-raised px-3 text-start text-[13px] text-primary outline-none transition-colors enabled:cursor-pointer enabled:hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus disabled:cursor-not-allowed disabled:text-secondary data-[popup-open]:border-line-focus',
          compact ? 'h-9' : 'min-h-14 py-2',
        )}
      >
        <Mark provider={selected?.provider} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          {detail && !compact && (
            <span className="block truncate text-xs text-secondary">{detail}</span>
          )}
        </span>
        {(providers.length > 0 || value) && (
          <ChevronDown aria-hidden className="size-4 shrink-0 text-tertiary" />
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          align="start"
          side="top"
          sideOffset={6}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
            initialFocus={input}
            aria-label={label}
            className={clsx(
              'titlebar-no-drag flex max-h-[var(--available-height)] w-[min(32rem,var(--available-width))] flex-col overflow-hidden rounded-xl border border-line-control bg-surface-raised text-primary shadow-[shadow:var(--surface-shadow-raised)] outline-none',
              current && (options.length > 6 ? 'h-80' : 'h-64'),
            )}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              changeOpen(false)
            }}
          >
            {current && (
              <Tabs.Root
                orientation="vertical"
                value={current}
                onValueChange={(provider) => {
                  if (typeof provider !== 'string') return
                  setPreview(provider)
                  onBrowse?.(provider)
                }}
                className="flex min-h-0 flex-1"
              >
                <Tabs.List
                  activateOnFocus
                  aria-label={t('Providers')}
                  className="flex w-[36%] shrink-0 flex-col gap-1 overflow-auto bg-surface-panel p-1.5 scrollbar-thin"
                >
                  <span className="px-2 py-1.5 text-xs font-medium text-secondary">
                    {t('Providers')}
                  </span>
                  {providers.map((provider) => (
                    <Tabs.Tab
                      key={provider}
                      value={provider}
                      title={provider}
                      onClick={() => requestAnimationFrame(() => input.current?.focus())}
                      className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] font-medium text-secondary outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus aria-selected:bg-state-selected aria-selected:text-primary"
                    >
                      <Mark provider={provider} />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{provider}</span>
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
                <Tabs.Panel
                  key={current}
                  value={current}
                  tabIndex={-1}
                  className="flex min-w-0 flex-1 flex-col outline-none"
                >
                  <Choices
                    input={input}
                    options={options.filter((option) => option.provider === current)}
                    value={value}
                    onChange={choose}
                    notice={notice}
                  />
                </Tabs.Panel>
              </Tabs.Root>
            )}
            {!hideReset && (
              <div className="shrink-0 bg-surface-panel p-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => choose()}
                >
                  {value || adding ? (
                    <RotateCcw aria-hidden className="size-4" />
                  ) : (
                    <Check aria-hidden className="size-4" />
                  )}
                  {reset}
                </Button>
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

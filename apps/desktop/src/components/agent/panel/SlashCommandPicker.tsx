// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

import { t } from '../../../i18n'

import { ComposerPicker, ComposerPickerRow } from './composerPicker'
import { SLASH_VISIBLE_ROWS } from './composerSlashCommands'

import type { SlashOption } from './composerSlashCommands'
import type { Popover } from '@base-ui/react/popover'

function OptionRow({ option }: { option: SlashOption }) {
  if (option.kind === 'mcp-prompt') {
    const description = option.prompt.description ?? option.prompt.title ?? ''

    return (
      <>
        <span className="flex w-[32%] min-w-0 max-w-[230px] shrink-0 items-baseline gap-1.5">
          <span className="truncate font-mono text-[12px] leading-4 text-main">
            /{option.prompt.name}
          </span>
          <span className="shrink-0 rounded bg-state-selected px-1 text-[10px] leading-4 text-tertiary">
            {option.prompt.serverName}
          </span>
        </span>
        <span
          className="min-w-0 flex-1 truncate text-[11.5px] leading-4 text-tertiary"
          title={description}
        >
          {description}
        </span>
      </>
    )
  }
  const nuphos = option.kind === 'nuphos'
  const name = nuphos ? option.action.title : `/${option.command.name}`
  const description = nuphos ? option.action.description : option.command.description
  const hint = nuphos ? undefined : option.command.hint

  return (
    <>
      <span className="flex w-[28%] min-w-0 max-w-[210px] shrink-0 items-baseline gap-1.5">
        <span className="truncate font-mono text-[12px] leading-4 text-main">{name}</span>
        {nuphos && (
          // Nuphos actions run when picked, so they never pass for something the agent runs.
          <span className="shrink-0 rounded bg-state-selected px-1 text-[10px] leading-4 text-tertiary">
            {t('Nuphos')}
          </span>
        )}
        {hint && <span className="truncate text-[10.5px] leading-4 text-tertiary">{hint}</span>}
      </span>
      {/* One line; the rest of a long description shows on hover. */}
      <span
        className="min-w-0 flex-1 truncate text-[11.5px] leading-4 text-tertiary"
        title={description}
      >
        {description}
      </span>
    </>
  )
}

/** Five rows tall: down to the fifth row's bottom. */
function fitRows(list: HTMLElement | null) {
  if (!list) return
  const fifth = list.children[SLASH_VISIBLE_ROWS - 1]
  const more = list.children.length > SLASH_VISIBLE_ROWS && fifth instanceof HTMLElement

  list.style.maxHeight = more ? `${String(fifth.offsetTop + fifth.offsetHeight)}px` : ''
}

/**
 * The `/` menu: a strip along the top of the composer, as wide as it, five
 * one-line rows tall with what each command does. The rest scroll, by wheel or
 * by the arrows, which keep the highlighted row in view.
 */
export function SlashCommandPicker({
  options,
  active,
  follow,
  anchor,
  onSelect,
  onActive,
  onClose,
}: {
  options: SlashOption[]
  active: number
  /** The arrows moved the highlight, so the list scrolls to it. */
  follow: boolean
  anchor: Popover.Positioner.Props['anchor']
  onSelect: (option: SlashOption) => void
  onActive: (index: number) => void
  onClose: () => void
}) {
  const list = useRef<HTMLDivElement | null>(null)
  // The popup mounts its rows after this renders, so they are fitted on mount too.
  const attach = useCallback((el: HTMLDivElement | null) => {
    list.current = el
    fitRows(el)
  }, [])

  useLayoutEffect(() => fitRows(list.current), [options])

  useEffect(() => {
    if (follow) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, follow])

  return (
    <ComposerPicker
      open={options.length > 0}
      anchor={anchor}
      label={t('Commands')}
      className="w-[var(--anchor-width)]"
      onClose={onClose}
    >
      <div ref={attach} className="relative overflow-y-auto">
        {options.map((option, i) => (
          <ComposerPickerRow
            key={
              option.kind === 'agent'
                ? `agent:${option.command.name}`
                : option.kind === 'mcp-prompt'
                  ? `mcp:${option.prompt.serverId}:${option.prompt.name}`
                  : option.action.id
            }
            selected={i === active}
            compact
            onSelect={() => onSelect(option)}
            onActive={() => onActive(i)}
          >
            <OptionRow option={option} />
          </ComposerPickerRow>
        ))}
      </div>
    </ComposerPicker>
  )
}

import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'

import { t } from '../../../i18n'

import { ProjectGomo } from './ProjectGomo'
import { signalText, signalTone } from './works'

import type { ProjectSignal } from './works'
import type { ServerProject } from '../contract'

/** A project in the Conversations list: its gomo, name, one signal, and the fold arrow. */
export function ProjectRow({
  project,
  index,
  signal,
  active,
  open,
  onOpen,
  onToggle,
}: {
  project: ServerProject
  index: number
  signal: ProjectSignal
  active: boolean
  open: boolean
  onOpen: () => void
  onToggle: () => void
}) {
  const Chevron = open ? ChevronDown : ChevronRight
  const foldLabel = open
    ? t('Hide what is running in {name}', { name: project.name })
    : t('Show what is running in {name}', { name: project.name })

  return (
    <div className="relative flex items-center">
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={onOpen}
        className={clsx(
          'flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 pe-[38px] text-start outline-none',
          'hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus',
          active && 'bg-state-selected',
        )}
      >
        <ProjectGomo index={index} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] leading-tight font-semibold text-main">
            {project.name}
          </span>
          <span className={clsx('block truncate text-[12px] leading-[1.35]', signalTone(signal))}>
            {signalText(signal, project)}
          </span>
        </span>
      </button>
      <button
        type="button"
        aria-expanded={open}
        aria-label={foldLabel}
        title={foldLabel}
        onClick={onToggle}
        className="absolute end-[3px] flex size-7 items-center justify-center rounded-lg text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <Chevron aria-hidden className={clsx('size-4 shrink-0', !open && 'rtl:-scale-x-100')} />
      </button>
    </div>
  )
}

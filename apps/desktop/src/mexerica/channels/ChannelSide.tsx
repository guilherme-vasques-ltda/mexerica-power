import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { twMerge } from 'tailwind-merge'

import {
  panelClass,
  slotClass,
  useDismissOutside,
  useSummaryMotion,
  useSummaryPlacement,
} from '../../components/agent/summary/summaryPlacement'
import { t } from '../../i18n'

import { ChannelMembers } from './ChannelMembers'

import type { Motion } from '../../components/agent/summary/summaryPlacement'
import type { ComponentProps } from 'react'

type Props = ComponentProps<typeof ChannelMembers> & { floating: boolean }

/** "In this channel": who is in it, beside the conversation, or over it where there is no room. */
export function ChannelSide({ open, ...props }: Props & { open: boolean }) {
  const { mounted, motion } = useSummaryMotion(open)

  return mounted ? <Side {...props} motion={motion} /> : null
}

function Side({ floating: narrow, motion, ...members }: Props & { motion: Motion }) {
  const rootRef = useRef<HTMLElement>(null)
  const frameRef = useRef<HTMLSpanElement>(null)
  const { floating, style } = useSummaryPlacement(frameRef, false, narrow)
  const { onClose } = members

  useDismissOutside(rootRef, onClose, floating && motion !== 'out')
  const panel = (
    <aside
      ref={rootRef}
      aria-label={t('In this channel')}
      inert={motion === 'out'}
      style={style}
      data-private-area=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        if (!event.currentTarget.contains(event.target as Node)) return
        event.preventDefault()
        onClose()
      }}
      className={twMerge(
        panelClass(floating, motion, false),
        'gap-0 overflow-hidden px-2 pb-2 pt-1',
      )}
    >
      <ChannelMembers {...members} />
    </aside>
  )

  return (
    <div className={slotClass(floating, motion, false)}>
      <span ref={frameRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {floating ? createPortal(panel, document.body) : panel}
    </div>
  )
}

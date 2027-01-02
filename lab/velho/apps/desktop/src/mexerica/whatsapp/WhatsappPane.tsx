import clsx from 'clsx'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useSummaryMotion } from '../../components/agent/summary/summaryPlacement'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useComponentInstalled } from '../plugins/use-plugin-components'

import {
  closeWhatsappPane,
  openWhatsappPane,
  setWhatsappPaneWidth,
  useWhatsappPane,
  useWhatsappPaneWidth,
} from './pane-state'
import { waText } from './texts'
import { useWhatsappCapabilities, useWhatsappNumber } from './use-whatsapp'
import { WhatsappConversations } from './WhatsappConversations'
import { WhatsappMedia } from './WhatsappMedia'
import { WhatsappView } from './WhatsappView'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { PaneTab } from './pane-state'
import type { PointerEvent as ReactPointerEvent } from 'react'

/** The panel's left edge: dragging it widens the panel and narrows the chat beside it. */
function ResizeEdge() {
  const width = useWhatsappPaneWidth()
  const [drag, setDrag] = useState<{ x: number; width: number } | null>(null)

  useEffect(() => {
    if (!drag) return
    const move = (event: PointerEvent) =>
      setWhatsappPaneWidth(drag.width + drag.x - event.clientX, false)
    const stop = (event: PointerEvent) => {
      setWhatsappPaneWidth(drag.width + drag.x - event.clientX, true)
      setDrag(null)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop, { once: true })

    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
  }, [drag])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={waText.title()}
      className="group absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize"
      onPointerDown={(event: ReactPointerEvent) => {
        event.preventDefault()
        setDrag({ x: event.clientX, width })
      }}
    >
      <div
        aria-hidden
        className={clsx(
          'absolute inset-y-0 left-1 w-0.5',
          drag ? 'bg-action-primary/30' : 'group-hover:bg-state-hover',
        )}
      />
    </div>
  )
}

const TAB_LABEL: Record<PaneTab, () => string> = {
  conversations: waText.conversations,
  media: waText.mediaTab,
  settings: () => t('Settings'),
}

function paneTabs(linked: boolean, mediaStored: boolean): PaneTab[] {
  if (!linked) return ['settings']

  return mediaStored ? ['conversations', 'media', 'settings'] : ['conversations', 'settings']
}

/**
 * The Bot's WhatsApp beside its chat, like a side thread: its conversations, saved media and
 * settings. Closing it leaves the chat and its draft as they were. For the Bot's owner only.
 */
export function BotWhatsappPane({
  teamId,
  bot,
  owned,
  runtime,
}: {
  teamId: string
  bot: string
  owned: boolean
  /** The owner's control of the Bot's runtime, offered when WhatsApp needs another computer. */
  runtime?: RuntimeControl
}) {
  const tab = useWhatsappPane(bot)
  const installed = useComponentInstalled('whatsapp-bridge')
  const capabilities = useWhatsappCapabilities()
  const number = useWhatsappNumber(teamId, bot, owned && installed && capabilities !== null).data
  const width = useWhatsappPaneWidth()
  const open = owned && installed && capabilities !== null && tab !== null
  const { mounted, motion } = useSummaryMotion(open)
  const [shown, setShown] = useState<PaneTab>('conversations')

  if (tab && tab !== shown) setShown(tab)
  if (!mounted || !capabilities) return null
  const tabs = paneTabs(
    Boolean(capabilities.contacts && number && number.state !== 'off'),
    capabilities.mediaStored,
  )
  const current = tabs.includes(shown) ? shown : 'settings'

  return (
    <div
      style={{ width }}
      className={clsx(
        'relative flex max-w-[60%] flex-shrink-0 overflow-hidden border-l border-line-control',
        motion && `t-summary-slot-${motion}`,
      )}
    >
      <ResizeEdge />
      <section
        aria-label={waText.title()}
        style={{ width }}
        className="flex min-w-0 flex-1 flex-col bg-main"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) closeWhatsappPane(bot)
        }}
      >
        <header className="flex items-center gap-2 border-b border-line-control px-3 py-2">
          <h2 className="mr-1 text-[13px] font-semibold text-main">{waText.title()}</h2>
          <div className="flex flex-1 gap-1" role="tablist">
            {tabs.map((name) => (
              <Button
                key={name}
                size="xs"
                role="tab"
                variant={current === name ? 'secondary' : 'ghost'}
                aria-selected={current === name}
                onClick={() => openWhatsappPane(bot, name)}
              >
                {TAB_LABEL[name]()}
              </Button>
            ))}
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('Close')}
            onClick={() => closeWhatsappPane(bot)}
          >
            <X className="size-3.5" />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-hidden">
          {current === 'conversations' && (
            <WhatsappConversations
              teamId={teamId}
              bot={bot}
              connected={number?.state === 'connected'}
              host={capabilities.host === true}
            />
          )}
          {current === 'media' && <WhatsappMedia teamId={teamId} bot={bot} />}
          {current === 'settings' && (
            <div className="h-full overflow-y-auto">
              <WhatsappView
                teamId={teamId}
                bot={bot}
                capabilities={capabilities}
                runtime={runtime}
              />
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

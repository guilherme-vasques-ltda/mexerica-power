import { t } from '../../i18n'
import { BotMotion } from '../chat/BotMotion'

import { CalloutBlock } from './CalloutBlock'
import { DataTable } from './DataTable'
import { InfoCard } from './InfoCard'
import { LayoutPlan } from './LayoutPlan'
import { QuantityEstimate } from './QuantityEstimate'
import { TaskBoard } from './TaskBoard'
import { LinkPreview } from './LinkPreview'
import { MapBlock } from './MapBlock'
import { MessageDraft } from './MessageDraft'
import { Sources } from './Sources'
import { StatusList } from './StatusList'

import type { ChatUiBlock } from '@mexerica/chat-ui'
import type { ComponentType, ReactNode } from 'react'

/** The component for each block this app draws; DESKTOP_UI_CATALOG lists the same ones. */
export function UiBlockView({
  block,
  Markdown,
}: {
  block: ChatUiBlock
  Markdown: ComponentType<{ children: string }>
}): ReactNode {
  if (block.type === 'callout') return <CalloutBlock block={block} Markdown={Markdown} />
  if (block.type === 'info-card') return <InfoCard block={block} />
  if (block.type === 'data-table') return <DataTable block={block} />
  if (block.type === 'sources') return <Sources block={block} />
  if (block.type === 'link-preview') return <LinkPreview block={block} />
  if (block.type === 'map') return <MapBlock block={block} />
  if (block.type === 'message-draft') return <MessageDraft block={block} />
  // A streaming replacement should reset the draft only when its initial contents change.
  if (block.type === 'task-board')
    return <TaskBoard key={JSON.stringify(block.props)} block={block} />
  if (block.type === 'layout-plan')
    return <LayoutPlan key={JSON.stringify(block.props)} block={block} />
  if (block.type === 'quantity-estimate')
    return <QuantityEstimate key={JSON.stringify(block.props)} block={block} />
  if (block.type === 'status-list') return <StatusList block={block} />

  return null
}

export function UiBlockLoading() {
  return (
    <div role="status" className="flex items-center gap-2 py-1 text-[12.5px] text-tertiary">
      <BotMotion state="loading" />
      {t('Loading…')}
    </div>
  )
}

/** The Bot did not supply a usable visual or a text alternative. */
export function UiBlockUnavailable() {
  return <p className="my-2 text-[12.5px] text-tertiary">{t('Preview unavailable')}</p>
}

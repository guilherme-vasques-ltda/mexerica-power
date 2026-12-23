import { Loader2 } from 'lucide-react'

import { t } from '../../i18n'

import { CalloutBlock } from './CalloutBlock'
import { DataTable } from './DataTable'
import { InfoCard } from './InfoCard'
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
  if (block.type === 'status-list') return <StatusList block={block} />

  return null
}

export function UiBlockLoading() {
  return (
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-tertiary">
      <Loader2 aria-hidden className="size-3.5 animate-spin" strokeWidth={2} />
      {t('Preparing the block…')}
    </div>
  )
}

/** A fence this app can neither draw nor fall back from: its text, as code. */
export function UiBlockCode({ code }: { code: string }) {
  return (
    <pre className="my-2 overflow-x-auto rounded-lg bg-surface-muted p-3 font-mono text-[12px] text-secondary">
      {code}
    </pre>
  )
}

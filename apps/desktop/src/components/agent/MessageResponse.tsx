// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the upstream update adds its lines */
import clsx from 'clsx'
import { ExternalLink, Link2, PanelRight } from 'lucide-react'
import { isValidElement, memo, useContext, useMemo, useState } from 'react'
import { Streamdown } from 'streamdown'
import 'streamdown/styles.css'

import { t } from '../../i18n'
import { linkClickMode } from '../../lib/linkClickMode'
import { isSynthesizedAutolink } from '../../lib/markdownAutolink'
import { markdownOnlyRehypePlugins, messageRehypePlugins } from '../../lib/messageRehypePlugins'
import { messageRemarkPlugins } from '../../lib/messageRemarkPlugins'
import { isMac } from '../../lib/platform'
import { ImageLinkPreview } from '../../mexerica/chat/ImageLinkPreview'
import { replyImageGroupId } from '../../mexerica/chat/imageLinkTarget'
import { Callout } from '../../mexerica/chat-ui/Callout'
import { inlineCodeSelectionHandlers } from '../../mexerica/chat-ui/inlineCodeSelection'
import { getMermaidTranslations } from '../../mexerica/chat-ui/mermaidTranslations'
import { isCalloutType } from '../../mexerica/chat-ui/remarkCallouts'
import { parseSourceCitationHref } from '../../mexerica/chat-ui/remarkSourceCitations'
import { SortableTable } from '../../mexerica/chat-ui/SortableTable'
import { SourceCitationButton } from '../../mexerica/chat-ui/Sources'
import { getStreamdownTranslations } from '../../mexerica/chat-ui/streamdownTranslations'
import { TaskCheckbox, TaskList, TaskListItem } from '../../mexerica/chat-ui/TaskList'
import { createUiBlockRenderer } from '../../mexerica/chat-ui/uiBlockRenderer'
import { useMermaidOptions } from '../../mexerica/chat-ui/useMermaidOptions'
import { DETECTED_CODE_RENDERER } from '../../mexerica/code-detect/renderer'
import { LongFencesContext, liftLongFences } from '../../mexerica/code-views/longFences'
import { MarkdownContext } from '../../mexerica/code-views/markdownContext'
import { CODE_VIEW_RENDERER } from '../../mexerica/code-views/renderer'
import { ContextMenu } from '../ContextMenu'
import { INLINE_LINK } from '../ui/inline-link'

import { ChatLinkMenuContext, isChatMenuLink } from './chatLinkMenuContext'
import { standaloneLocalLink } from './localPreviewLink'
import { useMessagePlugins } from './messagePlugins'
import { MarkdownImage, ReplyImage } from './ReplyImage'

import type { ContextMenuItem } from '../ContextMenu'
import type { LinkRenderOptions } from './localPreviewLink'
import type { ComponentProps, MouseEvent, ReactNode } from 'react'
import type { PluginConfig } from 'streamdown'

type StreamdownComponents = ComponentProps<typeof Streamdown>['components']
const STREAMDOWN_CONTROLS = {
  code: { copy: true, download: false },
  table: { copy: true, download: true, fullscreen: true },
  mermaid: { download: true, copy: true, fullscreen: true, panZoom: true },
}
const BARE_FIGURES = {
  ...STREAMDOWN_CONTROLS,
  mermaid: { download: false, copy: false, fullscreen: false, panZoom: false },
}

function extractText(node: ReactNode): string {
  if (node == null || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode } | undefined

    return extractText(props?.children)
  }

  return ''
}

export function ChatLink({
  link,
  onLinkClick,
  className = INLINE_LINK,
  title,
  'aria-label': ariaLabel,
  children,
}: {
  link: string | undefined
  onLinkClick?: (href: string, beside: boolean) => boolean
  className?: string
  title?: string
  'aria-label'?: string
  children: ReactNode
}) {
  const menuActions = useContext(ChatLinkMenuContext)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  // A surface that passes no handler opens links as the rest of the app does.
  const open = onLinkClick ?? menuActions?.open

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!link || !open) return
    // ⌘-click (Ctrl elsewhere) asks to open the link beside this pane; a
    // handler that declines leaves the browser default.
    const mode = linkClickMode(event, isMac)

    if (!mode) return
    if (open(link, mode === 'beside')) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const handleContextMenu = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!link || !menuActions || !isChatMenuLink(link)) return
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY })
  }

  const items: ContextMenuItem[] =
    link && menuActions
      ? [
          {
            key: 'open-in-app',
            label: t('Open in Nuphos'),
            icon: PanelRight,
            onSelect: () => menuActions.openInApp(link),
          },
          {
            key: 'open-external',
            label: t('Open in external browser'),
            icon: ExternalLink,
            onSelect: () => menuActions.openExternal(link),
          },
          { key: 'sep', separator: true },
          {
            key: 'copy-link',
            label: t('Copy link'),
            icon: Link2,
            onSelect: () => menuActions.copyLink(link),
          },
        ]
      : []

  return (
    <>
      <a
        href={link}
        target="_blank"
        rel="noreferrer"
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className={className}
        title={title}
        aria-label={ariaLabel}
      >
        {children}
      </a>
      {menu && items.length > 0 && (
        <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />
      )}
    </>
  )
}

function createComponents(
  teamId?: string,
  onLinkClick?: (href: string, beside: boolean) => boolean,
  renderLink?: (href: string, children: ReactNode, options?: LinkRenderOptions) => ReactNode | null,
  bareFigures = false,
  noImages = false,
): StreamdownComponents {
  return {
    img: ({ src, alt, width, height }) => {
      const url = typeof src === 'string' ? src : undefined

      // Nothing is fetched: the address stays a link the person may open.
      if (noImages) return url ? <ChatLink link={url}>{alt?.trim() || url}</ChatLink> : null
      const groupId = replyImageGroupId(url)

      return groupId ? (
        <ReplyImage
          key={`${teamId ?? ''}:${groupId}`}
          groupId={groupId}
          teamId={teamId}
          alt={alt}
        />
      ) : (
        <MarkdownImage src={url} alt={alt} width={width} height={height} />
      )
    },
    p: ({ children }) => {
      const preview = standaloneLocalLink(children)
      const card = preview && renderLink?.(preview.href, preview.children, { standalone: true })

      return <p className="my-3 leading-[1.75] first:mt-0 last:mb-0">{card ?? children}</p>
    },
    ul: ({ children, className }) =>
      className?.includes('contains-task-list') ? (
        <TaskList>{children}</TaskList>
      ) : (
        <ul className="my-3 list-outside list-disc space-y-1.5 pl-5">{children}</ul>
      ),
    ol: ({ children, start }) => (
      <ol start={start} className="my-3 list-outside list-decimal space-y-1.5 pl-5">
        {children}
      </ol>
    ),
    li: ({ children, className }) =>
      className?.includes('task-list-item') ? (
        <TaskListItem>{children}</TaskListItem>
      ) : (
        <li className="leading-[1.75]">{children}</li>
      ),
    input: ({ type, checked }) =>
      type === 'checkbox' ? <TaskCheckbox checked={Boolean(checked)} /> : null,
    h1: ({ children }) => (
      <h1 className="mt-4 mb-2 text-[19px] leading-snug tracking-[-0.015em] font-semibold text-main">
        {children}
      </h1>
    ),
    h2: ({ children }) => (
      <h2 className="mt-3.5 mb-1.5 text-[16.5px] leading-snug tracking-[-0.01em] font-semibold text-main">
        {children}
      </h2>
    ),
    h3: ({ children }) => (
      <h3 className="mt-3 mb-1 text-[15px] leading-snug font-semibold text-main">{children}</h3>
    ),
    a: ({ children, href }) => {
      const link = href
      const sourceId = parseSourceCitationHref(link)

      if (sourceId !== null) return <SourceCitationButton id={sourceId} />

      if (link && renderLink) {
        const custom = renderLink(link, children)

        if (custom != null) return <>{custom}</>
      }
      // Mention links above are matched on an explicit `https://nuphos.ai/`, so
      // they are never mistaken for a GFM-synthesized one.
      if (link && isSynthesizedAutolink(link, extractText(children))) {
        return <>{children}</>
      }

      // The sanitizer drops hrefs it rejects; nothing is left to click.
      if (!link) return <>{children}</>
      // Pointing at a link to a picture would load it.
      if (noImages)
        return (
          <ChatLink link={link} onLinkClick={onLinkClick}>
            {children}
          </ChatLink>
        )

      return (
        <ImageLinkPreview href={link} teamId={teamId}>
          <ChatLink link={link} onLinkClick={onLinkClick}>
            {children}
          </ChatLink>
        </ImageLinkPreview>
      )
    },
    blockquote: ({ children, ...props }) => {
      const attrs = props as Record<string, unknown>
      const calloutType = attrs['data-callout']

      if (isCalloutType(calloutType)) {
        const title =
          typeof attrs['data-callout-title'] === 'string' ? attrs['data-callout-title'] : undefined

        return (
          <Callout type={calloutType} title={title}>
            {children}
          </Callout>
        )
      }

      return (
        <blockquote className="my-2 border-l-2 border-line-control pl-3 text-tertiary">
          {children}
        </blockquote>
      )
    },
    hr: () => <hr className="my-3 border-line-control" />,
    table: ({ children }) =>
      bareFigures ? <table>{children}</table> : <SortableTable>{children}</SortableTable>,
    thead: ({ children }) => <thead className="bg-surface-sunken/60">{children}</thead>,
    tbody: ({ children }) => <tbody>{children}</tbody>,
    tr: ({ children }) => <tr>{children}</tr>,
    th: ({ children }) => (
      <th className="border-b border-line-control px-2.5 py-1.5 text-left font-medium text-main">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border-b border-line-control px-2.5 py-1.5 text-main last:[tr:last-child_&]:border-b-0">
        {children}
      </td>
    ),
  }
}

// A Bot's ```mexerica-ui fence draws its block; a block it cannot draw shows its fallback (MEP-1092).
function BlockFallback({ children }: { children: string }) {
  return <MessageResponse>{children}</MessageResponse>
}
const UI_BLOCK_RENDERER = createUiBlockRenderer(BlockFallback)
const withBlocks = (plugins: PluginConfig, ui: boolean): PluginConfig => ({
  ...plugins,
  renderers: [
    ...(plugins.renderers ?? []),
    DETECTED_CODE_RENDERER,
    CODE_VIEW_RENDERER,
    ...(ui ? [UI_BLOCK_RENDERER] : []),
  ],
})

const NO_BODIES: ReadonlyMap<string, string> = new Map()

type Props = {
  conclusionText?: boolean
  children: string
  className?: string
  streaming?: boolean
  disableRawHtml?: boolean
  /** Show ```mermaid fences as code instead of drawing them. */
  disableDiagrams?: boolean
  /** Draw diagrams and tables alone, without their buttons, zoom and sorting. */
  bareFigures?: boolean
  /** Load no picture: one written as an image or linked stays a link. */
  disableImages?: boolean
  /** Render ```nuphos-visualize fences live. Only for an agent's own replies. */
  visualize?: boolean
  selectInlineCode?: boolean
  teamId?: string
  currentUrl?: string
  onLinkClick?: (href: string, beside: boolean) => boolean
  /** Render a link as a custom node instead of the default anchor (return null to fall through). */
  renderLink?: (href: string, children: ReactNode, options?: LinkRenderOptions) => ReactNode | null
}

export const MessageResponse = memo(
  ({
    children,
    className,
    streaming = false,
    disableRawHtml = false,
    disableDiagrams = false,
    bareFigures = false,
    disableImages = false,
    visualize = false,
    conclusionText = false,
    selectInlineCode = false,
    teamId,
    onLinkClick,
    renderLink,
  }: Props) => {
    const components = useMemo(
      () => createComponents(teamId, onLinkClick, renderLink, bareFigures, disableImages),
      [teamId, onLinkClick, renderLink, bareFigures, disableImages],
    )
    const lifted = useMemo(
      () => (streaming ? null : liftLongFences(children)),
      [children, streaming],
    )
    const basePlugins = useMessagePlugins(children, visualize, !disableDiagrams)
    const plugins = useMemo(() => withBlocks(basePlugins, visualize), [basePlugins, visualize])
    // A Markdown block seen as text keeps the limits of the message it is in.
    const Nested = useMemo(
      () =>
        function NestedMarkdown({ children: text }: { children: string }) {
          return (
            <MessageResponse
              disableRawHtml={disableRawHtml}
              disableDiagrams={disableDiagrams}
              disableImages={disableImages}
              teamId={teamId}
              onLinkClick={onLinkClick}
              renderLink={renderLink}
            >
              {text}
            </MessageResponse>
          )
        },
      [disableRawHtml, disableDiagrams, disableImages, teamId, onLinkClick, renderLink],
    )
    const mermaid = useMermaidOptions()
    const translations = useMemo(
      () => ({ ...getStreamdownTranslations(), ...getMermaidTranslations() }),
      [],
    )

    return (
      <div
        data-conclusion-text={conclusionText ? '' : undefined}
        {...(selectInlineCode ? inlineCodeSelectionHandlers : undefined)}
        className={clsx(
          // break-words: a long unbroken token (an OAuth URL) wraps instead of
          // overflowing the column.
          'message-response min-w-0 break-words text-[14px] text-main [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
          // Inline code: subtle pill (the `:not(pre)>code` selector dodges fenced code);
          // a path link's code keeps the link color.
          '[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-surface-muted [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[13.5px] [&_:not(pre):not(a)>code]:text-main',
          streaming && 'agent-streaming-response',
          className,
        )}
      >
        <MarkdownContext.Provider value={Nested}>
          <LongFencesContext.Provider value={lifted?.bodies ?? NO_BODIES}>
            <Streamdown
              mode={streaming ? 'streaming' : 'static'}
              isAnimating={streaming}
              controls={bareFigures ? BARE_FIGURES : STREAMDOWN_CONTROLS}
              mermaid={mermaid}
              translations={translations}
              lineNumbers={false}
              // cjk: ends an autolink at CJK punctuation. Without it `https://…/ec2，然後`
              // swallows the rest of the sentence into the href.
              plugins={plugins}
              remarkPlugins={messageRemarkPlugins}
              skipHtml={disableRawHtml}
              rehypePlugins={disableRawHtml ? markdownOnlyRehypePlugins : messageRehypePlugins}
              components={components}
            >
              {lifted?.markdown ?? children}
            </Streamdown>
          </LongFencesContext.Provider>
        </MarkdownContext.Provider>
      </div>
    )
  },
  (prev, next) =>
    prev.children === next.children &&
    prev.className === next.className &&
    prev.teamId === next.teamId &&
    prev.streaming === next.streaming &&
    prev.disableRawHtml === next.disableRawHtml &&
    prev.disableDiagrams === next.disableDiagrams &&
    prev.bareFigures === next.bareFigures &&
    prev.disableImages === next.disableImages &&
    prev.visualize === next.visualize &&
    prev.conclusionText === next.conclusionText &&
    prev.selectInlineCode === next.selectInlineCode &&
    prev.onLinkClick === next.onLinkClick &&
    prev.renderLink === next.renderLink,
)

MessageResponse.displayName = 'MessageResponse'

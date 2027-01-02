// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import { ARTIFACT_DOCUMENT_TYPE } from '../components/agent/artifacts/artifactTypography'
import { FilePreviewFrame } from '../components/agent/artifacts/FilePreviewFrame'
import { MessageResponse } from '../components/agent/MessageResponse'
import { composerDraftKey } from '../components/agent/panel/composerDrafts'
import { isCsvFile, readCsvSheet } from '../lib/csvPreview'
import { filePreviewKind, filePreviewTitle } from '../lib/filePreviews'
import { PrivateMedia } from '../mexerica/broadcast-mode/PrivateMedia'
import { PrivateVideo } from '../mexerica/broadcast-mode/PrivateVideo'
import { SelectionCiteToolbar } from '../mexerica/citations/SelectionCiteToolbar'

import { SpreadsheetTable } from './SpreadsheetTable'

import type { ArtifactViewMode } from '../components/agent/artifacts/ArtifactToolbar'
import type { useRuntimeFiles } from '../hooks/useRuntimeFiles'
import type { runtimeFilePreview } from '../lib/runtimeFileLink'

// Percent sizes of the media need a box as large as the pane.
const FILL_PANE = 'flex h-full min-h-0 w-full items-center justify-center'

type Preview = NonNullable<ReturnType<typeof runtimeFilePreview>>
type Media = NonNullable<ReturnType<typeof useRuntimeFiles>['media']>

/**
 * A workspace file read inline. HTML is drawn in the locked file frame (no
 * script, no network), Markdown reads as a document and CSV as a table, unless
 * the source was asked for; anything else is its text.
 */
export function RuntimeContentPreview({
  preview,
  fileName,
  filePath,
  conversationId,
  teamId,
  view,
  onStuck,
}: {
  preview: Preview
  fileName: string
  filePath?: string
  conversationId?: string | null
  teamId: string
  view: ArtifactViewMode
  /** Its page took too long to draw and was closed. */
  onStuck: () => void
}) {
  const citeRef = useRef<HTMLElement | null>(null)
  const draftKey = conversationId ? composerDraftKey(teamId, conversationId) : undefined

  if ('image' in preview) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-state-selected p-6">
        <PrivateMedia itemKey={preview.image} className={FILL_PANE}>
          <img
            src={preview.image}
            alt={fileName}
            className="max-h-full max-w-full rounded object-contain"
          />
        </PrivateMedia>
      </div>
    )
  }
  const kind = view === 'preview' ? filePreviewKind(fileName) : null

  const sheet = view === 'preview' && isCsvFile(fileName) ? csvSheet(preview.text, fileName) : null

  if (sheet) return <SpreadsheetTable sheet={sheet} />
  if (kind === 'html') {
    return (
      <div className="flex min-h-0 flex-1">
        <FilePreviewFrame
          html={preview.text}
          title={filePreviewTitle(fileName)}
          className="h-full w-full"
          onStuck={onStuck}
        />
      </div>
    )
  }
  if (kind === 'markdown') {
    return (
      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        <article
          ref={(el) => {
            citeRef.current = el
          }}
          className="mx-auto w-full max-w-[72ch] px-4 pb-12 pt-6"
        >
          <MessageResponse className={ARTIFACT_DOCUMENT_TYPE} teamId={teamId}>
            {preview.text}
          </MessageResponse>
        </article>
        <SelectionCiteToolbar
          rootRef={citeRef}
          draftKey={draftKey}
          target={{ kind: 'file', filePath: filePath ?? fileName, mode: 'document' }}
        />
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
      <pre
        ref={(el) => {
          citeRef.current = el
        }}
        className="min-h-full p-4 font-mono text-[12px] leading-6 text-secondary"
      >
        <code>{preview.text}</code>
      </pre>
      <SelectionCiteToolbar
        rootRef={citeRef}
        draftKey={draftKey}
        target={{ kind: 'file', filePath: filePath ?? fileName, sourceText: preview.text }}
      />
    </div>
  )
}

/** Null for a table too large to draw, which then reads as its text. */
function csvSheet(text: string, name: string) {
  try {
    return readCsvSheet(text, name)
  } catch {
    return null
  }
}

/** Video, audio, a PDF or a large image, played from its transfer URL. */
export function RuntimeMediaPreview({ media, fileName }: { media: Media; fileName: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-state-selected p-6">
      <MediaElement media={media} fileName={fileName} />
    </div>
  )
}

function MediaElement({ media, fileName }: { media: Media; fileName: string }) {
  if (media.kind === 'audio') return <audio src={media.url} controls className="w-full max-w-md" />

  return (
    <PrivateMedia
      itemKey={media.url}
      kind={media.kind === 'pdf' ? 'document' : media.kind === 'video' ? 'video' : 'image'}
      className={FILL_PANE}
    >
      <VisualElement media={media} fileName={fileName} />
    </PrivateMedia>
  )
}

function VisualElement({ media, fileName }: { media: Media; fileName: string }) {
  if (media.kind === 'video')
    return (
      <PrivateVideo
        itemKey={media.url}
        src={media.url}
        controls
        className="max-h-full max-w-full rounded"
      />
    )
  if (media.kind === 'pdf')
    return <iframe src={media.url} title={fileName} className="h-full w-full rounded bg-white" />

  return (
    <img src={media.url} alt={fileName} className="max-h-full max-w-full rounded object-contain" />
  )
}

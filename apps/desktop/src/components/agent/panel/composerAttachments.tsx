// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { File as FileIcon, Folder as FolderIcon, LoaderCircle, RotateCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'
import { saveAnnotatedAttachment } from '../../../mexerica/image-annotation/saveAnnotatedAttachment'
import { UiIcon } from '../../ui/ui-icon'

import { setAttachmentDragData } from './attachmentDrag'
import { isImageAttachmentPath } from './attachments'
import { ImageLightbox } from './ImageLightbox'
import { ImageAttachmentThumb } from './messageInline'
import { fileNameFromPath } from './textUtils'
import { PrivateMediaPosition } from '../../../mexerica/broadcast-mode/mediaLabel'
import { useBroadcastModeEnabled } from '../../../mexerica/broadcast-mode/broadcastStore'

import type { useComposerPaste } from './useComposerPaste'

type Pastes = ReturnType<typeof useComposerPaste>

function PasteChip({ item, pastes }: { item: Pastes['items'][number]; pastes: Pastes }) {
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 150)

    return () => window.clearTimeout(timer)
  }, [])
  const failed = item.status === 'failed'

  return (
    <div className="relative h-12 w-12 shrink-0 rounded-lg border border-line-control bg-surface-sheet">
      {failed ? (
        <button
          type="button"
          title={t('Could not attach files')}
          aria-label={t('Retry')}
          className="flex h-full w-full items-center justify-center text-status-danger"
          onClick={() => pastes.retry(item.id)}
        >
          <RotateCw size={16} />
        </button>
      ) : (
        <div
          role="status"
          aria-label={item.name}
          className="flex h-full w-full items-center justify-center text-secondary"
        >
          {slow && <LoaderCircle size={16} className="animate-spin" />}
        </div>
      )}
      <button
        type="button"
        aria-label={t('Remove file {name}', { name: item.name })}
        className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-main bg-elevated text-secondary shadow-sm hover:text-main"
        onClick={() => pastes.remove(item.id)}
      >
        <X size={10} />
      </button>
    </div>
  )
}

export function AttachmentChips({
  filePaths,
  folderPaths,
  imageThumbs,
  deferredPreviewPaths,
  onPreview,
  onRemove,
  onReplaceImage,
  pastes,
}: {
  filePaths: string[]
  folderPaths: Set<string>
  imageThumbs: Record<string, string>
  deferredPreviewPaths: string[]
  onPreview: (filePath: string) => void
  onRemove: (filePath: string) => void
  onReplaceImage?: (oldPath: string, newPath: string, previewUrl: string) => void
  pastes: Pastes
}) {
  const [preview, setPreview] = useState<string | null>(null)
  const broadcasting = useBroadcastModeEnabled()
  const previewable = filePaths.filter(
    (p) => isImageAttachmentPath(p) && !deferredPreviewPaths.includes(p) && imageThumbs[p],
  )
  const previewIndex = preview === null ? -1 : previewable.indexOf(preview)
  const images = filePaths.filter(isImageAttachmentPath)

  return (
    // Attachments sit on their own row above the input so they
    // lay out cleanly instead of crowding the bottom toolbar. Dragging one
    // (the thumbnail's image is draggable on its own) hands its path to
    // whichever chat it is dropped on.
    <div
      data-private-area=""
      className="mb-2 flex flex-wrap items-center gap-2"
      onDragStart={(e) => {
        const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-attachment-path]')

        if (chip?.dataset.attachmentPath)
          setAttachmentDragData(e.dataTransfer, [chip.dataset.attachmentPath])
      }}
    >
      {filePaths.map((filePath) => {
        const isFolder = folderPaths.has(filePath)
        const isImage = isImageAttachmentPath(filePath)
        const deferred = deferredPreviewPaths.includes(filePath)
        const removeAttachment = () => onRemove(filePath)

        if (isImage && !deferred) {
          return (
            <div key={filePath} data-attachment-path={filePath} className="contents">
              <PrivateMediaPosition
                value={images.length > 1 ? images.indexOf(filePath) + 1 : undefined}
              >
                <ImageAttachmentThumb
                  url={imageThumbs[filePath]}
                  fileName={fileNameFromPath(filePath)}
                  badge={`#${String(images.indexOf(filePath) + 1)}`}
                  onRemove={removeAttachment}
                  onOpen={() => setPreview(filePath)}
                />
              </PrivateMediaPosition>
            </div>
          )
        }
        const name = fileNameFromPath(filePath)
        const typeLabel = (
          isFolder ? t('Folder') : name.includes('.') ? name.split('.').pop()! : t('File')
        ).toUpperCase()
        const label = (
          <>
            <span
              className="truncate text-[12.5px] leading-tight text-main"
              title={
                isFolder
                  ? t('{path} (folder)', { path: filePath })
                  : broadcasting && isImage
                    ? undefined
                    : filePath
              }
            >
              {name}
            </span>
            <span className="text-[10px] font-medium uppercase leading-tight text-tertiary">
              {typeLabel}
            </span>
          </>
        )

        return (
          <div
            key={filePath}
            data-attachment-path={deferred ? undefined : filePath}
            draggable={!deferred}
            // Canvas-coloured, so the chip still reads against the
            // composer now that the composer itself is the light surface.
            className="surface-raised group relative flex h-12 max-w-[220px] items-center gap-2.5 rounded-lg bg-agentCanvas pl-2 pr-3"
          >
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-surface-sunken">
              <UiIcon
                size={14}
                icon={isFolder ? FolderIcon : FileIcon}
                className={clsx('h-3.5 w-3.5', isFolder ? 'text-secondary' : 'text-tertiary')}
              />
            </div>
            {isImage ? (
              <button
                type="button"
                className="flex min-w-0 cursor-zoom-in flex-col text-left hover:underline"
                aria-label={t('Preview {name}', { name })}
                onClick={() => {
                  setPreview(filePath)
                  onPreview(filePath)
                }}
              >
                {label}
              </button>
            ) : (
              <div className="flex min-w-0 flex-col">{label}</div>
            )}
            <button
              type="button"
              onClick={removeAttachment}
              className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-main bg-elevated text-secondary shadow-sm hover:text-main"
              title={isFolder ? t('Remove folder') : t('Remove file')}
              aria-label={
                isFolder ? t('Remove folder {name}', { name }) : t('Remove file {name}', { name })
              }
            >
              <X className="h-2.5 w-2.5" strokeWidth={2.5} />
            </button>
          </div>
        )
      })}
      {pastes.items.map((item) => (
        <PasteChip key={item.id} item={item} pastes={pastes} />
      ))}
      <ImageLightbox
        images={previewable.map((p) => ({ url: imageThumbs[p], fileName: fileNameFromPath(p) }))}
        index={previewIndex < 0 ? null : previewIndex}
        onIndexChange={(index) => setPreview(index === null ? null : (previewable[index] ?? null))}
        loadOriginalImage={
          onReplaceImage
            ? async (idx) => {
                const path = previewable[idx]

                if (!path) return null
                const orig = await api.readOriginalImageAttachment(path).catch(() => null)

                if (!orig) return null

                return new Blob([new Uint8Array(orig.bytes)], { type: orig.mimeType })
              }
            : undefined
        }
        onAnnotateImage={
          onReplaceImage
            ? async (idx, file) => {
                const oldPath = previewable[idx]

                if (!oldPath) return
                const saved = await saveAnnotatedAttachment(file)

                onReplaceImage(oldPath, saved.filePath, saved.previewUrl)
                setPreview((current) => (current === oldPath ? saved.filePath : current))
              }
            : undefined
        }
      />
    </div>
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Dialog } from '@base-ui/react/dialog'

import { ActiveAnnotationSession } from '../image-annotation/ActiveAnnotationSession.tsx'

import type { Size } from '../image-annotation/annotationModel.ts'

export function SimulatorAnnotation({
  imageUrl,
  fileName,
  naturalSize,
  onSave,
  onCancel,
}: {
  imageUrl: string
  fileName: string
  naturalSize: Size
  onSave: (file: File) => Promise<void>
  onCancel: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-lightbox bg-[var(--viewer-scrim)] opacity-100 backdrop-blur-[4px]" />
        <Dialog.Popup
          aria-label={fileName}
          className="titlebar-no-drag fixed inset-0 z-lightbox flex flex-col outline-none"
        >
          <ActiveAnnotationSession
            imageUrl={imageUrl}
            fileName={fileName}
            naturalSize={naturalSize}
            onSave={onSave}
            onCancel={onCancel}
          >
            {({ overlay, toolbar }) => (
              <>
                <div className="flex min-h-0 flex-1 items-center justify-center p-4">
                  <div className="relative max-h-full max-w-full">
                    <img
                      src={imageUrl}
                      alt={fileName}
                      className="block max-h-[calc(100vh-6rem)] max-w-full rounded-lg object-contain shadow-2xl"
                    />
                    {overlay}
                  </div>
                </div>
                <div className="flex justify-center p-4">{toolbar}</div>
              </>
            )}
          </ActiveAnnotationSession>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

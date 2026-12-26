import { ImagePlus, Music, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

type Photo = { image: HTMLImageElement; name: string }

export function LocalMedia({
  photo,
  audio,
  pickPhoto,
  pickAudio,
}: {
  photo?: Photo
  audio?: File
  pickPhoto?: (p?: Photo) => void
  pickAudio?: (file?: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const label = pickPhoto ? t('Choose image') : t('Choose audio')
  const name = pickPhoto ? photo?.name : audio?.name

  async function choose(file?: File) {
    if (!file) return
    if (
      pickPhoto &&
      (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 12 * 1024 * 1024)
    ) {
      toast.error(t('Use a PNG or JPEG image up to 12 MB.'))

      return
    }
    if (pickAudio && (!file.type.startsWith('audio/') || file.size > 20 * 1024 * 1024)) {
      toast.error(t('Use an audio file up to 20 MB.'))

      return
    }
    const url = URL.createObjectURL(file)

    setBusy(true)
    try {
      if (pickPhoto) {
        const image = new Image()

        image.src = url
        await image.decode()
        if (image.naturalHeight * image.naturalWidth > 40000000) throw new Error('Image too large')
        if (input.current) pickPhoto({ image, name: file.name })
      } else {
        const source = new Audio()

        await new Promise<void>((resolve, reject) => {
          source.onloadedmetadata = () => resolve()
          source.onerror = () => reject(new Error('Unsupported media'))
          source.preload = 'metadata'
          source.src = url
        })
        if (input.current) pickAudio?.(file)
      }
    } catch (error) {
      toast.apiError(t('Could not load the media'), error)
    } finally {
      URL.revokeObjectURL(url)
      setBusy(false)
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        type="file"
        ref={input}
        hidden
        accept={pickPhoto ? 'image/png,image/jpeg' : 'audio/*'}
        onChange={(e) => {
          void choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {pickPhoto ? <ImagePlus size={16} /> : <Music size={16} />}
        {label}
      </Button>
      {name && (
        <>
          <span dir="auto" className="truncate text-xs text-secondary">
            {name}
          </span>
          <IconButton
            label={pickPhoto ? t('Remove image') : t('Remove audio')}
            icon={<X />}
            onClick={() => {
              pickPhoto?.()
              pickAudio?.()
            }}
          />
        </>
      )}
    </div>
  )
}

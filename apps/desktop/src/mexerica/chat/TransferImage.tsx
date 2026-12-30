import { useState } from 'react'

/** The original remains available to the click, copy and download handlers outside this image. */
export function TransferImage({
  url,
  preview,
  alt,
  className,
  onError,
}: {
  url: string
  preview?: string
  alt: string
  className: string
  onError?: () => void
}) {
  const [failedPreview, setFailedPreview] = useState<string>()
  const small = preview?.startsWith('data:image/webp;base64,') && preview !== failedPreview

  return (
    <img
      src={small ? preview : url}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (small) setFailedPreview(preview)
        else onError?.()
      }}
    />
  )
}

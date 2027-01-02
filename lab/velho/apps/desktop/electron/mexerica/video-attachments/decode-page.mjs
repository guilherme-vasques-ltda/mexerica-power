export function seekClip(video, seconds) {
  if (video.currentTime === seconds) return Promise.resolve()

  return new Promise((resolve, reject) => {
    const listeners = new AbortController()
    const options = { once: true, signal: listeners.signal }

    video.addEventListener(
      'seeked',
      () => {
        listeners.abort()
        resolve()
      },
      options,
    )
    video.addEventListener(
      'error',
      () => {
        listeners.abort()
        reject(new Error('invalid_media'))
      },
      options,
    )
    video.currentTime = seconds
  })
}

export async function loadClip(mime, encoded, maxSeconds, seek) {
  const bytes = Uint8Array.fromBase64(encoded)
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
  const video = document.createElement('video')

  video.muted = true
  video.preload = 'auto'
  document.body.append(video)
  try {
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, { once: true })
      video.addEventListener('error', reject, { once: true })
      video.src = url
    })

    if (!video.videoWidth || !video.videoHeight) return null
    if (mime !== 'video/webm' || video.duration !== Infinity) return video.duration
    await seek(video, maxSeconds + 0.001)

    return Number.isFinite(video.duration) ? video.duration : video.currentTime
  } catch {
    URL.revokeObjectURL(url)

    return null
  }
}

export async function sampleClip(times, maxEdge, seek) {
  const video = document.querySelector('video')

  if (!video || !video.videoWidth || !video.videoHeight) return null
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight))

  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d', { alpha: false })

  if (!context) return null
  const frames = []

  try {
    for (const atMs of times) {
      const seconds = atMs / 1000

      if (video.currentTime !== seconds) {
        let callback
        const fresh = new Promise((resolve) => {
          callback = video.requestVideoFrameCallback(resolve)
        })

        try {
          await Promise.all([fresh, seek(video, seconds)])
        } finally {
          video.cancelVideoFrameCallback(callback)
        }
      }
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      frames.push(canvas.toDataURL('image/jpeg', 0.72))
    }

    return frames
  } finally {
    const url = video.src

    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    canvas.width = 0
    canvas.height = 0
  }
}

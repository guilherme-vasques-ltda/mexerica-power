const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

/**
 * The paused picture as the window shows it. A video from the file storage may play here, but the
 * page may not read its pixels, so main copies that part of the window instead.
 */
export async function shownFrame(video: HTMLVideoElement): Promise<Blob> {
  const box = video.getBoundingClientRect()
  const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight)
  const width = video.videoWidth * scale
  const height = video.videoHeight * scale
  const layer = video.parentElement!
  const { zIndex } = layer.style
  const { cssText } = video.style

  // Only the picture: no player controls, focus ring, side arrows, notices or rounded corners over it.
  video.controls = false
  Object.assign(video.style, { borderRadius: '0', outline: 'none' })
  layer.style.zIndex = '2147483647'
  try {
    await nextFrame()
    await nextFrame()
    const bytes = await window.api.mexericaCaptureVideoFrame({
      x: box.left + (box.width - width) / 2,
      y: box.top + (box.height - height) / 2,
      width,
      height,
    })

    return new Blob([bytes], { type: 'image/png' })
  } finally {
    video.controls = true
    video.style.cssText = cssText
    layer.style.zIndex = zIndex
  }
}

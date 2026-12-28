// Runs inside the offline game. The only sources are the local files chosen in the studio.
/** @param {import('./media').GameMedia} [media] */
export function loadGameMedia(media = {}) {
  const images = {}
  const sounds = new Map()

  for (const slot of ['background', 'hero', 'gem', 'hazard']) {
    const src = media[slot]

    if (!src || !/^data:image\/(?:png|jpeg|webp);base64,/u.test(src)) continue
    const image = new Image()

    image.src = src
    images[slot] = image
  }
  for (const slot of ['hit', 'pickup', 'win', 'voice']) {
    const src = media[slot]

    if (!src || !/^data:audio\/(?:mpeg|wav);base64,/u.test(src)) continue
    const sound = new Audio()

    sound.preload = 'auto'
    sound.src = src
    sounds.set(slot, sound)
  }

  function play(event, audioContext) {
    if (!audioContext || audioContext.state === 'closed') return false
    const sound = sounds.get({ voice: 'voice', hit: 'hit', gem: 'pickup', complete: 'win' }[event])

    if (!sound || sound.error) return false
    sound.currentTime = 0
    void sound.play().catch(() => undefined)

    return true
  }

  function stop() {
    for (const sound of sounds.values()) {
      sound.pause()
      sound.currentTime = 0
    }
  }

  return { images, play, stop }
}

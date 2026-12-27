import { currentJoin, paintContinuity } from '../art/continuity'
import { findAccents } from './accents'
import type { Accent } from './accents'
import { paintBook } from '../art/book'
import { paintEdition } from '../art/editions'
import { paintShot } from '../art/production'
import { paintSamba } from '../art/samba'
import { paintPulso } from '../art/pulso'
import { isClip, isPhoto, materials, voiceIds } from '../production'

import { displayFont, launchPainter, sambaFonts } from './launchArt'
import { mixAudio } from './mix'
import { MediaProblem } from './problem'

import type { Production, Project } from '../production'

function loadVideo(url: string) {
  const el = document.createElement('video')

  el.playsInline = true
  el.muted = true
  el.preload = 'auto'

  return new Promise<HTMLVideoElement>((resolve, reject) => {
    const fail = () => reject(new Error('Cannot read clip'))
    const timer = setTimeout(fail, 15000)

    el.onloadeddata = () => {
      clearTimeout(timer)
      if (
        !Number.isFinite(el.duration) ||
        !el.videoWidth ||
        el.videoWidth * el.videoHeight > 16777216
      )
        fail()
      else resolve(el)
    }
    el.onerror = () => {
      clearTimeout(timer)
      fail()
    }
    el.src = url
  })
}
async function loadImage(url: string) {
  const img = new Image()

  img.src = url
  await img.decode()
  if (img.naturalWidth * img.naturalHeight > 40000000) throw new Error('Image too large')

  return img
}
export function sceneAt(p: Production, t: number) {
  const at = p.cenas.findIndex((s) => s.fim > t)

  return at < 0 ? p.cenas.length - 1 : at
}
function clipAt(p: Production, t: number) {
  if (p.estilo === 'pulso') {
    if (t < 1.8) return { key: 'mesa', offset: 1.34 + t * 0.52, rate: 0.52 }
    if (t >= 6.48 && t < 7) return { key: 'mesa', offset: 89 / 30 + (t - 6.48) * 1.4, rate: 1.4 }
    if (t >= 14.2 && t < 18.5) return { key: 'show', offset: 0.48 + (t - 14.2), rate: 1 }

    return
  }
  const scene = p.cenas[sceneAt(p, t)]

  if (scene.midia) return { key: scene.midia, offset: scene.corte + t - scene.inicio, rate: 1 }
}

export async function prepareCut({ plan, files }: Project, levels: ReadonlyMap<string, number>) {
  const urls: string[] = []
  const images = new Map<string, HTMLImageElement>()
  const videos = new Map<string, HTMLVideoElement>()
  const urlOf = (file: Blob) => {
    const url = URL.createObjectURL(file)

    urls.push(url)

    return url
  }
  const pause = () => {
    for (const video of videos.values()) video.pause()
  }
  const dispose = () => {
    pause()
    for (const el of videos.values()) {
      el.removeAttribute('src')
      el.load()
    }
    for (const url of urls) URL.revokeObjectURL(url)
  }

  try {
    await document.fonts.load('900 30px "Nunito Variable"')
    const wanted = materials(plan)

    if (plan.estilo === 'samba') await sambaFonts()
    if (plan.marca) await displayFont()
    const launch = plan.estilo === 'lancamento' ? await launchPainter() : undefined
    const optional = Boolean(launch) || plan.estilo === 'encaixe'
    const missing = optional ? [] : wanted.filter((a) => !files.has(a.id))
    let pixels = 0

    for (const a of wanted) {
      const file = files.get(a.id)

      if (!file) continue
      if (isPhoto(a)) {
        const img = await loadImage(urlOf(file)).catch((cause: unknown) => {
          throw new MediaProblem(a.id, 'decode', cause)
        })

        pixels += img.naturalHeight * img.naturalWidth
        images.set(a.id, img)
      } else if (isClip(a)) {
        // Probe compatible QuickTime containers with Chromium's ISO media demuxer.
        // Keep the original bytes and MIME in the project, including on rejection.
        const clip = file.type === 'video/quicktime' ? file.slice(0, file.size, 'video/mp4') : file
        const video = await loadVideo(urlOf(clip)).catch((cause: unknown) => {
          throw new MediaProblem(a.id, 'decode', cause)
        })

        pixels += video.videoHeight * video.videoWidth
        videos.set(a.id, video)
      }
      if (pixels > 60000000 || videos.size > 16) throw new MediaProblem(a.id, 'size')
    }
    if (!optional && plan.estilo && plan.estilo !== 'samba' && plan.estilo !== 'loop') {
      const logo = new URL(
        `${import.meta.env.BASE_URL}mexerica/logo/mexerica-logo-escuro.svg`,
        document.baseURI,
      )

      images.set('logo', await loadImage(logo.href))
    }
    for (const s of plan.cenas) {
      const point = clipAt(plan, s.fim - 0.001)
      const el = point && videos.get(point.key)

      if (el && point && point.offset > el.duration + 0.05)
        throw new MediaProblem(point.key, 'short')
    }
    const cues = plan.faixas
      .filter((c) => files.has(c.id))
      .map((c) => ({ ...c, ganho: c.ganho * (levels.get(c.id) ?? 1) }))
    const shortVoices = new Map<string, number>()
    const accents: Accent[] = []
    const wave = new Float32Array(plan.segundos * 100)
    const mix = cues.length
      ? await mixAudio(
          plan.segundos,
          cues,
          files,
          voiceIds(plan),
          launch ? true : { onShortVoice: (id, end) => shortVoices.set(id, end) },
          !plan.estilo || plan.estilo === 'samba'
            ? (id, source, cuts) => {
                const kind = plan.ativos.find((a) => a.id === id)?.tipo

                if (kind !== 'musica' && kind !== 'efeito') return
                const channels = Array.from({ length: source.numberOfChannels }, (_, i) =>
                  source.getChannelData(i),
                )

                accents.push(...findAccents(channels, source.sampleRate, kind, cuts))
              }
            : undefined,
          wave,
        )
      : null
    const audio = mix ? urlOf(mix) : null
    const complete = !missing.length
    let playbackError = false

    function paint(canvas: HTMLCanvasElement, time: number, playing: boolean, edit: Production) {
      if (launch) {
        launch(canvas, time, edit)

        return false
      }
      if (
        edit.estilo &&
        edit.estilo !== 'samba' &&
        edit.estilo !== 'pulso' &&
        edit.estilo !== 'encaixe'
      ) {
        paintEdition(canvas, time, edit, sceneAt(edit, time), images.get('logo'))

        return false
      }
      const point = clipAt(edit, time)
      const el = point && videos.get(point.key)

      if (playbackError) throw new Error('Playback interrupted')
      for (const video of videos.values()) if (video !== el || !playing) video.pause()
      if (playing) {
        const next = clipAt(edit, time + 0.25)

        if (next && next.key !== point?.key) {
          const upcoming = videos.get(next.key)
          const start = next.offset - 0.25 * next.rate

          if (upcoming && !upcoming.seeking && Math.abs(upcoming.currentTime - start) > 0.28)
            upcoming.currentTime = Math.max(0, start)
        }
      }
      if (point && el) {
        const desired = Math.min(Math.max(0, el.duration - 0.01), point.offset)

        if (el.playbackRate !== point.rate) el.playbackRate = point.rate
        if (!el.seeking && Math.abs(el.currentTime - desired) > (playing ? 0.105 : 0.012))
          el.currentTime = desired
        if (playing && el.paused && !el.ended)
          void el.play().catch((err: unknown) => {
            if (!(err instanceof DOMException && err.name === 'AbortError')) playbackError = true
          })
      }
      if (edit.estilo === 'encaixe') {
        paintBook(
          canvas,
          edit,
          sceneAt(edit, time),
          time,
          images,
          el ?? (point && images.get(point.key)),
        )
      } else if (edit.estilo === 'pulso' && images.has('antes') && images.has('depois')) {
        paintPulso(canvas, time, images, el, new Map(edit.cenas.map((s) => [s.id, s.texto])))
      } else {
        const index = sceneAt(edit, time)
        const shot = edit.cenas[index]
        const link = currentJoin(edit, index, time)
        let anchor

        if (edit.estilo === 'samba') {
          paintShot(canvas, time, { ...shot, texto: '' }, el)
          paintSamba(canvas, time, shot)
        } else
          anchor = paintShot(
            canvas,
            time,
            shot,
            el ?? (point && images.get(point.key)),
            edit.marca,
            link?.index,
          )
        paintContinuity(canvas, edit, link, anchor)
      }

      return Boolean(el?.seeking)
    }

    async function drawFrame(
      canvas: HTMLCanvasElement,
      time: number,
      edit: Production,
      signal: AbortSignal,
    ) {
      const point = clipAt(edit, time)
      const video = point && videos.get(point.key)
      const until = performance.now() + 8000

      while (paint(canvas, time, false, edit)) {
        if (!video) throw new Error('Missing clip')
        signal.throwIfAborted()
        if (performance.now() > until) throw new Error('Clip did not seek')
        await new Promise<void>((ok, fail) => {
          const finish = () => {
            clearTimeout(timeout)
            signal.removeEventListener('abort', finish)
            video.removeEventListener('seeked', finish)
            if (video.error) fail(new Error('Clip did not decode'))
            else ok()
          }
          const timeout = setTimeout(finish, 250)

          video.addEventListener('seeked', finish, { once: true })
          signal.addEventListener('abort', finish, { once: true })
          if (!video.seeking) finish()
        })
      }
    }

    return {
      drawFrame,
      paint,
      pause,
      dispose,
      audio,
      mix,
      complete,
      missing,
      shortVoices,
      accents,
      wave,
    }
  } catch (err) {
    dispose()
    throw err
  }
}
export type Cut = Awaited<ReturnType<typeof prepareCut>>

// Do not choose an MP4 video encoder unless we can keep the soundtrack, too.
type Format = 'MP4' | 'WebM'

async function videoSupported(video: VideoEncoderConfig) {
  try {
    return (await VideoEncoder.isConfigSupported(video)).supported
  } catch {
    return false
  }
}

async function audioSupported(audio: AudioEncoderConfig) {
  try {
    return (await AudioEncoder.isConfigSupported(audio)).supported
  } catch {
    return false
  }
}

async function codec(format: Format, scale: 1 | 2, landscape: boolean, sound: boolean) {
  if (typeof VideoEncoder === 'undefined') return
  const mp4 = format === 'MP4'
  const video: VideoEncoderConfig = {
    ...(mp4
      ? { codec: scale === 2 ? 'avc1.420028' : 'avc1.42E01F', avc: { format: 'avc' } }
      : { codec: 'vp09.00.40.08' }),
    width: (landscape ? 960 : 540) * scale,
    height: (landscape ? 540 : 960) * scale,
    framerate: 30,
    bitrate: scale === 2 ? 10200000 : 4500000,
    latencyMode: 'quality',
  }
  const audio: AudioEncoderConfig = {
    ...(mp4 ? { codec: 'mp4a.40.2', aac: { format: 'aac' } } : { codec: 'opus' }),
    sampleRate: 48000,
    numberOfChannels: 2,
    bitrate: 192000,
  }

  if (sound && !(await audioSupported(audio))) return
  // VP9 signals the full-range YUV matrix in the bitstream. Some decoders
  // ignore the WebM Colour element for VP8 and assume limited-range 601.
  if (await videoSupported(video)) return { format, video, audio }
  if (!mp4) {
    const legacy = { ...video, codec: 'vp8' }

    if (await videoSupported(legacy)) return { format, video: legacy, audio }
  }
}

export async function formats(landscape: boolean, sound: boolean) {
  const [primary, small, alternate, fallback] = await Promise.all([
    codec('MP4', 2, landscape, sound),
    codec('MP4', 1, landscape, sound),
    codec('WebM', 2, landscape, sound),
    codec('WebM', 1, landscape, sound),
  ])
  const hd = (primary ?? alternate)?.format ?? 'MP4 / WebM'
  const sd = (small ?? fallback)?.format ?? 'MP4 / WebM'

  return {
    label: hd === sd ? hd : `1080p · ${hd} / 540p · ${sd}`,
    webm: Boolean(primary && alternate),
  }
}

export async function targetFormat(kind: 1 | 2 | 'webm', landscape: boolean, sound: boolean) {
  if (kind === 'webm') return codec('WebM', 2, landscape, sound)

  return (await codec('MP4', kind, landscape, sound)) ?? codec('WebM', kind, landscape, sound)
}

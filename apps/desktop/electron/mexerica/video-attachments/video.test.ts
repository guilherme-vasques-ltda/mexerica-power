import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  VIDEO_LIMITS,
  frameTimes,
  routeVideo,
  videoDurationMs,
} from '../../../shared/mexerica/video-attachments.ts'
import { webm as writtenWebm } from '../../main/local-runtime/webm.ts'

import { videoHeader } from './header.ts'

const clip = { mime: 'video/mp4', size: VIDEO_LIMITS.bytes } as const

test('uses native video only when both the observed model and the route accept this clip', () => {
  const transport = { video: { mimeTypes: ['video/mp4'], bytes: VIDEO_LIMITS.bytes }, image: true }

  assert.equal(routeVideo(clip, ['video', 'image'], transport), 'native')
  assert.equal(routeVideo(clip, ['image'], transport), 'frames')
  assert.equal(
    routeVideo(clip, ['video', 'image'], { ...transport, video: { ...transport.video, bytes: 1 } }),
    'frames',
  )
  assert.equal(routeVideo({ ...clip, mime: 'video/webm' }, ['video'], transport), 'omitted')
  assert.equal(routeVideo(clip, ['text'], transport), 'omitted')
  assert.equal(routeVideo(clip, undefined, transport), 'omitted')
  assert.equal(routeVideo(clip, ['image'], {}), 'omitted')
})

test('samples throughout the clip without seeking to the end or repeating a timestamp', () => {
  assert.deepEqual(frameTimes(3000), [500, 1500, 2500])
  assert.deepEqual(
    frameTimes(60_000),
    [2500, 7500, 12_500, 17_500, 22_500, 27_500, 32_500, 37_500, 42_500, 47_500, 52_500, 57_500],
  )
  assert.deepEqual(frameTimes(1), [0])
  assert.deepEqual(frameTimes(1100), [550])
  assert.deepEqual(frameTimes(0), [])
  assert.deepEqual(frameTimes(60_001), [])
})

test('rejects empty, live and oversized durations while accepting exactly sixty seconds', () => {
  assert.equal(videoDurationMs(60), 60_000)
  assert.equal(videoDurationMs(0.001), 1)
  for (const duration of [0, 60.001, Number.NaN, Number.POSITIVE_INFINITY])
    assert.equal(videoDurationMs(duration), null)
})

test('checks size, extension and the actual container before decoding the clip', () => {
  const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d6d703432', 'hex')
  const mov = Buffer.from('0000001466747970717420200000020071742020', 'hex')
  const webm = Buffer.from(
    '1a45dfa39f4286810142f7810142f2810442f381084282847765626d4287810242858102',
    'hex',
  )
  const mkv = Buffer.from('1a45dfa38b4282886d6174726f736b61', 'hex')

  assert.equal(videoHeader('Tela.MP4', mp4, VIDEO_LIMITS.bytes), 'video/mp4')
  assert.equal(videoHeader('tela.mov', mov), 'video/quicktime')
  assert.equal(videoHeader('tela.webm', webm), 'video/webm')
  assert.equal(
    videoHeader('tela.webm', writtenWebm([], { width: 320, height: 180 }, 1000)),
    'video/webm',
  )
  assert.equal(videoHeader('disfarce.mp4', Buffer.from('%PDF-1.5')), null)
  assert.equal(videoHeader('disfarce.mp4', mov), null)
  assert.equal(videoHeader('disfarce.webm', mkv), null)
  assert.equal(videoHeader('tela.mp4', mp4.subarray(0, 16)), null)
  assert.equal(videoHeader('tela.mp4', mp4, VIDEO_LIMITS.bytes + 1), null)
})

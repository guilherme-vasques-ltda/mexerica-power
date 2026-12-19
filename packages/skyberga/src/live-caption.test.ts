// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import * as v15 from './v1.5.ts'
import { GEMINI_LIVE_SETUP, geminiLiveTokenBody } from './live-gemini.ts'

const { isLiveCaption, liveCaptionText, LIVE_CAPTION_MAX, SKYBERGA_LIVE_CAPTION_IPC } = v15
const caption = { sessionId: 's-1', generation: 2, kind: 'user', text: 'Abre o Safari' }

describe('Live caption contract', () => {
  test('is a new main-to-panel channel beside the frozen Live channels', () => {
    expect(SKYBERGA_LIVE_CAPTION_IPC).toBe('skyberga:v2:live:caption')
    expect(Object.values(v15.SKYBERGA_LIVE_IPC)).not.toContain(SKYBERGA_LIVE_CAPTION_IPC)
  })

  test('accepts the three kinds of line', () => {
    for (const kind of ['user', 'model', 'step'])
      expect(isLiveCaption({ ...caption, kind })).toBe(true)
  })

  test('refuses extra fields, other kinds and a bad scope', () => {
    expect(isLiveCaption({ ...caption, extra: 1 })).toBe(false)
    expect(isLiveCaption({ ...caption, kind: 'tool' })).toBe(false)
    expect(isLiveCaption({ ...caption, generation: -1 })).toBe(false)
    expect(isLiveCaption({ ...caption, generation: 1.5 })).toBe(false)
    expect(isLiveCaption({ ...caption, sessionId: '' })).toBe(false)
    expect(isLiveCaption({ sessionId: 's-1', generation: 2, kind: 'user' })).toBe(false)
    expect(isLiveCaption(null)).toBe(false)
  })

  test('refuses empty, padded, long and unsafe text', () => {
    for (const text of [
      '',
      ' oi',
      'oi ',
      'a\nb',
      'a\u0007b',
      'a\u2028b',
      'a\u202eb',
      'a\ud800b',
      'x'.repeat(LIVE_CAPTION_MAX + 1),
      42,
    ])
      expect(isLiveCaption({ ...caption, text })).toBe(false)
    expect(isLiveCaption({ ...caption, text: 'x'.repeat(LIVE_CAPTION_MAX) })).toBe(true)
    expect(isLiveCaption({ ...caption, text: '😀'.repeat(LIVE_CAPTION_MAX) })).toBe(true)
  })

  test('the normalizer flattens, trims and keeps the end of a long line', () => {
    expect(liveCaptionText('  abre\n\to   Safari\u202e ')).toBe('abre o Safari')
    expect(liveCaptionText('a\ud800b')).toBe('a b')
    expect(liveCaptionText(' \n ')).toBeNull()
    expect(liveCaptionText(7)).toBeNull()
    const long = liveCaptionText('começo ' + 'x'.repeat(300) + ' fim')!

    expect(Array.from(long).length).toBeLessThanOrEqual(LIVE_CAPTION_MAX)
    expect(long.endsWith(' fim')).toBe(true)
    expect(isLiveCaption({ ...caption, text: long })).toBe(true)
    expect(isLiveCaption({ ...caption, text: liveCaptionText('😀'.repeat(300))! })).toBe(true)
  })
})

describe('Gemini Live setup', () => {
  test('asks for both transcriptions, and the token locks the same setup', () => {
    expect(GEMINI_LIVE_SETUP.inputAudioTranscription).toEqual({})
    expect(GEMINI_LIVE_SETUP.outputAudioTranscription).toEqual({})
    expect(geminiLiveTokenBody(0).bidiGenerateContentSetup).toBe(GEMINI_LIVE_SETUP)
  })
})

import assert from 'node:assert/strict'

import { app } from 'electron'

import { decodeSelectedVideo } from '../../electron/mexerica/video-attachments/decode-window.ts'
import { videoHeader } from '../../electron/mexerica/video-attachments/header.ts'

const bytes = Buffer.from(
  `GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAN8EU2bdLpNu4tTq4QVSalmU6yBoU27i1Or
hBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggNB7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirX
sYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECncAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYh9NxK3
ngteZ5yBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgibCBQLqBMJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSH
jUxhdmY2MC4xNi4xMDBzc9ZjwItjxYh9NxK3ngteZ2fIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWj
iERVUkFUSU9ORIeTMDA6MDA6MDMuMDAwMDAwMDAwAB9DtnVBnOeBAKPCgQAAgJADAJ0BKkAAMAAARwiFhYiFhIgCAgJ1qgP4
A/oCBzt54s8zHl4A/v1u8//jmTcwxP+Obf/xYTwOKMj/8VEAo5aBAPoA0QEABRCsABgAGFgv9AAIjAAAo5aBAfQA0QEABRCs
ABgAGFgv9AAIjAAAo5aBAu4A0QEABRCsABgAGFgv9AAIjAAAo7yBA+iAUAMAnQEqQAAwAAQHCIWFiIWEiBWCAnWqA/gCBwjc
wgpjZ4WA/ttR//MEr8g3ah/9GH8MP4Yf3hCjloEE4gDRAQAQEKwAGAAYWC/0AAiMAACjloEF3ADRAQAQEKwAGAAYWC/0AAiM
AACjloEG1gDRAQAQEKwAGAAYWC/0AAiMAACjvIEH0IDQAgCdASpAADAABAcIhYWIhYSIFYIAB5DfrEsiLY9AAP7yZq//+uA/
/5wH//OA/mW/9VU9fikxgKOXgQjKANEBABAQrAAYABo4L/QAAJAs5ECjloEJxADRAQAQEKwAGAAYWC/0AAiMAACjloEKvgDR
AQAQEKwAGAAYWC/0AAiMAAAcU7trtruPs4EAt4r3gQHxggGf8IEDu5CzggPot4r3gQHxggGf8IGPu5GzggfQt4v3gQHxggGf
8IIBFQ==`,
  'base64',
)

app.on('window-all-closed', () => {})
void app
  .whenReady()
  .then(async () => {
    const mime = videoHeader('sample.webm', bytes)

    assert.equal(mime, 'video/webm')
    const signal = new AbortController().signal
    const result = await decodeSelectedVideo({ mime, bytes }, 'frames', signal)

    assert.deepEqual(
      result.frames.map(({ atMs }) => atMs),
      [500, 1500, 2500],
    )
    assert.equal(new Set(result.frames.map((frame) => frame.bytes.toString('base64'))).size, 3)
    assert.deepEqual(await decodeSelectedVideo({ mime, bytes }, 'omitted', signal), {
      durationMs: 3000,
      frames: [],
    })
    const noDuration = Buffer.from(bytes)
    const offset = noDuration.indexOf(Buffer.from('44898840a7700000000000', 'hex'))

    assert.ok(offset >= 0)
    Buffer.from('ec89000000000000000000', 'hex').copy(noDuration, offset)
    const streamed = await decodeSelectedVideo({ mime, bytes: noDuration }, 'frames', signal)

    assert.ok(streamed.durationMs >= 2750 && streamed.durationMs <= 3000)
    assert.equal(
      new Set(streamed.frames.map((frame) => frame.bytes.toString('base64'))).size,
      streamed.frames.length,
    )
    await assert.rejects(decodeSelectedVideo({ mime, bytes: Buffer.alloc(50) }, 'native', signal), {
      code: 'invalid_media',
    })
    console.log(
      'Synthetic WebM: 3 distinct frames at 0.5/1.5/2.5s; missing metadata, omit and corrupt-clip checks passed.',
    )
    app.exit(0)
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })

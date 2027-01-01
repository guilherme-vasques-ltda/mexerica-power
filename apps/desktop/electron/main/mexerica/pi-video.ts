// Lets the Pi on this computer read a video without ffmpeg: it sends the file over loopback, with a
// key only its process holds, and gets the length or still images back from the app's own decoder.
import { randomBytes } from 'node:crypto'

import { isVideoMime } from '../../../shared/mexerica/video-attachments.ts'
import { decodeSelectedVideo } from '../../mexerica/video-attachments/decode-window.ts'

import { loopbackServer, readBody, sameKey } from './ai-gateway-relay.ts'

import type { VideoMode } from '../../../shared/mexerica/video-attachments.ts'
import type { RuntimeProcess } from '../local-runtime/controller-types.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'

const MODES: Record<string, VideoMode> = { '/native': 'native', '/frames': 'frames' }

function answer(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function createPiVideo(decode: typeof decodeSelectedVideo = decodeSelectedVideo) {
  const keys = new Set<string>()
  let last: Promise<unknown> = Promise.resolve()

  /** One video at a time: each opens a hidden window. */
  function inTurn<T>(work: () => Promise<T>) {
    const next = last.then(work)

    last = next.catch(() => null)

    return next
  }

  async function relay(req: IncomingMessage, res: ServerResponse) {
    const given = (req.headers.authorization ?? '').replace(/^Bearer /u, '')
    const mode = MODES[req.url ?? '']
    const mime = req.headers['content-type']

    if (![...keys].some((key) => sameKey(given, key))) return answer(res, 401, {})
    if (req.method !== 'POST' || !mode || !isVideoMime(mime)) return answer(res, 400, {})
    const gone = new AbortController()

    res.once('close', () => gone.abort())
    const bytes = await readBody(req)

    if (!bytes) return answer(res, 413, { code: 'limit' })
    try {
      const { durationMs, frames } = await inTurn(() => decode({ mime, bytes }, mode, gone.signal))

      answer(res, 200, {
        durationMs,
        frames: frames.map((frame) => ({
          atMs: frame.atMs,
          data: frame.bytes.toString('base64'),
        })),
      })
    } catch (error) {
      const limit = (error as { code?: string } | null)?.code === 'limit'

      answer(res, 422, { code: limit ? 'limit' : 'format' })
    }
  }

  const server = loopbackServer(relay, (res) => answer(res, 500, {}))

  return {
    /** An agent process whose Pi can ask for that while it runs, and no longer. */
    wrap(process: RuntimeProcess): RuntimeProcess {
      let key = ''
      const end = () => {
        keys.delete(key)
      }

      process.onExit(end)

      return {
        start: async (options) => {
          end()
          if (options.provider !== 'pi') return process.start(options)
          const port = await server.listen().catch(() => 0)

          // Without it Pi looks for ffmpeg, as on a computer without the app.
          if (!port) return process.start(options)
          key = randomBytes(32).toString('base64url')
          keys.add(key)
          try {
            return await process.start({
              ...options,
              secretEnv: {
                ...options.secretEnv,
                MEXERICA_VIDEO_DECODER: `http://127.0.0.1:${String(port)}`,
                MEXERICA_VIDEO_DECODER_KEY: key,
              },
            })
          } catch (error) {
            end()
            throw error
          }
        },
        stop: () => {
          end()

          return process.stop()
        },
        onExit: (listener) => process.onExit(listener),
      }
    },
    close: () => server.close(),
  }
}

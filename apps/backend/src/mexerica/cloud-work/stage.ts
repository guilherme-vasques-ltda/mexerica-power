// The way between a cloud computer and this server for the package of a work's files: the store file
// transfers go through, by addresses signed for one object and a few minutes. Nothing stays there.
import { randomUUID } from 'node:crypto'
import { request as plain } from 'node:http'
import { request as secure } from 'node:https'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { getStorageProvider } from '@/lib/storage'

const SIGNED_SEC = 15 * 60

export type Stage = {
  /** Where the computer sends the package, or fetches it from. */
  uploadUrl: string
  downloadUrl: string
  read: () => Promise<ReadableStream<Uint8Array>>
  fill: (body: ReadableStream<Uint8Array>) => Promise<void>
  drop: () => Promise<void>
}

/** With its length, which a signed upload needs and `fetch` leaves out of a stream. */
async function put(url: string, body: ReadableStream<Uint8Array>, size: number): Promise<void> {
  const request = (url.startsWith('https:') ? secure : plain)(url, {
    method: 'PUT',
    headers: { 'content-length': size },
  })
  const answered = new Promise<number | undefined>((resolve, reject) => {
    request.once('response', (response) => {
      response.resume()
      resolve(response.statusCode)
    })
    request.once('error', reject)
  })
  const [status] = await Promise.all([answered, pipeline(Readable.fromWeb(body as never), request)])

  if (status !== 200) throw new Error(`The store answered ${String(status)}`)
}

export async function openStage(teamId: string, size: number): Promise<Stage> {
  const provider = getStorageProvider(teamId)
  const ref = {
    bucket: provider.bucket,
    region: provider.region,
    key: `transfers/${teamId}/cloud-work/${randomUUID()}`,
  }
  const [{ url: uploadUrl }, { url: downloadUrl }] = await Promise.all([
    provider.presignUpload(ref.key, null, SIGNED_SEC, size),
    provider.presignDownload(ref, 'files.tar.gz', SIGNED_SEC),
  ])

  return {
    uploadUrl,
    downloadUrl,
    read: async () => {
      const answer = await fetch(downloadUrl)

      if (!answer.ok || !answer.body) throw new Error(`The store answered ${String(answer.status)}`)

      return answer.body
    },
    fill: (body) => put(uploadUrl, body, size),
    drop: () => provider.deleteObject(ref),
  }
}

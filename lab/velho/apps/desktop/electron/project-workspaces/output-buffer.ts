// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { OutputChunk } from '../../src/mexerica/project-workspaces/contract.ts'

const OUTPUT_LIMIT = 1024 * 1024

export class OutputBuffer {
  private readonly chunks: OutputChunk[] = []
  private bytes = 0
  private cursor = 0

  append(stream: OutputChunk['stream'], text: string) {
    if (!text) return
    const clipped = Buffer.from(text).subarray(-OUTPUT_LIMIT).toString('utf8')

    this.chunks.push({ cursor: ++this.cursor, stream, text: clipped })
    this.bytes += Buffer.byteLength(clipped)
    let expired = 0

    while (this.bytes > OUTPUT_LIMIT && expired < this.chunks.length) {
      this.bytes -= Buffer.byteLength(this.chunks[expired++].text)
    }
    if (expired) this.chunks.splice(0, expired)
  }

  since(cursor: number) {
    return this.chunks.filter((chunk) => chunk.cursor > cursor)
  }
}

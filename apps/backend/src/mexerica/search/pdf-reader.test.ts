import { describe, expect, test } from 'bun:test'

import { ReaderStopped } from './limited-process'
import { PDF_LIMITS, readPdf } from './pdf-reader'
import { bestPage } from './snippet'
import { makePdf } from './test-pdf'

// The memory in use is read from /proc, which only Linux has.
describe.skipIf(process.platform !== 'linux')('reading a PDF in its own limited process', () => {
  test('gives the text of each page, an empty page included', async () => {
    const found = await readPdf(makePdf(['', 'Multa rescis\xf3ria de 10%', 'Assinaturas']))

    expect(found?.partial).toBe(false)
    expect(bestPage(found?.text ?? '', ['rescisoria'])).toEqual({
      page: 2,
      text: 'Multa rescisória de 10%',
    })
  })

  test('a scanned, damaged or empty file has nothing to read', async () => {
    const whole = makePdf(['Contrato'])

    expect(await readPdf(makePdf(['', '']))).toBeNull()
    expect(await readPdf(whole.slice(0, 40))).toBeNull()
    expect(await readPdf(new TextEncoder().encode('not a pdf'))).toBeNull()
    expect(await readPdf(new Uint8Array())).toBeNull()
  }, 40_000)

  test('stops at the page limit and says there was more', async () => {
    const found = await readPdf(makePdf(Array.from({ length: 320 }, (_, i) => `p${String(i + 1)}`)))

    expect(found?.partial).toBe(true)
    expect(found?.text.split('\f')).toHaveLength(PDF_LIMITS.pages)
  }, 40_000)

  test('stops at the text limit inside one page', async () => {
    const line = 'BT /F1 12 Tf 72 700 Td (palavra repetida ) Tj ET\n'
    const found = await readPdf(makePdf(['x'], Buffer.from(line.repeat(8_000))))

    expect(found?.partial).toBe(true)
    expect(found?.text.length).toBeLessThanOrEqual(PDF_LIMITS.chars)
  }, 40_000)

  test('a file over the size limit is not read', async () => {
    expect(await readPdf(new Uint8Array(PDF_LIMITS.bytes + 1))).toBeNull()
  })

  test('a file that inflates past the memory limit ends only its process', async () => {
    const bomb = makePdf(['x'], Buffer.alloc(400 * 1024 * 1024, ' '))

    expect(bomb.byteLength).toBeLessThan(1024 * 1024)
    await expect(readPdf(bomb)).rejects.toBeInstanceOf(ReaderStopped)
    expect(await readPdf(makePdf(['Depois da bomba']))).toEqual({
      text: 'Depois da bomba',
      partial: false,
    })
  }, 60_000)

  test('a file with much text is read every time, its process using far less than the limit', async () => {
    const long = makePdf(
      ['x'],
      Buffer.from('BT /F1 12 Tf 72 700 Td (palavra repetida ) Tj ET\n'.repeat(8_000)),
    )

    for (let turn = 0; turn < 5; turn++)
      expect((await readPdf(long, undefined, { ...PDF_LIMITS, memoryKb: 300_000 }))?.partial).toBe(
        true,
      )
  }, 120_000)

  test('a file that takes too long is stopped, and so is one when the server stops', async () => {
    const pdf = makePdf(['Contrato'])
    const stop = new AbortController()

    stop.abort()
    await expect(readPdf(pdf, undefined, { ...PDF_LIMITS, wallMs: 1 })).rejects.toBeInstanceOf(
      ReaderStopped,
    )
    expect(await readPdf(pdf, stop.signal).catch(() => null)).toBeNull()
  })

  test('a limit the system refuses reads nothing', async () => {
    await expect(
      readPdf(makePdf(['Contrato']), undefined, { ...PDF_LIMITS, cpuSeconds: -5 }),
    ).rejects.toBeInstanceOf(ReaderStopped)
  })
})

import { describe, expect, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'

import { ReaderStopped } from '../search/limited-process'
import { makePdf } from '../search/test-pdf'

import { ZIP_LIMITS } from './zip-limits'
import { readZip } from './zip-reader'

const states = async (zip: Uint8Array) =>
  Object.fromEntries((await readZip(zip))?.files.map((file) => [file.name, file.state]) ?? [])

/** Sets the password flag of every entry, as a ZIP made with a password has it. */
function locked(zip: Uint8Array) {
  const bytes = Buffer.from(zip)

  for (let at = 0; at < bytes.length - 10; at++) {
    if (bytes.readUInt32LE(at) === 0x02014b50) bytes[at + 8]! |= 1
    if (bytes.readUInt32LE(at) === 0x04034b50) bytes[at + 6]! |= 1
  }

  return bytes
}

// The memory limit is the shell's `ulimit -v`, which only Linux applies.
describe.skipIf(process.platform !== 'linux')('reading a ZIP in its own limited process', () => {
  test('lists the files and gives the text of those that have it', async () => {
    const found = await readZip(
      zipSync({
        'pasta/leia.txt': strToU8('Olá, reunião'),
        'pasta/planilha.csv': new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]),
        'contrato.pdf': makePdf(['Multa de 10%', 'Assinaturas']),
        'foto.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]),
        '__MACOSX/._leia.txt': new Uint8Array([0]),
        'vazia/': new Uint8Array(),
      }),
    )

    expect(found).toEqual({
      total: 5,
      files: [
        { name: 'pasta/leia.txt', size: 14, state: 'read', text: 'Olá, reunião' },
        { name: 'pasta/planilha.csv', size: 4, state: 'read', text: 'João' },
        {
          name: 'contrato.pdf',
          size: expect.any(Number),
          state: 'read',
          text: 'Multa de 10%\nAssinaturas',
        },
        { name: 'foto.png', size: 7, state: 'unreadable' },
      ],
    })
  })

  test('only lists a ZIP inside it, a file with a password and a name that leaves the folder', async () => {
    const text = strToU8('segredo')

    expect(
      await states(
        zipSync({
          'dentro.zip': zipSync({ 'a.txt': text }),
          '../fora.txt': text,
          'a/../../fora.txt': text,
          '/etc/fora.txt': text,
          'C:\\fora.txt': text,
          '..\\fora.txt': text,
          'a..b.txt': text,
          atalho: [text, { os: 3, attrs: 0o120777 << 16 }],
        }),
      ),
    ).toEqual({
      'dentro.zip': 'zip',
      '../fora.txt': 'unsafe',
      'a/../../fora.txt': 'unsafe',
      '/etc/fora.txt': 'unsafe',
      'C:\\fora.txt': 'unsafe',
      '..\\fora.txt': 'unsafe',
      'a..b.txt': 'read',
      atalho: 'unsafe',
    })
    expect(await readZip(locked(zipSync({ 'a.txt': text })))).toEqual({
      total: 1,
      files: [{ name: 'a.txt', size: 7, state: 'locked' }],
    })
  })

  test('tells of a link to a folder, what is under it, and the name another tool would use', async () => {
    const text = strToU8('x')
    const link = { os: 3, attrs: 0o120777 << 16 }
    const renamed = (to: string) => ({
      extra: { 0x7075: new Uint8Array([1, 0, 0, 0, 0, ...strToU8(to)]) },
    })

    expect(
      await states(
        zipSync({
          'pasta/dentro.txt': text,
          'pasta/': [new Uint8Array(), link],
          'pastas/fora.txt': text,
          'a.txt': [text, renamed('../../fora.txt')],
          '../b.txt': [text, renamed('b.txt')],
          'c.txt': [text, renamed('ação.txt')],
        }),
      ),
    ).toEqual({
      'pasta/dentro.txt': 'unsafe',
      'pasta/': 'unsafe',
      'pastas/fora.txt': 'read',
      '../../fora.txt': 'unsafe',
      'b.txt': 'unsafe',
      'ação.txt': 'read',
    })
  })

  test('a name cannot start a line of its own in the list', async () => {
    const found = await readZip(zipSync({ 'a\n- b\u202Etxt': strToU8('x') }))

    expect(found?.files[0]).toMatchObject({ name: 'a\uFFFD- b\uFFFDtxt', state: 'unsafe' })
  })

  test('holds how many files it lists and opens', async () => {
    const found = await readZip(
      zipSync(
        Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`f${i}.txt`, strToU8('x')])),
      ),
    )

    expect(found?.total).toBe(300)
    expect(found?.files).toHaveLength(ZIP_LIMITS.listed)
    expect(found?.files.filter((file) => file.text)).toHaveLength(ZIP_LIMITS.read)
  })

  test('holds the text of one file and of all of them', async () => {
    const long = strToU8('palavra '.repeat(5_000))
    const found = await readZip(
      zipSync({ 'a.txt': long, 'b.txt': long, 'c.txt': long, 'd.txt': long }),
    )

    expect(found?.files.map((file) => [file.state, file.text?.length])).toEqual([
      ['partial', ZIP_LIMITS.fileChars],
      ['partial', ZIP_LIMITS.fileChars],
      ['partial', ZIP_LIMITS.chars - 2 * ZIP_LIMITS.fileChars],
      ['skipped', undefined],
    ])
  })

  test('holds the size of one file and of all of them once opened', async () => {
    const big = new Uint8Array(9 * 1024 * 1024)
    const names = ['a', 'b', 'c', 'd', 'e', 'f']
    const found = await states(
      zipSync({
        'enorme.txt': new Uint8Array(ZIP_LIMITS.fileBytes + 1),
        ...Object.fromEntries(names.map((name) => [name, big])),
      }),
    )

    expect(found['enorme.txt']).toBe('large')
    expect(names.map((name) => found[name])).toEqual([
      ...Array.from({ length: 5 }, () => 'unreadable' as const),
      'skipped',
    ])
  }, 30_000)

  test('a file that opens to more than it declares is not read', async () => {
    const zip = Buffer.from(zipSync({ 'a.txt': new Uint8Array(5 * 1024 * 1024).fill(65) }))
    const at = zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2]))

    zip.writeUInt32LE(10, at + 24)
    expect(await states(zip)).toEqual({ 'a.txt': 'unreadable' })
  })

  test('a file that ends the process still leaves the list', async () => {
    const bomb = makePdf(['x'], Buffer.alloc(400 * 1024 * 1024, ' '))

    const zip = zipSync({ 'a.txt': strToU8('x'), 'bomba.pdf': bomb })

    expect(await states(zip)).toEqual({ 'a.txt': 'skipped', 'bomba.pdf': 'skipped' })
    await expect(
      readZip(zip, undefined, { ...ZIP_LIMITS, listOnStop: false }),
    ).rejects.toBeInstanceOf(ReaderStopped)
  }, 60_000)

  test('stops when its time runs out', async () => {
    const stop = new AbortController()
    const reading = readZip(zipSync({ 'a.txt': strToU8('x') }), stop.signal).catch(() => null)

    stop.abort()
    expect(await reading).toBeNull()
  })

  test('a damaged file gives nothing, and one damaged entry only itself', async () => {
    const zip = Buffer.from(
      zipSync({ 'a.txt': strToU8('primeiro'), 'b.txt': strToU8('segundo') }, { level: 0 }),
    )

    expect(await readZip(zip.subarray(0, 60))).toBeNull()
    expect(await readZip(strToU8('not a zip'))).toBeNull()
    expect(await readZip(new Uint8Array())).toBeNull()
    expect(await readZip(new Uint8Array(ZIP_LIMITS.bytes + 1))).toBeNull()
    zip[zip.indexOf('primeiro')] = 0x41
    expect(await states(zip)).toEqual({ 'a.txt': 'unreadable', 'b.txt': 'read' })
  })
})

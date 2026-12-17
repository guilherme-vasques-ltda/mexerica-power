// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { zipSync } from 'fflate'

import { DEFAULT_DOC_LIMITS } from './types'
import { parseXml } from './xml'
import { openZipArchive } from './zip'

describe('safe ZIP reader', () => {
  test('reads selective XML entries without touching media files', () => {
    const data = zipSync({
      'word/document.xml': Buffer.from(
        '<w:document><w:body><w:p><w:t>Hello</w:t></w:p></w:body></w:document>',
      ),
      'word/media/image1.png': Buffer.alloc(1024, 0xaa),
    })
    const archive = openZipArchive(data)

    expect(archive.entryNames).toContain('word/document.xml')
    expect(archive.readEntryText('word/document.xml')).toContain('Hello')
  })

  test('blocks zip bombs by entry count, expansion ratio, spoofed size, encryption, and traversal', () => {
    // 1. Entry count limit
    const manyEntries: Record<string, Uint8Array> = {}

    for (let i = 0; i < 6; i++) manyEntries[`f${String(i)}.txt`] = Buffer.from('a')
    const smallLimitArchive = zipSync(manyEntries)

    expect(() =>
      openZipArchive(smallLimitArchive, { ...DEFAULT_DOC_LIMITS, zipMaxEntries: 4 }),
    ).toThrow()

    // 2. Expansion ratio > 100 for > 64 KiB
    const compressible = Buffer.alloc(200_000, 0x41)
    const bomb = zipSync({ 'xl/sheet1.xml': compressible }, { level: 9 })

    expect(() => openZipArchive(bomb)).toThrow()

    // 3. Spoofed Central Directory uncompressed size (smaller than real deflated stream)
    const real = Buffer.from('A'.repeat(4096))
    const validZip = Buffer.from(zipSync({ 'doc.xml': real }, { level: 9 }))
    const cdSig = Buffer.from([0x50, 0x4b, 0x01, 0x02])
    const cdPos = validZip.indexOf(cdSig)

    expect(cdPos).toBeGreaterThan(0)
    validZip.writeUInt32LE(10, cdPos + 24) // lie: claim uncompressed size = 10 bytes
    const opened = openZipArchive(validZip)

    expect(() => opened.readEntry('doc.xml')).toThrow()

    // 4. Encrypted flag bit 0
    const encZip = Buffer.from(zipSync({ 'doc.xml': Buffer.from('secret') }))
    const encCd = encZip.indexOf(cdSig)

    encZip.writeUInt16LE(encZip.readUInt16LE(encCd + 8) | 0x0001, encCd + 8)
    expect(() => openZipArchive(encZip)).toThrow()

    // 5. Path traversal
    const travZip = zipSync({ '../secret.txt': Buffer.from('x') })

    expect(() => openZipArchive(travZip)).toThrow()
  })
})

describe('safe XML parser', () => {
  test('parses namespaces, xml:space preserve, CDATA, and numeric/named entities', () => {
    const root = parseXml(
      '<?xml version="1.0"?><w:p xml:space="preserve"><w:t>Caf&#233; &amp; P&#xE3;o <![CDATA[<ok>]]></w:t></w:p>',
    )
    const p = root.children[0]!
    const t = p.children[0]!

    expect(p.name).toBe('p')
    expect(p.attrs.space).toBe('preserve')
    expect(t.text).toBe('Café & Pão <ok>')
  })

  test('rejects DOCTYPE and ENTITY declarations immediately (XXE / Billion Laughs)', () => {
    expect(() => parseXml('<!DOCTYPE lolz [<!ENTITY lol "lol">]><root>&lol;</root>')).toThrow()
    expect(() => parseXml('<!ENTITY x SYSTEM "file:///etc/passwd"><root/>')).toThrow()
  })
})

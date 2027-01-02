// Images, fonts and sounds in a skill. The name and the bytes must agree, and the size a file
// declares must be the size it has, so nothing else travels under the name of an image.
type Kind = { name: RegExp; starts: string[]; whole?: (bytes: Buffer) => boolean }

const endsWith = (end: string) => (bytes: Buffer) =>
  bytes.subarray(-end.length).equals(Buffer.from(end, 'latin1'))

const KINDS: Kind[] = [
  {
    name: /\.png$/iu,
    starts: ['\x89PNG\r\n\x1A\n\0\0\0\rIHDR'],
    whole: endsWith('IEND\xAE\x42\x60\x82'),
  },
  { name: /\.jpe?g$/iu, starts: ['\xFF\xD8\xFF'], whole: endsWith('\xFF\xD9') },
  {
    name: /\.webp$/iu,
    starts: ['RIFF'],
    whole: (bytes) =>
      bytes.toString('latin1', 8, 15) === 'WEBPVP8' && bytes.readUInt32LE(4) + 8 === bytes.length,
  },
  {
    name: /\.woff2?$/iu,
    starts: ['wOFF', 'wOF2'],
    whole: (bytes) => bytes.length > 12 && bytes.readUInt32BE(8) === bytes.length,
  },
  { name: /\.ttf$/iu, starts: ['\0\x01\0\0\0', 'true\0'] },
  { name: /\.otf$/iu, starts: ['OTTO\0'] },
  {
    name: /\.mp3$/iu,
    starts: ['ID3\x02\0', 'ID3\x03\0', 'ID3\x04\0', '\xFF\xFB', '\xFF\xFA', '\xFF\xF3', '\xFF\xF2'],
  },
]

export function isMedia(path: string, bytes: Buffer): boolean {
  const start = bytes.toString('latin1', 0, 16)
  const kind = KINDS.find(({ name }) => name.test(path))

  return (
    !!kind && kind.starts.some((magic) => start.startsWith(magic)) && (kind.whole?.(bytes) ?? true)
  )
}

/** The sentences inside a media file, such as a description or a comment. An agent can read them. */
export function readableText(bytes: Buffer): string {
  return (bytes.toString('latin1').match(/[\t\r\n\x20-\x7E]{24,}/gu) ?? []).join('\n')
}

/** An SVG by its name or by how it starts, whatever its name is. */
export function isSvg(path: string, text: string): boolean {
  return (
    /\.svgz?$/iu.test(path) ||
    /^\uFEFF?\s*(?:<[?!][^>]{0,2000}>\s*){0,20}<(?:\w{1,40}:)?svg[\s>/]/iu.test(text)
  )
}

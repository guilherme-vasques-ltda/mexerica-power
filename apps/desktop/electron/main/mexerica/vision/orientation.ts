/** The Exif orientation (1 to 8) an APP1 payload carries, or 0. */
export function exifOrientation(payload: Buffer) {
  if (payload.length < 14 || payload.toString('latin1', 0, 6) !== 'Exif\0\0') return 0
  const tiff = payload.subarray(6)
  const order = tiff.toString('latin1', 0, 2)

  if (order !== 'II' && order !== 'MM') return 0
  const u16 = (at: number) => (order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
  const directory = order === 'II' ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4)

  if (u16(2) !== 42 || directory + 2 > tiff.length) return 0
  const last = Math.min(directory + 2 + 12 * u16(directory), tiff.length)

  for (let entry = directory + 2; entry + 12 <= last; entry += 12) {
    if (u16(entry) !== 0x0112) continue
    const value = u16(entry + 8)

    return u16(entry + 2) === 3 && value <= 8 ? value : 0
  }

  return 0
}

/** An APP1 segment that holds the orientation and nothing else. */
export function orientationSegment(orientation: number) {
  const segment = Buffer.from(
    'ffe100224578696600004d4d002a00000008000101120003000000010000000000000000',
    'hex',
  )

  segment.writeUInt16BE(orientation, 28)

  return segment
}

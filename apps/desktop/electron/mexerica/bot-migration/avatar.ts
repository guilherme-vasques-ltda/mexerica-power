export const maxAvatarBytes = 512 * 1024

export function isMigrationAvatar(data: Uint8Array) {
  const header = Buffer.from(data.subarray(0, 24))

  if (header.length >= 24 && header.toString('hex', 0, 8) === '89504e470d0a1a0a') {
    const dimensions = [header.readUInt32BE(16), header.readUInt32BE(20)]

    return dimensions.every((dimension) => dimension > 0 && dimension <= 2048)
  }

  return (
    (header.length >= 4 && header.toString('hex', 0, 3) === 'ffd8ff') ||
    (header.length >= 16 &&
      header.toString('ascii', 0, 4) === 'RIFF' &&
      header.toString('ascii', 8, 12) === 'WEBP')
  )
}

import { expect, test } from 'bun:test'

import { MCP_ICON_MAX_BYTES, mcpIconImageReason, mcpIconInput } from './mcp-connection-icons'

function png(width: number, height: number, padding = 0): string {
  const header = Buffer.alloc(24 + padding)

  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header)
  header.writeUInt32BE(13, 8)
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(width, 16)
  header.writeUInt32BE(height, 20)

  return `data:image/png;base64,${header.toString('base64')}`
}

test('a small PNG is kept as an icon', () => {
  expect(mcpIconImageReason(png(64, 64))).toBeNull()
  expect(mcpIconInput.safeParse({ image: png(64, 64) }).success).toBe(true)
})

test('anything but a small PNG data URL is refused', () => {
  const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="x()"/>').toString('base64')}`
  const jpeg = `data:image/png;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64')}`

  expect(mcpIconImageReason(svg)).toBe('The icon must be a PNG data URL')
  expect(mcpIconImageReason('https://example.com/icon.png')).toBe('The icon must be a PNG data URL')
  expect(mcpIconImageReason('data:image/png;base64,***')).toBe('The icon is not valid base64')
  expect(mcpIconImageReason(jpeg)).toBe('The icon is not a PNG')
  expect(mcpIconImageReason(png(512, 64))).toBe('The icon is too large')
  expect(mcpIconImageReason(png(0, 64))).toBe('The icon is too large')
  expect(mcpIconImageReason(png(64, 64, MCP_ICON_MAX_BYTES))).toBe('The icon is too large')
})

test('the body takes only the image', () => {
  expect(mcpIconInput.safeParse({ image: png(32, 32), url: 'https://x' }).success).toBe(false)
  expect(mcpIconInput.safeParse({}).success).toBe(false)
})

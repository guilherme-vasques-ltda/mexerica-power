// The icon a team gives each of its custom MCP connections (MEP-1058). The Desktop turns the picked
// file or link into a small PNG before sending it, so only a PNG of a few kilobytes is kept here.
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { db } from '@/lib/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'

export const MCP_ICON_MAX_BYTES = 16 * 1024
export const MCP_ICON_MAX_SIDE = 128

const PREFIX = 'data:image/png;base64,'
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/u

/** Why this image cannot be kept as an icon, or null when it is a small PNG. */
export function mcpIconImageReason(image: string): string | null {
  if (!image.startsWith(PREFIX)) return 'The icon must be a PNG data URL'
  const body = image.slice(PREFIX.length)

  if (!BASE64.test(body) || body.length % 4 !== 0) return 'The icon is not valid base64'
  const bytes = Buffer.from(body, 'base64')

  if (bytes.length > MCP_ICON_MAX_BYTES) return 'The icon is too large'
  if (bytes.length < 24 || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) {
    return 'The icon is not a PNG'
  }
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') return 'The icon is not a PNG'
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)

  if (width < 1 || height < 1 || width > MCP_ICON_MAX_SIDE || height > MCP_ICON_MAX_SIDE) {
    return 'The icon is too large'
  }

  return null
}

export const mcpIconInput = z
  .object({ image: z.string().max(Math.ceil(MCP_ICON_MAX_BYTES / 3) * 4 + PREFIX.length) })
  .strict()
  .superRefine(({ image }, ctx) => {
    const reason = mcpIconImageReason(image)

    if (reason) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['image'], message: reason })
  })

type McpIcon = { _id: string; teamId: string; serverId: string; image: string; updatedAt: Date }

export const mcpConnectionIcons = () => db().collection<McpIcon>('mexerica_mcp_connection_icons')

const iconId = (teamId: string, serverId: string) => `${teamId}:${serverId}`

async function serverIds(teamId: string): Promise<Set<string>> {
  const servers = await teamMcpServers()
    .find({ teamId }, { projection: { _id: 1 } })
    .toArray()

  return new Set(servers.map(({ _id }) => _id.toHexString()))
}

/** The team's icons, for the servers it still has; an icon left by a removed server goes. */
export async function listMcpIcons(teamId: string) {
  const [icons, servers] = await Promise.all([
    mcpConnectionIcons().find({ teamId }).toArray(),
    serverIds(teamId),
  ])
  const gone = icons.filter(({ serverId }) => !servers.has(serverId)).map(({ _id }) => _id)

  if (gone.length > 0) await mcpConnectionIcons().deleteMany({ _id: { $in: gone } })

  return {
    version: 1 as const,
    icons: icons
      .filter(({ serverId }) => servers.has(serverId))
      .map(({ serverId, image }) => ({ serverId, image })),
  }
}

/** Whether the team has this server; an icon is only kept for one it has. */
export async function teamHasMcpServer(teamId: string, serverId: string): Promise<boolean> {
  if (!ObjectId.isValid(serverId)) return false

  return (
    (await teamMcpServers().findOne(
      { _id: new ObjectId(serverId), teamId },
      { projection: { _id: 1 } },
    )) !== null
  )
}

export async function saveMcpIcon(teamId: string, serverId: string, image: string) {
  await mcpConnectionIcons().updateOne(
    { _id: iconId(teamId, serverId) },
    { $set: { teamId, serverId, image, updatedAt: new Date() } },
    { upsert: true },
  )
}

export async function removeMcpIcon(teamId: string, serverId: string) {
  await mcpConnectionIcons().deleteOne({ _id: iconId(teamId, serverId) })
}

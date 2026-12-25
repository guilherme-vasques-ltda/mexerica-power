// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { decryptCustomMcpSecret, encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import {
  MCP_SERVER_NAME_PATTERN,
  mcpServerUrlReason,
  reservedMcpServerName,
} from '@/lib/mcp/team-servers'
import { mintlifySearchState } from '@/mexerica/mcp-query-profile'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

// Set by the HTTP client or the MCP transport, not by a stored credential.
const RESERVED_HEADER =
  /^(host|content-length|content-type|transfer-encoding|connection|user-agent|accept-encoding)$/i

const url = z
  .string()
  .max(2048)
  .superRefine((value, ctx) => {
    const reason = mcpServerUrlReason(value)

    if (reason) ctx.addIssue({ code: z.ZodIssueCode.custom, message: reason })
  })

const serverName = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(
    MCP_SERVER_NAME_PATTERN,
    'Name must start with a letter or digit and use only letters, digits, hyphens, and underscores',
  )
  .refine((name) => !reservedMcpServerName(name), 'This name is reserved')

const headerName = z
  .string()
  .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/, 'Invalid header name')
  .refine((name) => !RESERVED_HEADER.test(name), 'This header is set by Nuphos')

const headerValue = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[^\r\n\0]*$/, 'Invalid header value')

const uniqueNames = (headers: { name: string }[]) =>
  new Set(headers.map((header) => header.name.toLowerCase())).size === headers.length

const headerList = z
  .array(z.object({ name: headerName, value: headerValue }))
  .max(10)
  .refine(uniqueNames, 'Duplicate header')

const optionalHeaderList = z
  .array(z.object({ name: headerName, value: headerValue.optional() }))
  .max(10)
  .refine(uniqueNames, 'Duplicate header')

export const createSchema = z.object({
  name: serverName,
  url,
  headers: headerList.default([]),
})

export const updateSchema = z.object({
  name: serverName.optional(),
  url: url.optional(),
  /** The full list; a header without a value keeps its stored one. */
  headers: optionalHeaderList.optional(),
})

export const probeSchema = z.object({
  url,
  headers: optionalHeaderList.default([]),
  /** Existing server ID when probing during edit; stored headers are only reused when the URL matches. */
  serverId: z.string().min(1).max(64).optional(),
})

export function view(server: TeamMcpServer) {
  return {
    id: server._id.toHexString(),
    name: server.name,
    url: server.url,
    headers: server.headers.map((header) => header.name),
    mintlifySearch: mintlifySearchState(server),
    createdAt: server.createdAt,
    updatedAt: server.updatedAt,
  }
}

export function sealHeaders(
  stored: { name: string; value: EncryptedSecret }[],
  headers: { name: string; value?: string }[],
): { name: string; value: EncryptedSecret }[] {
  const previous = new Map(stored.map((header) => [header.name.toLowerCase(), header.value]))

  return headers.map((header) => {
    const value =
      header.value === undefined
        ? previous.get(header.name.toLowerCase())
        : encryptCustomMcpSecret(header.value)

    if (!value)
      throw new AppError(400, 'header_value_required', `Enter a value for ${header.name}.`)

    return { name: header.name, value }
  })
}

export function resolveProbeHeaders(
  stored: { name: string; value: EncryptedSecret }[],
  headers: { name: string; value?: string }[],
): { name: string; value: string }[] {
  const previous = new Map(stored.map((header) => [header.name.toLowerCase(), header.value]))

  return headers.map((header) => {
    if (header.value !== undefined) return { name: header.name, value: header.value }
    const encrypted = previous.get(header.name.toLowerCase())

    if (!encrypted)
      throw new AppError(400, 'header_value_required', `Enter a value for ${header.name}.`)
    try {
      return { name: header.name, value: decryptCustomMcpSecret(encrypted) }
    } catch {
      throw new AppError(
        502,
        'mcp_headers_unavailable',
        'MCP server headers could not be decrypted. Re-enter them.',
      )
    }
  })
}

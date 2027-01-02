import type { OfficialMcpId } from './official-mcp'

/**
 * Providers that return the browser only to the person's own computer. The Desktop app receives
 * that return on 127.0.0.1; phones manage an account of these connected on the computer.
 */
export const LOOPBACK_IDS: ReadonlySet<OfficialMcpId> = new Set<OfficialMcpId>(['bling'])

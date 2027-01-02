/** A connection the Connectors grid lists: its provider, its name, and the server address. */
type Row = { provider: string; account: string; principal: string }

/** The connections one card stands for, the name it shows and the line under it when all is well. */
export type CustomMcpCard<R extends Row> = { key: string; name: string; host: string; rows: R[] }

/** The server a custom connection reaches, without query or fragment, so each account of it lands on one card. */
export function customMcpServerKey(address: string): string {
  const trimmed = address.trim()

  try {
    const url = new URL(trimmed)

    const path = url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname

    return `${url.protocol}//${url.host}${path}`.toLowerCase()
  } catch {
    return trimmed.toLowerCase()
  }
}

function hostOf(address: string): string {
  try {
    return new URL(address.trim()).host
  } catch {
    return address.trim()
  }
}

const SEPARATORS = new Set(['-', '_', ' ', '.'])

/** What the names of one server's accounts start with, cut at a word, when it says enough. */
function sharedName(names: readonly string[]): string | null {
  let common = names[0] ?? ''

  for (const name of names) while (!name.startsWith(common)) common = common.slice(0, -1)
  const cutInWord = names.some(
    (name) => name.length > common.length && !SEPARATORS.has(name.charAt(common.length)),
  )

  if (cutInWord) while (common && !SEPARATORS.has(common.at(-1)!)) common = common.slice(0, -1)
  while (common && SEPARATORS.has(common.at(-1)!)) common = common.slice(0, -1)

  return common.length >= 3 ? common : null
}

/**
 * The custom MCP connections as cards: one per server, named after its connection, after what the
 * names of its accounts share, or else after the server. Other providers are left out.
 */
export function customMcpCards<R extends Row>(rows: readonly R[]): CustomMcpCard<R>[] {
  const groups = new Map<string, R[]>()

  for (const row of rows) {
    if (row.provider !== 'mcp') continue
    const key = customMcpServerKey(row.principal)

    groups.set(key, [...(groups.get(key) ?? []), row])
  }

  return [...groups].map(([key, group]) => {
    const host = hostOf(group[0].principal)
    const names = new Set(group.map(({ account }) => account))

    const name = names.size === 1 ? group[0].account : sharedName([...names])

    return { key, host, rows: group, name: name ?? host }
  })
}

/** A grid entry: a catalog item, and for a custom connection card the connections it stands for. */
export type WithCustomCard<I, R> = I & { card?: { key: string; rows: R[]; icon?: string } }

/**
 * The grid's items with the custom MCP item split: its card stays to add a server, and each server
 * gets a card of its own, its line under the name saying which server it is.
 */
export function withCustomMcpCards<
  I extends { key: string; name: string },
  R extends Row & { key: string },
>(
  items: readonly I[],
  rows: readonly R[],
  icons: Readonly<Record<string, string>> | null = null,
): WithCustomCard<I, R>[] {
  return items.flatMap((item): WithCustomCard<I, R>[] =>
    item.key !== 'mcp'
      ? [item]
      : [
          { ...item, card: { key: item.key, rows: [] } },
          ...customMcpCards(rows).map((group) => ({
            ...item,
            name: group.name,
            card: {
              key: `mcp:${group.key}`,
              rows: group.rows.map((row) => ({ ...row, account: group.host })),
              icon: group.rows
                .map((row) => icons?.[row.key.replace(/^mcp:/u, '')])
                .find((icon) => icon !== undefined),
            },
          })),
        ],
  )
}

import { isDeepStrictEqual } from 'node:util'
import { parseCall } from '../../../apps/desktop/electron/main/mexerica/device-apps/ops.ts'
import { MAX_TEXT } from '../../../apps/desktop/electron/main/mexerica/device-apps/protocol.ts'

export function replacement(text, from, into) {
  const start = text.indexOf(from)

  if (!from || start < 0 || text.indexOf(from, start + 1) !== -1) return null

  return text.slice(0, start) + into + text.slice(start + from.length)
}

export async function copyNote(store, title) {
  const query = parseCall({ app: 'notes', op: 'search_notes', args: { query: title } })
  const result = await store(query)
  const matches = result.notes.filter((item) => item.title === title)

  if (result.truncated || matches.length !== 1 || matches[0].locked) return null
  const { id } = matches[0]
  const { note } = await store(parseCall({ app: 'notes', op: 'read_note', args: { id } }))

  if (
    note.id !== id ||
    note.title !== title ||
    note.locked ||
    !note.text?.trim() ||
    note.text.length >= MAX_TEXT
  )
    return null

  return note.text
}

export async function schedule(store, args) {
  const write = parseCall({ app: 'calendar', op: 'create_event', args })
  const { calendarId, title, start, end } = write.args

  if (!calendarId || title !== args.title || args.allDay) return 'blocked'
  const query = parseCall({
    app: 'calendar',
    op: 'list_events',
    args: { from: start, to: end, calendarIds: [calendarId] },
  })
  const matches = (event) =>
    event.calendarId === calendarId &&
    event.title === title &&
    Date.parse(event.start) === Date.parse(start) &&
    Date.parse(event.end) === Date.parse(end)
  const before = await store(query)

  if (before.truncated || before.events.some(matches)) return 'ambiguous'
  const { event } = await store(write)

  if (!event?.id || before.events.some((old) => old.id === event.id)) return 'uncertain'
  const after = await store(query)
  const fresh = after.events.filter(matches)

  return !after.truncated && fresh.length === 1 && fresh[0].id === event.id
    ? 'verified'
    : 'uncertain'
}

const cells = (sheet) => {
  const result = {}

  sheet.eachRow((row) =>
    row.eachCell((cell) => {
      result[cell.address] = cell.value
    }),
  )

  return result
}

export async function changeNumber(create, input, key, value) {
  const book = create()

  await book.xlsx.load(input)
  if (book.worksheets.length !== 1 || !Number.isFinite(value)) return null
  const sheet = book.worksheets[0]
  const before = cells(sheet)
  const rows = []

  sheet.eachRow((row) => {
    if (row.getCell(1).value === key) rows.push(row)
  })
  if (rows.length !== 1) return null
  const cell = rows[0].getCell(2)

  if (typeof cell.value !== 'number' || cell.isMerged) return null
  cell.value = value
  const output = await book.xlsx.writeBuffer()
  const check = create()

  await check.xlsx.load(output)
  const expected = { ...before, [cell.address]: value }

  return isDeepStrictEqual(cells(check.worksheets[0]), expected) ? output : null
}

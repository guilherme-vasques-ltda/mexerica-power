const origin = 'https://graph.microsoft.com'
const calendarsPath = '/v1.0/me/calendars'
const maxPages = 20
const readScopes = ['Calendars.ReadBasic', 'Calendars.Read']
const occupied = new Set(['tentative', 'busy', 'oof', 'workingElsewhere'])
const viewFields = 'id,start,end,isAllDay,isCancelled,showAs'
const instantPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:\d\d)$/u

const incomplete = (reason) => ({ state: 'incomplete', reason })
const complete = (rows) => ({ state: 'complete', rows })
const validId = (id) => typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..'

function instant(value) {
  if (typeof value !== 'string' || !instantPattern.test(value)) return NaN
  const civilDate = value.slice(0, 10)
  // Validate the written date before applying the offset, since Date.parse normalizes overflow.
  const midnight = new Date(`${civilDate}T00:00:00Z`)

  if (Number.isNaN(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== civilDate)
    return NaN

  return Date.parse(value)
}

function utcTime(value) {
  if (value?.timeZone !== 'UTC' || typeof value.dateTime !== 'string') return NaN

  return instant(value.dateTime.endsWith('Z') ? value.dateTime : `${value.dateTime}Z`)
}

function pageUrl(link, initial) {
  if (typeof link !== 'string') return
  const url = URL.parse(link)

  if (
    !url ||
    url.origin !== origin ||
    url.pathname !== initial.pathname ||
    url.hash ||
    url.username ||
    url.password
  )
    return

  for (const key of ['startDateTime', 'endDateTime', '$select']) {
    const values = url.searchParams.getAll(key)

    if (values.length && (values.length !== 1 || values[0] !== initial.searchParams.get(key)))
      return
  }

  return url
}

async function readPages(initial, accessToken, fetchPage) {
  const seen = new Set()
  const rows = []
  let url = initial

  while (url && seen.size < maxPages && !seen.has(url.href)) {
    seen.add(url.href)
    let payload

    try {
      const response = await fetchPage(url, {
        method: 'GET',
        redirect: 'error',
        headers: { Authorization: `Bearer ${accessToken}`, Prefer: 'outlook.timezone="UTC"' },
      })

      if (response.status === 401 || response.status === 403) return incomplete('permission_denied')
      if (!response.ok) return incomplete('request_failed')
      payload = await response.json()
    } catch {
      return incomplete('request_failed')
    }

    if (!Array.isArray(payload?.value) || payload.value.length > 1000)
      return incomplete('invalid_response')
    rows.push(...payload.value)
    const next = payload['@odata.nextLink']

    if (next === undefined) return complete(rows)
    url = pageUrl(next, initial)
  }

  return incomplete('pagination')
}

/** A pilot reader bound to one account's separately authorized calendar credential and selection. */
export function createCalendarReader({ accountId, credential, selectedCalendarIds, fetchPage }) {
  const selected = new Set(selectedCalendarIds)
  const permitted =
    typeof accountId === 'string' &&
    accountId.length > 0 &&
    credential?.accountId === accountId &&
    credential.kind === 'delegated-calendar' &&
    Array.isArray(credential.scopes) &&
    readScopes.some((scope) => credential.scopes.includes(scope)) &&
    typeof credential.accessToken === 'string' &&
    /^\S+$/u.test(credential.accessToken)
  const accessToken = permitted ? credential.accessToken : undefined

  return {
    async listCalendars() {
      if (!accessToken) return incomplete('permission_denied')
      const url = new URL(calendarsPath, origin)

      url.search = new URLSearchParams({ $select: 'id,name', $top: '100' })
      const result = await readPages(url, accessToken, fetchPage)

      if (result.state !== 'complete') return result
      if (result.rows.some((row) => !validId(row?.id) || typeof row.name !== 'string'))
        return incomplete('invalid_response')

      return complete(result.rows.map(({ id, name }) => ({ id, name })))
    },

    async availability({ calendarIds, start, end }) {
      if (!accessToken) return incomplete('permission_denied')
      if (!Array.isArray(calendarIds) || !calendarIds.length) return incomplete('invalid_selection')
      for (const id of calendarIds) {
        if (!validId(id) || !selected.has(id)) return incomplete('invalid_selection')
      }
      const startMs = instant(start)
      const endMs = instant(end)

      if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs)
        return incomplete('invalid_range')
      const conflicts = []

      for (const calendarId of new Set(calendarIds)) {
        const url = new URL(
          `${calendarsPath}/${encodeURIComponent(calendarId)}/calendarView`,
          origin,
        )

        url.search = new URLSearchParams({
          startDateTime: start,
          endDateTime: end,
          $select: viewFields,
          $top: '100',
        })
        const result = await readPages(url, accessToken, fetchPage)

        if (result.state !== 'complete') return result
        for (const event of result.rows) {
          if (event?.isCancelled === true || event?.showAs === 'free') continue
          const eventStart = utcTime(event?.start)
          const eventEnd = utcTime(event?.end)

          if (Number.isNaN(eventStart) || Number.isNaN(eventEnd) || eventStart > eventEnd)
            return incomplete('invalid_response')
          if (eventStart >= endMs || eventEnd <= startMs || eventStart === eventEnd) continue
          if (
            !validId(event.id) ||
            !occupied.has(event.showAs) ||
            event.isCancelled !== false ||
            typeof event.isAllDay !== 'boolean'
          )
            return incomplete('invalid_response')

          conflicts.push({
            calendarId,
            id: event.id,
            start: new Date(eventStart).toISOString(),
            end: new Date(eventEnd).toISOString(),
            isAllDay: event.isAllDay,
            showAs: event.showAs,
          })
        }
      }

      return { state: 'complete', conflicts }
    },
  }
}

/** A time zone as the person reads it in their language. */
export function timeZoneName(timeZone: string, locale: string, instant: Date | number = 0) {
  const place = (timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' ')

  try {
    return (
      new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'longGeneric' })
        .formatToParts(instant)
        .find((part) => part.type === 'timeZoneName')?.value ?? place
    )
  } catch {
    return place
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Private draft markers never leave the editor. The sent numbers follow the final text order. */
export const ANSWER_TEXT_LIMIT = 8_000

const PHOTO = /\uFFF9([\da-f-]{36})\uFFFB/gu

export const photoMarker = (id: string) => `\uFFF9${id}\uFFFB`
export const photoIds = (text: string) => [...text.matchAll(PHOTO)].map((match) => match[1]!)
export const stripPhotoMarkers = (text: string) => text.replace(PHOTO, '')

export function photoSegments(text: string) {
  return text.split(PHOTO)
}

export function orderAnswerFiles<T extends { id: string; inline?: boolean }>(
  text: string,
  files: readonly T[],
) {
  const ids = [...new Set(photoIds(text))]
  const matching = ids.flatMap((id) => files.filter((file) => file.inline && file.id === id))
  const numbers = new Map(matching.map((file, index) => [file.id, index + 1]))

  return {
    text: text
      .replace(PHOTO, (_, id: string) => {
        const number = numbers.get(id)

        return number ? `[Image #${String(number)}]` : ''
      })
      .trim(),
    // A file that outlived its text draft is already shown without a number in
    // the file list. Keep it as a regular attachment so Send never drops it.
    ordered: [...matching, ...files.filter((file) => !numbers.has(file.id))],
  }
}

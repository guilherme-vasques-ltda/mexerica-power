/** A warning, never an edit. Count consecutive runs of complete words in short takes. */
export function needsDictationReview(text: string, seconds?: number): boolean {
  if (
    !seconds ||
    !Number.isFinite(seconds) ||
    seconds < 0.5 ||
    seconds > 60 ||
    text.length > 20_000
  )
    return false
  const words =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []

  if (words.length < 10 || words.length <= seconds * 5) return false
  // At least five identical runs must account for most of the take. A short stutter is harmless.
  for (let width = 1; width <= Math.min(24, words.length / 5); width++) {
    let same = 0

    for (let i = width; i < words.length; i++) {
      same = words[i] === words[i - width] ? same + 1 : 0
      if (same >= width * 4 && (same + width) * 3 >= words.length * 2) return true
    }
  }

  return false
}

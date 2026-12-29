const clean = (text: string) => text.normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ')

/** Only compare the lesson's literal cue. Never infer how an Agent would answer. */
export function lessonTrial(words: string, corrected: string, approved: string) {
  const cue = clean(words)
  const wanted = clean(corrected)
  const control = clean(approved)

  if (!cue || !wanted || !control || wanted === control) return 'inconclusive'
  const pattern = new RegExp(
    '(?:^|[^\\p{L}\\p{N}])' + cue.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + '(?=$|[^\\p{L}\\p{N}])',
    'u',
  )

  if (pattern.test(control)) return 'false-alarm'

  return pattern.test(wanted) ? 'match' : 'inconclusive'
}

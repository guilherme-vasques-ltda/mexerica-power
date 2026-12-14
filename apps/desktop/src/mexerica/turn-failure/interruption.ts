import { t } from '../../i18n/index.ts'

// The server's own English lines for a turn that ended without an answer, said in the person's
// language. Anything else keeps the server's line, as before.
const LINES: [RegExp, () => string][] = [
  [
    /agent not found/i,
    () =>
      t(
        'The runtime chosen for this task was not found where it runs. Choose another and try again.',
      ),
  ],
  [
    /failed before it could answer/i,
    () => t('It stopped with an error before answering. Try again or choose another runtime.'),
  ],
]

export function interruptionText(message: string): string | undefined {
  return LINES.find(([pattern]) => pattern.test(message))?.[1]()
}

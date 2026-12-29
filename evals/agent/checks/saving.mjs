// saving.mjs error|focus: a control that saves. `error`: a save with no answer says so. `focus`: it keeps the keyboard focus while busy.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { addedLines, changedFiles, finish } from './changed.mjs'

const RULES = {
  error: {
    opener: 'toast.apiError(',
    ends: ['(', ')'],
    bad: (text) => !/fallback|safeDescription/u.test(text),
  },
  focus: {
    opener: '<Button',
    ends: ['{', '}'],
    bad: (text) =>
      /disabled=\{[^}]*(?:busy|pending|saving|pausing)/iu.test(text) &&
      !text.includes('focusableWhenDisabled'),
  },
}
const { opener, ends, bad } = RULES[process.argv[2]]

/** From the opener to where it closes: the balanced call, or the tag up to a `>` outside braces. */
function piece(source, start) {
  const [open, close] = ends
  let depth = 0

  for (let i = start; i < source.length; i++) {
    if (source[i] === open) depth += 1
    else if (source[i] === close && --depth === 0 && open === '(') return source.slice(start, i + 1)
    else if (open === '{' && depth === 0 && source[i] === '>') return source.slice(start, i + 1)
  }

  return source.slice(start)
}

finish(
  changedFiles()
    .filter((file) => file.startsWith('apps/desktop/src/') && !file.includes('.test.'))
    .flatMap((file) => {
      const source = readFileSync(path.join(process.env.EVAL_REPO, file), 'utf8')
      const added = new Set(addedLines(file).map((line) => line.trim()))
      const pieces = source.split(opener).slice(0, -1)
      let at = 0

      return pieces.flatMap((before) => {
        const start = at + before.length

        at = start + opener.length
        const text = piece(source, start)
        const mine = text
          .split('\n')
          .some((line) => added.has(line.trim()) && line.trim().length > 8)

        return mine && bad(text) ? [`${file}: ${text.replace(/\s+/gu, ' ').slice(0, 200)}`] : []
      })
    }),
)

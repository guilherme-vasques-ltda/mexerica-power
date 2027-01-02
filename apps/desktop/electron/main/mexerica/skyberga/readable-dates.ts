// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A date is taken for a personal number when a name leaves this computer. The Agent still has to read
// the one of a document or a page.
import { redactAxLabel } from './decision-redaction.ts'

const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
const MONTH = '(?:0?[1-9]|1[0-2])'
const YEAR = '(?:19|20)\\d{2}'
// With a dash or a dot and the year last, digits just before may make it the end of a phone.
const DATE = new RegExp(
  `(?<![\\p{L}\\p{N}+/.-])(?:${YEAR}([-./])${MONTH}\\1${DAY}|${DAY}/${MONTH}/${YEAR}|${MONTH}/${DAY}/${YEAR}|` +
    `(?<![\\p{Nd})] )${DAY}([-.])${MONTH}\\2${YEAR})(?![\\p{L}\\p{N}/-]|\\.\\p{Nd})`,
  'gu',
)
const list = (words: string) => words.split('|').map((word) => word.trim())
// The day a person was born stays covered, by what its line, the one above or its field says.
const BORN = list(
  `birth|nascimento|nascido|nascida|nacimiento|nacido|nacida|naissance|nascita|geburt|geboren|urodz
  |anivers|cumplea|compleann|рожден|родил|народж|народи|lahir|ulang tahun|誕生|生年月日|생년월일|생일
  |출생|出生|生日|เกิด|जन्म|জন্ম|پیدائش|heñói|aramboty`,
)
const BORN_WORDS = new Set(list('born|dob|nasc|né|née|nato|nata|geb'))

/** Whether this is about the day a person was born. */
export function born(said: string) {
  const text = said.toLowerCase()

  return (
    BORN.some((word) => text.includes(word)) ||
    text.split(/[^\p{L}\p{M}]+/u).some((word) => BORN_WORDS.has(word))
  )
}

const HELD = /[\uE000-\uF8FF]/gu

/** The same, for what the Agent reads on the screen: a date written in digits stays. */
export function redactKeepingDates(text: string, before = ''): string {
  const dates: string[] = []
  let above = before
  const marked = text
    .normalize('NFKC')
    .slice(0, 2048)
    .replace(HELD, ' ')
    .split(/(\r\n|[\r\n\u2028\u2029])/u)
    .map((line) => {
      const birthday = born(line) || born(above)

      if (line.trim()) above = line

      return birthday
        ? line
        : line.replace(DATE, (date) => String.fromCodePoint(0xe000 + dates.push(date) - 1))
    })
    .join('')

  return redactAxLabel(marked)
    .replace(HELD, (mark) => dates[mark.codePointAt(0)! - 0xe000]!)
    .slice(0, 160)
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A date is taken for a personal number when a name leaves this computer. The Agent still has to read
// the one of a document or a page.
import { LINE_MAX, redactLine } from './decision-redaction.ts'

const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
const MONTH = '(?:0?[1-9]|1[0-2])'
const YEAR = '(?:19|20)\\d{2}'
// With a dash or a dot and the year last, digits just before may make it the end of a phone.
const DATE = new RegExp(
  `(?<![\\p{L}\\p{N}+/.-])(?:${YEAR}([-./])${MONTH}\\1${DAY}|${DAY}/${MONTH}/${YEAR}|${MONTH}/${DAY}/${YEAR}|` +
    `(?<![\\p{Nd})]\\s*)${DAY}([-.])${MONTH}\\2${YEAR})(?![\\p{L}\\p{N}/-]|\\.\\p{Nd})`,
  'gu',
)
const list = (words: string) => words.split('|').map((word) => word.trim())
// The day a person was born stays covered, by what its line, the one above or its field says.
const BORN = list(
  `birth|nascimento|nascido|nascida|nacimiento|nacido|nacida|naissance|nascita|geburt|geboren|urodz
  |bday|b-day|anivers|cumplea|compleann|рожден|родил|народж|народи|lahir|ulang tahun|誕生|生年月日|생년월일|생일
  |출생|出生|生日|เกิด|जन्म|জন্ম|پیدائش|heñói|aramboty`,
)
const BORN_WORDS = new Set(list('born|dob|dn|nasc|nac|naiss|né|née|nato|nata|geb|ur'))
const BORN_LETTERS = /(?<!\p{L})[dд]\.\s?[nр](?!\p{L})/u
// A password may be a date.
const SECRET = list(
  `password|passwd|passcode|passphrase|passwort|kennwort|contrase|mot de passe|parola d|hasło|парол
  |kata sandi|密码|密碼|パスワード|暗証|비밀번호|รหัสผ่าน|पासवर्ड|পাসওয়ার্ড|پاس ورڈ`,
)
const SECRET_WORDS = new Set(list('pin|senha|senhas|segredo|secret|clave'))

const plain = (said: string) => said.normalize('NFKC').toLowerCase()
const says = (text: string, parts: string[], words: Set<string>) =>
  parts.some((part) => text.includes(part)) ||
  text.split(/[^\p{L}\p{M}]+/u).some((word) => words.has(word))

/** Whether this is about the day a person was born. */
export function born(said: string) {
  const text = plain(said)

  return says(text, BORN, BORN_WORDS) || BORN_LETTERS.test(text)
}

/** Whether a date it names is a day of birth, or may be a password. */
export const coversDates = (said: string) => born(said) || says(plain(said), SECRET, SECRET_WORDS)
const past = (date: string) => Number(/\d{4}/u.exec(date)![0]) < new Date().getFullYear()

const HELD = /[\uE000-\uF8FF]/gu

/**
 * The same, for what the Agent reads on the screen: a date written in digits stays. `birth`: the window
 * speaks of a day of birth somewhere, as the heading of a table does, so one of a past year is covered.
 */
export const redactKeepingDates = (text: string, before = '', birth = false) =>
  redactLineKeepingDates(text, before, birth).slice(0, 160)

/** The same, with nothing cut from a line of up to `LINE_MAX`. */
export function redactLineKeepingDates(text: string, before = '', birth = false): string {
  const dates: string[] = []
  const old = birth || born(text) || born(before)
  let above = before
  const marked = text
    .normalize('NFKC')
    .slice(0, LINE_MAX)
    .replace(HELD, ' ')
    .split(/(\r\n|[\r\n\u2028\u2029])/u)
    .map((line) => {
      const kept = coversDates(line) || coversDates(above)

      if (line.trim()) above = line

      return kept
        ? line
        : line.replace(DATE, (date) =>
            old && past(date) ? date : String.fromCodePoint(0xe000 + dates.push(date) - 1),
          )
    })
    .join('')

  return redactLine(marked).replace(HELD, (mark) => dates[mark.codePointAt(0)! - 0xe000]!)
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a whole file says that none of its lines does: a column or a key of passwords, a title with
// them below. None of such a file is read, and no file that gives orders to an Agent is made.
import { basename } from 'node:path'

import { fold } from './saved/fold.ts'
import { saysSecret } from './saved/secrets.ts'

/** What an Agent of code takes as orders when it opens the folder. */
export const isOrders = (path: string) =>
  /^(?:agents?(?:\.override)?|claude(?:\.local)?|gemini|skill|crew|copilot-instructions)\.(?:md|markdown|txt)$/iu.test(
    basename(path).normalize('NFKC').trim(),
  )

const either = (words: string) => words.trim().split(/\s+/u).join('|').replaceAll('_', '[ -]?')
/**
 * What opens something, as the lists of passwords of the 21 languages write it, folded as `fold.ts`
 * leaves it. Not "code" nor "expiry", which an ordinary table has too.
 */
const WORDS = either(`
  \\p{N}?pass(?:word|wd|code|phrase)?s? pwd pins? otp\\w* totp 2fa mfa secrets? (?:api|access|private|secret)_keys? tokens? seed
  mnemonic recovery_(?:codes?|keys?|phrase) backup_codes?
  senhas? segredos? palavras?_passe chaves?_(?:de_acesso|secretas?|privadas?) codigos?_de_recuperac\\p{L}*
  contrasenas? claves? codigos?_de_recuperacion
  mots?_de_passe mdp cles?_(?:d.acces|secretes?|privees?) codes?_de_(?:secours|recuperation)
  parol[ae]_(?:d.ordine|chiave) segret[oi] codici?_di_recupero
  passwort\\w* kennwort\\w* zugangsdaten geheim\\w* wiederherstellungs\\w*
  hasl[oa] klucz\\w*_(?:api|prywatn\\w*) kod\\w*_odzyskiwania
  парол\\p{L}* пин пін секрет\\p{L}* токен\\p{L}*
  kata_sandi sandi rahasia ne'enemi ne'emi
`)
const JOINED =
  `密码|密碼|口令|密钥|密鑰|金鑰|令牌|助记词|助記詞|パスワード|暗証番号|合言葉|秘密鍵|トークン|비밀번호|암호|핀번호|토큰|รหัส|โทเค็น|पासवर्ड|पिन|टोकन|গোপন|পাসওয়ার্ড|পাসওয়ার্ড|পিন|টোকেন|پاس\\s?ورڈ|ٹوکن`.normalize(
    'NFC',
  )
const OPENS = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:${WORDS})(?![\\p{L}\\p{M}\\p{N}])|${JOINED}`,
  'iu',
)
const opensIt = (text: string) => OPENS.test(fold(text).replace(/[_*:：]+/gu, ' '))
/** An address with a password in it, and a line that lets a program in. */
const LETS_IN = [/:\/\/[^\s/:@]*:[^\s/@]+@/u, /(?:^|[^\p{L}])[Aa]uthorization\b/u]
const LONG = /[\w+/=-]{32,}/gu
const GROUPS = /^[a-z0-9]{4,8}(?:-[a-z0-9]{4,8})+$/u
/** One word on each line, as the words that give a wallet back are noted. */
const ONE_WORD = /^\s*(?:\p{Nd}{1,2}[.)]?\s+)?[a-z]{3,8}\s*$/iu
const WALLET_WORDS = 12

const mixes = (text: string, ...kinds: RegExp[]) => kinds.every((kind) => kind.test(text))

/** A secret by its shape, in a line that does not say it is one: also a key, and a recovery code. */
export const isMade = (line: string) =>
  LETS_IN.some((shape) => shape.test(line)) ||
  (line.match(LONG) ?? []).some((run) => mixes(run, /\d/u, /[a-z]/u, /[A-Z]/u)) ||
  mixes(line.trim(), GROUPS, /\d/u, /[a-z]/u)

/** `table`: the name and the value are in different lines. */
export function keepsSecrets(lines: readonly string[], table: boolean) {
  if (table) return lines.some(opensIt)
  let words = 0

  return lines.some((line) => {
    if (!line.trim()) return false
    words = ONE_WORD.test(line) ? words + 1 : 0
    if (words >= WALLET_WORDS) return true
    // "Passwords (seen: 02/01)" is still a title.
    const told = line.replace(/\([^()]*\)/gu, ' ')
    const at = told.search(/[:=：]/u)
    const said = at !== -1 && /[^[{("'\s]/u.test(told.slice(at + 1))
    // A table in a text has its titles in one line, each in its own cell.
    const titled = line
      .split(/[|;\t]/u)
      .some((cell) => cell.trim().split(/\s+/u).length <= 6 && opensIt(cell))

    return !said && titled && !saysSecret(told)
  })
}

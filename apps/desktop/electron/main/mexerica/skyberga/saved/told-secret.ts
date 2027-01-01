// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/super-linear-regex -- Every text of a step is at most 2048 characters. */
// A password or a code as people write it in an ordinary message: "the password is blue",
// "G-482913", "4 8 2 9 1 3". In doubt it is a secret, and the request is not saved.
const either = (words: string) =>
  words
    .trim()
    .replace(/\s+/gu, '|')
    .replaceAll('_', String.raw`\s`)

/** What opens something. Unlike "key" or "card", they are rarely about anything else. */
const OPENS = either(`
  passwords? passcode pass_?phrase passwd pwd pswd psw pin(?!_(?:the|this|that|it|a)(?!\\p{L})) login_code
  senhas? palavra[-_]passe contrase(?:ñ|n)as? clave_de_acceso mot_de_passe mdp parola_d['’]ordine
  passwort kennwort has(?:ł|l)o парол(?:ь|я|ем)? пін-?код пин-?код kata_sandi sandi(?:nya)?
  पासवर्ड पिन পাসওয়ার্ড পাসওয়ার্ড পিন پاس_ورڈ پن
`)
const JOINED = either(`
  密码 密碼 口令 パスワード 暗証番号 合言葉 비밀번호 암호 รหัสผ่าน รหัส
`)
/** Kept with its accent: "senha e usuário" is not "senha é usuário". */
const IS =
  either(`is was será seria é era es ist lautet war est était è jest это це adalah ialah heißt
  ficou continua vai_ser passou_a_ser will_be should_be`)
const AFTER = either(`है थी হলো হল হচ্ছে ہے تھا`)
const VALUE = String.raw`["“«'‘]?[\p{L}\p{N}]`
/** "The Wi-Fi password is …": a few words may come in between. */
const TOLD = [
  String.raw`(?<![\p{L}\p{M}\p{N}])(?:${OPENS})(?:\s[\p{L}\p{M}\p{N}'’-]+){0,4}\s*(?:\s(?:${IS})(?![\p{L}\p{M}\p{N}])|[=:：—–]|->|→)\s*${VALUE}`,
  String.raw`(?<![\p{L}\p{M}\p{N}])(?:${OPENS})\s\S+\s(?:${AFTER})(?![\p{L}\p{M}\p{N}])`,
  // In quotes: 'senha "azul"'.
  String.raw`(?<![\p{L}\p{M}\p{N}])(?:${OPENS})\s*["“«'‘(][\p{L}\p{N}]`,
  String.raw`(?<!\p{L})(?:pass|pw)\s*(?:\sis\s|[=:])\s*${VALUE}`,
  String.raw`(?<!\p{L})has[łl]o\sto\s${VALUE}`,
  // With no verb: "senha hunter2".
  String.raw`(?<![\p{L}\p{M}\p{N}])(?:${OPENS})(?:\s[\p{L}\p{M}'’-]+){0,3}\s(?=[^\s]*\p{N})(?=[^\s]*\p{L})[^\s]{4,}`,
  String.raw`(?:${JOINED})\s*(?:は|就?是|為|为|는|은|가|คือ|=|:|：)\s*[「『]?${VALUE}`,
  String.raw`(?:${JOINED})\s*[a-z0-9]{3,}`,
].map((source) => new RegExp(source, 'iu'))

/** "G-482913", as the codes of a sign-in come in a message. */
const PREFIXED =
  /(?<![\p{L}\p{N}-])[a-z]{1,2}[-–]\p{Nd}{5,8}(?![\p{L}\p{N}-])|^[a-z]\s?\p{Nd}{6}$/iu
/** "482.913" and nothing else. */
const DOTTED = /^\p{Nd}{3}[.,_·/]\p{Nd}{3}$|^\p{Nd}{2}[ .-]\p{Nd}{2}[ .-]\p{Nd}{2}$/u
/** "4 8 2 9 1 3", one by one. */
const ONE_BY_ONE =
  /(?<![\p{L}\p{N}.,/-])\p{Nd}(?:(?:\s|[-._·/]|,\s?)\p{Nd}){3,11}(?![\p{N}/-]|[.,]\p{N})/u

/** "1. apple 2. river": the words of a recovery phrase as most wallets show them. */
export const withoutNumbers = (text: string) =>
  text.replace(/(?<!\S)\(?\p{Nd}{1,2}[.):-]?\s*(?=\p{L})/gu, '')

const DIGIT_WORDS = new Set(
  `zero one two three four five six seven eight nine um uma dois duas três quatro cinco seis sete oito
  nove cero uno una dos tres cuatro siete ocho nueve deux trois quatre cinq sept huit neuf due tre
  quattro cinque sei sette otto null eins zwei drei vier fünf sechs sieben acht neun jeden dwa trzy
  cztery pięć sześć siedem osiem dziewięć ноль один два три четыре пять шесть семь восемь девять нуль
  чотири п'ять шість сім вісім дев'ять nol kosong satu dua tiga empat lima enam tujuh delapan sembilan
  零 一 二 三 四 五 六 七 八 九 ゼロ 영 일 이 삼 사 오 육 칠 팔 구 ศูนย์ หนึ่ง สอง สาม สี่ ห้า หก เจ็ด แปด เก้า
  शून्य एक दो तीन चार पाँच पांच छह सात आठ नौ শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় صفر ایک دو تین چار
  پانچ چھ سات آٹھ نو peteĩ mokõi mbohapy irundy po`.split(/\s+/u),
)
/** "Use 482913 to sign in". */
const TO_ENTER =
  /(?<!\p{L})(?:use|enter|type|digite|insira|ingres[ae]|introduce|saisissez)\s\p{Nd}{4,8}(?!\p{N})/iu

/** "quatro oito dois nove": said one by one. */
function spelled(text: string) {
  let row = 0

  for (const word of text
    .normalize('NFC')
    .toLowerCase()
    .split(/[\s,.-]+/u)) {
    row = DIGIT_WORDS.has(word) ? row + 1 : 0
    if (row >= 4) return true
  }

  return false
}

export const tellsSecret = (text: string) =>
  DOTTED.test(text.trim()) ||
  PREFIXED.test(text) ||
  ONE_BY_ONE.test(text) ||
  TO_ENTER.test(text) ||
  spelled(text) ||
  TOLD.some((pattern) => pattern.test(text))

const DIGIT_NAMES = either(`
  digit d[íi]gito number n[úu]mero key tecla touche chiffre cifra tasto ziffer taste cyfra klawisz цифра
  клавиша клавіша angka tombol 数字 數字 キー 숫자 ตัวเลข अंक সংখ্যা ہندسہ
  button bot[ãa]o bot[óo]n bouton pulsante knopf przycisk кнопка num numpad
`)
const NAMED_DIGIT = new RegExp(
  String.raw`^(?:${DIGIT_NAMES})\s*(?<digit>\p{Nd}|\p{L}[\p{L}\p{M}']*)$`,
  'iu',
)

/** A key of a keyboard drawn on the screen, by its name: "Dígito 4", "quatro". */
export const namesDigit = (label: string) => {
  const said = label.normalize('NFC').trim().toLowerCase()

  const digit = NAMED_DIGIT.exec(said)?.groups?.digit ?? said

  return DIGIT_WORDS.has(digit) || (digit !== said && /^\p{Nd}$/u.test(digit))
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Open X" and "X and Y" in the 21 languages, folded as `fold.ts` leaves them.
const pattern = (source: string) => new RegExp(source.normalize('NFC').trim(), 'du')

/** The verb comes first, with the article it may bring. */
export const OPENS_FIRST = pattern(
  '^(?:open|launch|start|abr[aei]r?|abre|abrí|ouvre[rz]?|ouvrir|apr[iae]|aprire|offnen? sie|offne|starte|otworz|uruchom|' +
    "открой(?:те)?|открыть|запусти(?:те)?|відкрий(?:те)?|відкрити|запусти|buka(?:lah|kan)?|jalankan|embojuruja|eipe'a)" +
    "\\s+(?:(?:the|os?|as?|el|la|los|las|les?|il|lo|gli|i|die|der|das|den) |l')?(?<name>.+)$|" +
    '^(?:打开|打開|开启|開啟|启动|啟動|เปิด)\\s*(?<joined>.+)$',
)
/** And here it comes last. */
export const OPENS_LAST = pattern(
  '^(?<name>.+?)(?:\\s*を\\s*(?:開いて(?:ください)?|開く|開け|起動して)|(?:을|를)?\\s*(?:열어(?:\\s?줘|\\s?주세요)?|열기|켜\\s?줘)|' +
    '\\s+(?:को\\s+)?(?:खोलो|खोलें|खोल दो|खोलिए)|\\s+(?:খোলো|খুলুন|খোল|খুলে দাও)|\\s+(?:کو\\s+)?(?:کھولو|کھولیں|کھول دو)|\\s+offnen)$',
)
export const ARTICLE = pattern(
  "^(?:(?:the|os?|as?|el|la|los|las|les?|il|lo|gli|die|der|das|den) |l')(?<name>.+)$",
)

/** Between two words: "and", "then" and the like. */
const SPACED =
  'and then|and|then|e depois|e|depois|y luego|y despues|y|luego|despues|et puis|et|puis|ensuite|' +
  'und dann|und|dann|ed|poi|a potem|a nastepnie|i|potem|nastepnie|и затем|а затем|и|затем|потом|' +
  'і|та|й|потім|dan lalu|dan|lalu|kemudian|ha upei|ha|upei|और फिर|और|फिर|এবং তারপর|এবং|আর|তারপর|اور پھر|اور|پھر|' +
  '그리고|하고'
/** In scripts that join words. */
const JOINED = '然后|然後|和|以及|并且|並且|そして|それから|と|랑|와 |과 |แล้วก็|และ'

export const JOINS = new RegExp(
  [`\\s*[,،、，;；]\\s*(?:(?:${SPACED})\\s+)?`, `\\s+(?:${SPACED})\\s+`, `\\s*(?:${JOINED})\\s*`]
    .join('|')
    .normalize('NFC'),
  'du',
)

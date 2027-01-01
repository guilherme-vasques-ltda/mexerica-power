// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Open X" and the words that join two of them, in every language.
import { template } from './match.ts'

const ARTICLE = "((o|a|os|as|el|la|los|las|the|le|les|il|lo|gli|die|der|das|den) |l')?"

/** Each one captures the app, site or address in `{app}`. */
export const OPEN = [
  `(open|launch|abre|abra|abrir|abrí|ouvre|ouvrez|ouvrir|apri|apra|aprire) ${ARTICLE}{app}`,
  `(öffne|öffnen sie|starte|starten sie) ${ARTICLE}{app}`,
  `${ARTICLE}{app} (öffnen|aufmachen)`,
  'mach {app} auf',
  '(otwórz|uruchom|открой|откройте|открыть|запусти|відкрий|відкрийте|відкрити) {app}',
  '(buka|bukakan|embojuruja|pembojuruja) {app}',
  '(打开|打開|开启|開啟|启动|啟動) ?{app}',
  'เปิด ?{app}',
  '{app} (खोलो|खोलें|खोलिए|खोलिये|खोल दो)',
  '{app} (খুলুন|খোলো|খুলো|খুলে দাও)',
  '{app} (کھولو|کھولیں|کھولیے|کھول دو)',
  '{app}(を)?(開いて(ください)?|開く|ひらいて|起動して(ください)?)',
  '{app}(을|를)? ?(열어|열어줘|열어 줘|열어주세요|열어 주세요|열고|켜줘|켜 줘|실행해|실행해줘)',
].map(template)

/** A part with no verb of its own: "the Calendar", "カレンダー を". */
export const BARE = [template(`${ARTICLE}{app}(を|을|를)?`)]

/** Between two words: "and", "then" and the like. */
const SPACED =
  'and then|and|then|e depois|e|depois|y luego|y después|y|luego|después|et puis|et|puis|ensuite|und dann|und|dann|ed|poi|a potem|a następnie|i|potem|następnie|и затем|а затем|и|затем|потом|і|та|потім|dan lalu|dan|lalu|kemudian|ha upéi|ha|upéi|और फिर|और|फिर|এবং তারপর|এবং|আর|তারপর|اور پھر|اور|پھر'
/** In scripts that join words, and where a verb itself says "and". */
const JOINED = '然后|然後|和|以及|再|并且|並且|そして|それから|と|그리고|하고|와|과|แล้วก็|แล้ว|และ'

export const JOINS = new RegExp(
  [
    '(?<!\\s)\\s*[,،、，;；]\\s*(?:(?:and|e|y|et|und|dan|ha)\\s+)?',
    `(?<!\\s)\\s+(?:${SPACED})\\s+`,
    `(?<!\\s)\\s*(?:${JOINED})\\s*`,
    '(?<=열고)\\s+|(?<=開いて)',
  ].join('|'),
  'giu',
)

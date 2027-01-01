// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A saved step in words, in the 21 languages. What the person reads is what they may write back,
// so `read-step.ts` in main reads these same templates.
import type { Locale } from '../../../src/i18n/languages.ts'
import type { SavedStep } from './types.ts'

export type { Locale }

const KINDS = [
  'open',
  'click',
  'double',
  'right',
  'type',
  'write',
  'menu',
  'keys',
  'up',
  'down',
  'upIn',
  'downIn',
  'louder',
  'quieter',
  'mute',
  'unmute',
  'send',
  'submit',
  'yours',
] as const

export type StepKind = (typeof KINDS)[number]

/** One text for each of `KINDS`, in that order. */
const TABLES: Record<Locale, string> = {
  en: `
    Open {name} | Click {name} | Double-click {name} | Right-click {name} |
    Write “{text}” in {name} | Write “{text}” | Choose {name} in the menu | Press {name} |
    Scroll up | Scroll down | Scroll {name} up | Scroll {name} down |
    Turn the volume up | Turn the volume down | Mute the sound | Turn the sound back on |
    Send to {name} | Send with {name} |
    Type the password yourself`,
  'zh-TW': `
    打開 {name} | 點按 {name} | 按兩下 {name} | 用右鍵點按 {name} |
    在 {name} 輸入「{text}」 | 輸入「{text}」 | 在選單中選擇 {name} | 按下 {name} |
    向上捲動 | 向下捲動 | 將 {name} 向上捲動 | 將 {name} 向下捲動 |
    調高音量 | 調低音量 | 靜音 | 取消靜音 |
    傳送給 {name} | 用 {name} 傳送 |
    由您輸入密碼`,
  'zh-CN': `
    打开 {name} | 点击 {name} | 双击 {name} | 右键点击 {name} |
    在 {name} 中输入“{text}” | 输入“{text}” | 在菜单中选择 {name} | 按下 {name} |
    向上滚动 | 向下滚动 | 将 {name} 向上滚动 | 将 {name} 向下滚动 |
    调高音量 | 调低音量 | 静音 | 取消静音 |
    发送给 {name} | 用 {name} 发送 |
    由您输入密码`,
  ja: `
    {name} を開く | {name} をクリック | {name} をダブルクリック | {name} を右クリック |
    {name} に「{text}」と入力 | 「{text}」と入力 | メニューで {name} を選ぶ | {name} を押す |
    上にスクロール | 下にスクロール | {name} を上にスクロール | {name} を下にスクロール |
    音量を上げる | 音量を下げる | 音を消す | 音を戻す |
    {name} に送信 | {name} で送信 |
    パスワードはご自分で入力`,
  ko: `
    {name} 열기 | {name} 클릭 | {name} 더블 클릭 | {name} 오른쪽 클릭 |
    {name}에 “{text}” 입력 | “{text}” 입력 | 메뉴에서 {name} 선택 | {name} 누르기 |
    위로 스크롤 | 아래로 스크롤 | {name} 위로 스크롤 | {name} 아래로 스크롤 |
    소리 키우기 | 소리 줄이기 | 소리 끄기 | 소리 다시 켜기 |
    {name}에게 보내기 | {name}(으)로 보내기 |
    비밀번호는 직접 입력`,
  th: `
    เปิด {name} | คลิก {name} | ดับเบิลคลิก {name} | คลิกขวาที่ {name} |
    พิมพ์ “{text}” ใน {name} | พิมพ์ “{text}” | เลือก {name} ในเมนู | กด {name} |
    เลื่อนขึ้น | เลื่อนลง | เลื่อน {name} ขึ้น | เลื่อน {name} ลง |
    เพิ่มเสียง | ลดเสียง | ปิดเสียง | เปิดเสียงอีกครั้ง |
    ส่งถึง {name} | ส่งด้วย {name} |
    คุณพิมพ์รหัสผ่านเอง`,
  id: `
    Buka {name} | Klik {name} | Klik dua kali {name} | Klik kanan {name} |
    Tulis “{text}” di {name} | Tulis “{text}” | Pilih {name} di menu | Tekan {name} |
    Gulir ke atas | Gulir ke bawah | Gulir {name} ke atas | Gulir {name} ke bawah |
    Besarkan volume | Kecilkan volume | Matikan suara | Nyalakan suara lagi |
    Kirim ke {name} | Kirim dengan {name} |
    Anda mengetik kata sandi sendiri`,
  es: `
    Abrir {name} | Hacer clic en {name} | Hacer doble clic en {name} | Hacer clic derecho en {name} |
    Escribir «{text}» en {name} | Escribir «{text}» | Elegir {name} en el menú | Pulsar {name} |
    Desplazar hacia arriba | Desplazar hacia abajo | Desplazar {name} hacia arriba | Desplazar {name} hacia abajo |
    Subir el volumen | Bajar el volumen | Silenciar el sonido | Volver a activar el sonido |
    Enviar a {name} | Enviar con {name} |
    Usted escribe la contraseña`,
  'es-AR': `
    Abrir {name} | Hacer clic en {name} | Hacer doble clic en {name} | Hacer clic derecho en {name} |
    Escribir “{text}” en {name} | Escribir “{text}” | Elegir {name} en el menú | Apretar {name} |
    Desplazar hacia arriba | Desplazar hacia abajo | Desplazar {name} hacia arriba | Desplazar {name} hacia abajo |
    Subir el volumen | Bajar el volumen | Silenciar el sonido | Volver a activar el sonido |
    Enviar a {name} | Enviar con {name} |
    Vos escribís la contraseña`,
  'pt-BR': `
    Abrir {name} | Clicar em {name} | Clicar duas vezes em {name} | Clicar com o botão direito em {name} |
    Escrever “{text}” em {name} | Escrever “{text}” | Escolher {name} no menu | Apertar {name} |
    Rolar para cima | Rolar para baixo | Rolar {name} para cima | Rolar {name} para baixo |
    Aumentar o volume | Abaixar o volume | Tirar o som | Voltar o som |
    Enviar para {name} | Enviar com {name} |
    Você digita a senha`,
  'pt-PT': `
    Abrir {name} | Clicar em {name} | Clicar duas vezes em {name} | Clicar com o botão direito em {name} |
    Escrever “{text}” em {name} | Escrever “{text}” | Escolher {name} no menu | Premir {name} |
    Deslocar para cima | Deslocar para baixo | Deslocar {name} para cima | Deslocar {name} para baixo |
    Aumentar o volume | Baixar o volume | Tirar o som | Repor o som |
    Enviar para {name} | Enviar com {name} |
    Escreve a palavra-passe`,
  fr: `
    Ouvrir {name} | Cliquer sur {name} | Double-cliquer sur {name} | Faire un clic droit sur {name} |
    Écrire « {text} » dans {name} | Écrire « {text} » | Choisir {name} dans le menu | Appuyer sur {name} |
    Défiler vers le haut | Défiler vers le bas | Défiler {name} vers le haut | Défiler {name} vers le bas |
    Monter le volume | Baisser le volume | Couper le son | Remettre le son |
    Envoyer à {name} | Envoyer avec {name} |
    Vous saisissez le mot de passe`,
  hi: `
    {name} खोलें | {name} पर क्लिक करें | {name} पर डबल-क्लिक करें | {name} पर राइट-क्लिक करें |
    {name} में “{text}” लिखें | “{text}” लिखें | मेन्यू में {name} चुनें | {name} दबाएँ |
    ऊपर स्क्रॉल करें | नीचे स्क्रॉल करें | {name} को ऊपर स्क्रॉल करें | {name} को नीचे स्क्रॉल करें |
    आवाज़ बढ़ाएँ | आवाज़ घटाएँ | आवाज़ बंद करें | आवाज़ फिर चालू करें |
    {name} को भेजें | {name} से भेजें |
    पासवर्ड आप खुद लिखें`,
  it: `
    Apri {name} | Fai clic su {name} | Fai doppio clic su {name} | Fai clic destro su {name} |
    Scrivi “{text}” in {name} | Scrivi “{text}” | Scegli {name} nel menu | Premi {name} |
    Scorri verso l’alto | Scorri verso il basso | Scorri {name} verso l’alto | Scorri {name} verso il basso |
    Alza il volume | Abbassa il volume | Togli l’audio | Riattiva l’audio |
    Invia a {name} | Invia con {name} |
    Scrivi tu la password`,
  bn: `
    {name} খুলুন | {name}-এ ক্লিক করুন | {name}-এ ডাবল-ক্লিক করুন | {name}-এ রাইট-ক্লিক করুন |
    {name}-এ “{text}” লিখুন | “{text}” লিখুন | মেনু থেকে {name} বাছুন | {name} চাপুন |
    উপরে স্ক্রল করুন | নিচে স্ক্রল করুন | {name} উপরে স্ক্রল করুন | {name} নিচে স্ক্রল করুন |
    শব্দ বাড়ান | শব্দ কমান | শব্দ বন্ধ করুন | শব্দ আবার চালু করুন |
    {name}-কে পাঠান | {name} দিয়ে পাঠান |
    পাসওয়ার্ড আপনি নিজে লিখুন`,
  ru: `
    Открыть {name} | Нажать на {name} | Дважды нажать на {name} | Нажать правой кнопкой на {name} |
    Написать «{text}» в {name} | Написать «{text}» | Выбрать {name} в меню | Нажать клавиши {name} |
    Прокрутить вверх | Прокрутить вниз | Прокрутить {name} вверх | Прокрутить {name} вниз |
    Сделать громче | Сделать тише | Выключить звук | Снова включить звук |
    Отправить: {name} | Отправить кнопкой {name} |
    Пароль вводите вы`,
  ur: `
    {name} کھولیں | {name} پر کلک کریں | {name} پر ڈبل کلک کریں | {name} پر رائٹ کلک کریں |
    {name} میں “{text}” لکھیں | “{text}” لکھیں | مینو میں {name} چنیں | {name} دبائیں |
    اوپر اسکرول کریں | نیچے اسکرول کریں | {name} کو اوپر اسکرول کریں | {name} کو نیچے اسکرول کریں |
    آواز بڑھائیں | آواز کم کریں | آواز بند کریں | آواز دوبارہ چلائیں |
    {name} کو بھیجیں | {name} سے بھیجیں |
    پاس ورڈ آپ خود لکھیں`,
  gn: `
    Embojuruja {name} | Eikutu {name} | Eikutu mokõi jey {name} | Eikutu akatúa gotyo {name} |
    Ehai “{text}” {name}-pe | Ehai “{text}” | Eiporavo {name} menú-pe | Ejopy {name} |
    Emongu’e yvate gotyo | Emongu’e yvy gotyo | Emongu’e {name} yvate gotyo | Emongu’e {name} yvy gotyo |
    Embohatãve ñe’ẽ | Embomeguekuéve ñe’ẽ | Emokirirĩ | Embojevy ñe’ẽ |
    Emondo {name}-pe | Emondo {name} rupive |
    Nde voi ehai contraseña`,
  de: `
    {name} öffnen | Auf {name} klicken | Auf {name} doppelklicken | Mit rechts auf {name} klicken |
    „{text}“ in {name} schreiben | „{text}“ schreiben | {name} im Menü wählen | {name} drücken |
    Nach oben scrollen | Nach unten scrollen | {name} nach oben scrollen | {name} nach unten scrollen |
    Lauter stellen | Leiser stellen | Ton ausschalten | Ton wieder einschalten |
    An {name} senden | Mit {name} senden |
    Sie geben das Passwort ein`,
  pl: `
    Otwórz {name} | Kliknij {name} | Kliknij dwukrotnie {name} | Kliknij prawym przyciskiem {name} |
    Wpisz „{text}” w {name} | Wpisz „{text}” | Wybierz {name} w menu | Naciśnij {name} |
    Przewiń w górę | Przewiń w dół | Przewiń {name} w górę | Przewiń {name} w dół |
    Podgłośnij | Ścisz | Wycisz dźwięk | Włącz dźwięk ponownie |
    Wyślij do {name} | Wyślij przyciskiem {name} |
    Hasło wpisujesz Ty`,
  uk: `
    Відкрити {name} | Натиснути на {name} | Двічі натиснути на {name} | Натиснути правою кнопкою на {name} |
    Написати «{text}» у {name} | Написати «{text}» | Вибрати {name} у меню | Натиснути клавіші {name} |
    Прокрутити вгору | Прокрутити вниз | Прокрутити {name} вгору | Прокрутити {name} вниз |
    Зробити гучніше | Зробити тихіше | Вимкнути звук | Знову ввімкнути звук |
    Надіслати: {name} | Надіслати кнопкою {name} |
    Пароль вводите ви`,
}

type Words = Record<StepKind, string>
const tableOf = (locale: Locale) => {
  const lines = TABLES[locale].split('|').map((line) => line.trim())

  return Object.fromEntries(KINDS.map((kind, at) => [kind, lines[at]])) as Words
}
const read = new Map<Locale, Words>()

export function stepTemplates(locale: Locale): Words {
  const words = read.get(locale) ?? tableOf(locale)

  read.set(locale, words)

  return words
}

export const templateLocales = Object.keys(TABLES) as Locale[]

const KEY_SIGNS: Record<string, string> = {
  cmd: '⌘',
  opt: '⌥',
  ctrl: '⌃',
  shift: '⇧',
  return: '↩',
  enter: '↩',
  tab: '⇥',
  escape: '⎋',
  delete: '⌫',
  backspace: '⌫',
  forwarddelete: '⌦',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
}

export const keySigns = (keys: string) =>
  keys
    .split('+')
    .map((key) => KEY_SIGNS[key] ?? key.toUpperCase())
    .join('')

const CLICKS = { click: 'click', double_click: 'double', right_click: 'right' } as const
const VOLUMES = { up: 'louder', down: 'quieter', mute: 'mute', unmute: 'unmute' } as const

const siteOf = (url: string) => url.replace(/^https?:\/\/(?:www\.)?|\/$/gu, '')

function partsOf(step: SavedStep): { kind: StepKind; name?: string; text?: string } {
  switch (step.action) {
    case 'open_app':
      return { kind: 'open', name: step.app }
    case 'open_url':
      return { kind: 'open', name: siteOf(step.url) }
    case 'keys':
      return { kind: 'keys', name: keySigns(step.keys) }
    case 'menu':
      return { kind: 'menu', name: step.menu }
    case 'window_scroll':
      return { kind: step.direction }
    case 'scroll':
      return { kind: step.direction === 'up' ? 'upIn' : 'downIn', name: step.label }
    case 'type':
      return { kind: step.label ? 'type' : 'write', name: step.label, text: step.text }
    case 'send':
      if (step.to && step.what !== 'form') return { kind: 'send', name: step.to }

      return { kind: 'submit', name: 'keys' in step ? keySigns(step.keys) : step.label }
    case 'yours':
      return { kind: 'yours' }
    case 'volume':
      return { kind: VOLUMES[step.change] }
    case 'click':
    case 'double_click':
    case 'right_click':
      return { kind: CLICKS[step.action], name: step.label }
  }
}

/** `short`: without the text to type, for the bar over other people's windows. */
export function stepWords(step: SavedStep, locale: Locale, short = false): string {
  const { kind, name = '', text = '' } = partsOf(step)

  return stepTemplates(locale)
    [kind].replace('{text}', () => (short ? '…' : text))
    .replace('{name}', () => name)
}

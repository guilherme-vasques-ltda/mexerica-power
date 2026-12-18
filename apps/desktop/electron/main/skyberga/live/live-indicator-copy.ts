// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { activeLocaleCode } from '../../i18n.ts'

export type Locale = ReturnType<typeof activeLocaleCode>

// The words of the menu bar item that shows Live is on the air, in every app locale. Kept here,
// with Skyberga, so the shared locale files stay as they come.
export type IndicatorWords = {
  live: string
  both: string
  mic: string
  screen: string
  meter: string
  stop: string
}

export const LIVE_INDICATOR_COPY: Record<Locale, IndicatorWords> = {
  en: {
    live: 'LIVE',
    both: 'Sending your microphone and screen to {provider}',
    mic: 'Sending your microphone to {provider}',
    screen: 'Sending your screen to {provider}',
    meter: '{time} · about {spent} of {cap}',
    stop: 'Stop Live',
  },
  'pt-BR': {
    live: 'AO VIVO',
    both: 'Enviando o seu microfone e a sua tela para o {provider}',
    mic: 'Enviando o seu microfone para o {provider}',
    screen: 'Enviando a sua tela para o {provider}',
    meter: '{time} · cerca de {spent} de {cap}',
    stop: 'Parar o Live',
  },
  es: {
    live: 'EN VIVO',
    both: 'Enviando tu micrófono y tu pantalla a {provider}',
    mic: 'Enviando tu micrófono a {provider}',
    screen: 'Enviando tu pantalla a {provider}',
    meter: '{time} · unos {spent} de {cap}',
    stop: 'Detener Live',
  },
  fr: {
    live: 'EN DIRECT',
    both: 'Envoi de votre micro et de votre écran à {provider}',
    mic: 'Envoi de votre micro à {provider}',
    screen: 'Envoi de votre écran à {provider}',
    meter: '{time} · environ {spent} sur {cap}',
    stop: 'Arrêter Live',
  },
  'zh-TW': {
    live: '直播中',
    both: '正在將你的麥克風和螢幕傳送給 {provider}',
    mic: '正在將你的麥克風傳送給 {provider}',
    screen: '正在將你的螢幕傳送給 {provider}',
    meter: '{time} · 約 {spent} / {cap}',
    stop: '停止 Live',
  },
  'zh-CN': {
    live: '直播中',
    both: '正在将你的麦克风和屏幕发送给 {provider}',
    mic: '正在将你的麦克风发送给 {provider}',
    screen: '正在将你的屏幕发送给 {provider}',
    meter: '{time} · 约 {spent} / {cap}',
    stop: '停止 Live',
  },
  ja: {
    live: 'ライブ',
    both: 'マイクと画面を {provider} に送信中',
    mic: 'マイクを {provider} に送信中',
    screen: '画面を {provider} に送信中',
    meter: '{time} · 約 {spent} / {cap}',
    stop: 'Live を停止',
  },
  ko: {
    live: '라이브',
    both: '마이크와 화면을 {provider}(으)로 보내는 중',
    mic: '마이크를 {provider}(으)로 보내는 중',
    screen: '화면을 {provider}(으)로 보내는 중',
    meter: '{time} · 약 {spent} / {cap}',
    stop: 'Live 중지',
  },
  th: {
    live: 'สด',
    both: 'กำลังส่งไมโครโฟนและหน้าจอของคุณไปยัง {provider}',
    mic: 'กำลังส่งไมโครโฟนของคุณไปยัง {provider}',
    screen: 'กำลังส่งหน้าจอของคุณไปยัง {provider}',
    meter: '{time} · ประมาณ {spent} จาก {cap}',
    stop: 'หยุด Live',
  },
  id: {
    live: 'LANGSUNG',
    both: 'Mengirim mikrofon dan layar Anda ke {provider}',
    mic: 'Mengirim mikrofon Anda ke {provider}',
    screen: 'Mengirim layar Anda ke {provider}',
    meter: '{time} · sekitar {spent} dari {cap}',
    stop: 'Hentikan Live',
  },
}

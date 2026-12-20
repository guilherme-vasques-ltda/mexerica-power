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
  'es-AR': {
    live: 'EN VIVO',
    both: 'Enviando tu micrófono y tu pantalla a {provider}',
    mic: 'Enviando tu micrófono a {provider}',
    screen: 'Enviando tu pantalla a {provider}',
    meter: '{time} · unos {spent} de {cap}',
    stop: 'Detener Live',
  },
  'pt-PT': {
    live: 'EM DIRETO',
    both: 'A enviar o seu microfone e o seu ecrã para {provider}',
    mic: 'A enviar o seu microfone para {provider}',
    screen: 'A enviar o seu ecrã para {provider}',
    meter: '{time} · cerca de {spent} de {cap}',
    stop: 'Parar o Live',
  },
  hi: {
    live: 'लाइव',
    both: 'आपका माइक्रोफ़ोन और स्क्रीन {provider} को भेजी जा रही है',
    mic: 'आपका माइक्रोफ़ोन {provider} को भेजा जा रहा है',
    screen: 'आपकी स्क्रीन {provider} को भेजी जा रही है',
    meter: '{time} · {cap} में से लगभग {spent}',
    stop: 'Live रोकें',
  },
  it: {
    live: 'LIVE',
    both: 'Invio di microfono e schermo a {provider}',
    mic: 'Invio del microfono a {provider}',
    screen: 'Invio dello schermo a {provider}',
    meter: '{time} · circa {spent} su {cap}',
    stop: 'Ferma Live',
  },
  bn: {
    live: 'লাইভ',
    both: 'আপনার মাইক্রোফোন ও স্ক্রিন {provider}-এ পাঠানো হচ্ছে',
    mic: 'আপনার মাইক্রোফোন {provider}-এ পাঠানো হচ্ছে',
    screen: 'আপনার স্ক্রিন {provider}-এ পাঠানো হচ্ছে',
    meter: '{time} · {cap}-এর মধ্যে প্রায় {spent}',
    stop: 'Live বন্ধ করুন',
  },
  ru: {
    live: 'В ЭФИРЕ',
    both: 'Отправка микрофона и экрана в {provider}',
    mic: 'Отправка микрофона в {provider}',
    screen: 'Отправка экрана в {provider}',
    meter: '{time} · около {spent} из {cap}',
    stop: 'Остановить Live',
  },
  ur: {
    live: 'لائیو',
    both: 'آپ کا مائیکروفون اور اسکرین {provider} کو بھیجی جا رہی ہے',
    mic: 'آپ کا مائیکروفون {provider} کو بھیجا جا رہا ہے',
    screen: 'آپ کی اسکرین {provider} کو بھیجی جا رہی ہے',
    meter: '{time} · {cap} میں سے تقریباً {spent}',
    stop: 'Live بند کریں',
  },
  gn: {
    live: 'OIKÓVA',
    both: 'Oñemondo ne mikrofóno ha pantálla {provider}-pe',
    mic: 'Oñemondo ne mikrofóno {provider}-pe',
    screen: 'Oñemondo ne pantálla {provider}-pe',
    meter: '{time} · {spent} rupi {cap}-gui',
    stop: 'Ejoko Live',
  },
  de: {
    live: 'LIVE',
    both: 'Mikrofon und Bildschirm werden an {provider} gesendet',
    mic: 'Mikrofon wird an {provider} gesendet',
    screen: 'Bildschirm wird an {provider} gesendet',
    meter: '{time} · etwa {spent} von {cap}',
    stop: 'Live beenden',
  },
  pl: {
    live: 'NA ŻYWO',
    both: 'Wysyłanie mikrofonu i ekranu do {provider}',
    mic: 'Wysyłanie mikrofonu do {provider}',
    screen: 'Wysyłanie ekranu do {provider}',
    meter: '{time} · około {spent} z {cap}',
    stop: 'Zatrzymaj Live',
  },
  uk: {
    live: 'НАЖИВО',
    both: 'Надсилання мікрофона й екрана до {provider}',
    mic: 'Надсилання мікрофона до {provider}',
    screen: 'Надсилання екрана до {provider}',
    meter: '{time} · близько {spent} із {cap}',
    stop: 'Зупинити Live',
  },
}

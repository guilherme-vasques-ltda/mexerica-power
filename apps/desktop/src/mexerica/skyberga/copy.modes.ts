// The names of the modes in every app locale, one name per mode, and the sentence that says them
// when one does not paste (English key). Brazilian Portuguese stays with the other texts.
import type { Locale } from '../../i18n/languages.ts'

export const MODE_NAME_KEYS = [
  'Show me',
  'Act',
  'Background',
  'In Background mode I do not paste into the app. Copy it, or switch to Act.',
] as const

type ModeNameKey = (typeof MODE_NAME_KEYS)[number]

export const MODE_LOCALES: Record<Exclude<Locale, 'en' | 'pt-BR'>, Record<ModeNameKey, string>> = {
  'zh-TW': {
    'Show me': '引導',
    Act: '執行',
    Background: '背景',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      '在背景模式下，我不會貼到應用程式裡。請複製內容，或切換到執行。',
  },
  'zh-CN': {
    'Show me': '指引',
    Act: '执行',
    Background: '后台',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      '在后台模式下，我不会粘贴到应用里。请复制内容，或切换到执行。',
  },
  ja: {
    'Show me': 'ガイド',
    Act: '実行',
    Background: 'バックグラウンド',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'バックグラウンドモードでは、アプリに貼り付けません。コピーするか、実行に切り替えてください。',
  },
  ko: {
    'Show me': '안내',
    Act: '실행',
    Background: '백그라운드',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      '백그라운드 모드에서는 앱에 붙여 넣지 않습니다. 복사하거나 실행으로 바꿔 주세요.',
  },
  th: {
    'Show me': 'แสดงให้ดู',
    Act: 'ลงมือทำ',
    Background: 'เบื้องหลัง',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'ในโหมดเบื้องหลัง ฉันจะไม่วางลงในแอป ให้คัดลอก หรือสลับเป็นลงมือทำ',
  },
  id: {
    'Show me': 'Tunjukkan',
    Act: 'Bertindak',
    Background: 'Latar belakang',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'Dalam mode Latar belakang, saya tidak menempel ke aplikasi. Salin, atau beralih ke Bertindak.',
  },
  es: {
    'Show me': 'Muéstrame',
    Act: 'Actuar',
    Background: 'Segundo plano',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'En Segundo plano no pego en la app. Cópialo o cambia a Actuar.',
  },
  'es-AR': {
    'Show me': 'Mostrame',
    Act: 'Actuar',
    Background: 'Segundo plano',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'En Segundo plano no pego en la app. Copialo o cambiá a Actuar.',
  },
  'pt-PT': {
    'Show me': 'Mostrar-me',
    Act: 'Agir',
    Background: 'Segundo plano',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'Em Segundo plano não colo na app. Copie ou mude para Agir.',
  },
  fr: {
    'Show me': 'Montrer',
    Act: 'Agir',
    Background: 'Arrière-plan',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'En mode Arrière-plan, je ne colle pas dans l’app. Copiez, ou passez en Agir.',
  },
  hi: {
    'Show me': 'दिखाएँ',
    Act: 'काम करें',
    Background: 'बैकग्राउंड',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'बैकग्राउंड मोड में मैं ऐप में पेस्ट नहीं करता। इसे कॉपी करें, या काम करें पर जाएँ।',
  },
  it: {
    'Show me': 'Mostrami',
    Act: 'Agisci',
    Background: 'In background',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'In background non incollo nell’app. Copialo, o passa ad Agisci.',
  },
  bn: {
    'Show me': 'আমাকে দেখান',
    Act: 'কাজ করুন',
    Background: 'ব্যাকগ্রাউন্ড',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'ব্যাকগ্রাউন্ড মোডে আমি অ্যাপে পেস্ট করি না। কপি করুন, বা কাজ করুন মোডে যান।',
  },
  ru: {
    'Show me': 'Покажи мне',
    Act: 'Действовать',
    Background: 'В фоне',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'В режиме «В фоне» я не вставляю в приложение. Скопируйте или переключитесь в режим «Действовать».',
  },
  ur: {
    'Show me': 'دکھائیں',
    Act: 'عمل کریں',
    Background: 'پس منظر',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'پس منظر موڈ میں میں ایپ میں پیسٹ نہیں کرتا۔ کاپی کریں، یا عمل کریں پر جائیں۔',
  },
  gn: {
    'Show me': 'Ehechauka',
    Act: 'Ejapo',
    Background: 'Segundo plano',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'Segundo plano módope namboja’ái app-pe. Ekopia, térã ehasa Ejapo-pe.',
  },
  de: {
    'Show me': 'Zeig mir',
    Act: 'Handeln',
    Background: 'Hintergrund',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'Im Modus Hintergrund füge ich nichts in die App ein. Kopiere es oder wechsle zu Handeln.',
  },
  pl: {
    'Show me': 'Pokaż mi',
    Act: 'Działaj',
    Background: 'W tle',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'W trybie W tle nie wklejam do aplikacji. Skopiuj albo przełącz na Działaj.',
  },
  uk: {
    'Show me': 'Покажи мені',
    Act: 'Діяти',
    Background: 'У фоні',
    'In Background mode I do not paste into the app. Copy it, or switch to Act.':
      'У режимі «У фоні» я не вставляю в застосунок. Скопіюйте або перемкніться в режим «Діяти».',
  },
}

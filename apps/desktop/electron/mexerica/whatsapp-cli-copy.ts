// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the CLI host prints when it updates WhatsApp on this computer, in the terminal's language.
import { matchLocale } from '../../src/i18n/languages.ts'

type Locale = NonNullable<ReturnType<typeof matchLocale>>

export type WhatsappNotice = 'updated' | 'ready' | 'failed'

const messages: Record<Locale, Record<WhatsappNotice, string>> = {
  en: {
    updated: 'WhatsApp on this computer was updated from {from} to {to}.',
    ready: 'WhatsApp {to} is ready on this computer. It starts the next time WhatsApp connects.',
    failed: 'Could not update WhatsApp on this computer. Version {from} keeps working.',
  },
  'pt-BR': {
    updated: 'O WhatsApp deste computador foi atualizado de {from} para {to}.',
    ready:
      'O WhatsApp {to} está pronto neste computador. Ele começa na próxima vez que o WhatsApp conectar.',
    failed:
      'Não foi possível atualizar o WhatsApp deste computador. A versão {from} continua funcionando.',
  },
  'pt-PT': {
    updated: 'O WhatsApp deste computador foi atualizado de {from} para {to}.',
    ready:
      'O WhatsApp {to} está pronto neste computador. Começa da próxima vez que o WhatsApp ligar.',
    failed:
      'Não foi possível atualizar o WhatsApp deste computador. A versão {from} continua a funcionar.',
  },
  es: {
    updated: 'WhatsApp se actualizó en este equipo de {from} a {to}.',
    ready:
      'WhatsApp {to} está listo en este equipo. Empieza la próxima vez que WhatsApp se conecte.',
    failed: 'No se pudo actualizar WhatsApp en este equipo. La versión {from} sigue funcionando.',
  },
  'es-AR': {
    updated: 'WhatsApp se actualizó en esta computadora de {from} a {to}.',
    ready:
      'WhatsApp {to} está listo en esta computadora. Empieza la próxima vez que WhatsApp se conecte.',
    failed:
      'No se pudo actualizar WhatsApp en esta computadora. La versión {from} sigue funcionando.',
  },
  fr: {
    updated: 'WhatsApp a été mis à jour sur cet ordinateur, de {from} à {to}.',
    ready:
      'WhatsApp {to} est prêt sur cet ordinateur. Il démarrera à la prochaine connexion de WhatsApp.',
    failed:
      'Impossible de mettre à jour WhatsApp sur cet ordinateur. La version {from} continue de fonctionner.',
  },
  id: {
    updated: 'WhatsApp di komputer ini telah diperbarui dari {from} ke {to}.',
    ready:
      'WhatsApp {to} sudah siap di komputer ini. Versi ini mulai dipakai saat WhatsApp tersambung lagi.',
    failed: 'WhatsApp di komputer ini tidak dapat diperbarui. Versi {from} tetap berfungsi.',
  },
  ja: {
    updated: 'このコンピューターの WhatsApp を {from} から {to} に更新しました。',
    ready: 'WhatsApp {to} の準備ができました。次に WhatsApp が接続するときから使われます。',
    failed:
      'このコンピューターの WhatsApp を更新できませんでした。バージョン {from} は引き続き動作します。',
  },
  ko: {
    updated: '이 컴퓨터의 WhatsApp을 {from}에서 {to}(으)로 업데이트했습니다.',
    ready:
      '이 컴퓨터에 WhatsApp {to}이(가) 준비되었습니다. 다음에 WhatsApp이 연결될 때 시작됩니다.',
    failed: '이 컴퓨터의 WhatsApp을 업데이트하지 못했습니다. 버전 {from}은(는) 계속 작동합니다.',
  },
  th: {
    updated: 'อัปเดต WhatsApp ในคอมพิวเตอร์เครื่องนี้จาก {from} เป็น {to} แล้ว',
    ready:
      'WhatsApp {to} พร้อมใช้ในคอมพิวเตอร์เครื่องนี้แล้ว และจะเริ่มใช้เมื่อ WhatsApp เชื่อมต่อครั้งถัดไป',
    failed: 'อัปเดต WhatsApp ในคอมพิวเตอร์เครื่องนี้ไม่ได้ เวอร์ชัน {from} ยังใช้งานได้ต่อไป',
  },
  'zh-CN': {
    updated: '此电脑上的 WhatsApp 已从 {from} 更新到 {to}。',
    ready: 'WhatsApp {to} 已在此电脑上准备就绪，将在 WhatsApp 下次连接时启用。',
    failed: '无法更新此电脑上的 WhatsApp。版本 {from} 会继续正常工作。',
  },
  'zh-TW': {
    updated: '這部電腦上的 WhatsApp 已從 {from} 更新至 {to}。',
    ready: 'WhatsApp {to} 已在這部電腦上準備就緒，將在 WhatsApp 下次連線時啟用。',
    failed: '無法更新這部電腦上的 WhatsApp。版本 {from} 會繼續正常運作。',
  },
  hi: {
    updated: 'इस कंप्यूटर पर WhatsApp को {from} से {to} में अपडेट कर दिया गया है।',
    ready: 'इस कंप्यूटर पर WhatsApp {to} तैयार है। अगली बार WhatsApp कनेक्ट होने पर यह शुरू होगा।',
    failed: 'इस कंप्यूटर पर WhatsApp अपडेट नहीं हो सका। वर्शन {from} काम करता रहेगा।',
  },
  it: {
    updated: 'WhatsApp su questo computer è stato aggiornato da {from} a {to}.',
    ready:
      'WhatsApp {to} è pronto su questo computer. Si avvierà alla prossima connessione di WhatsApp.',
    failed:
      'Impossibile aggiornare WhatsApp su questo computer. La versione {from} continua a funzionare.',
  },
  bn: {
    updated: 'এই কম্পিউটারে WhatsApp {from} থেকে {to} সংস্করণে আপডেট করা হয়েছে।',
    ready: 'এই কম্পিউটারে WhatsApp {to} প্রস্তুত। পরের বার WhatsApp সংযুক্ত হলে এটি চালু হবে।',
    failed: 'এই কম্পিউটারে WhatsApp আপডেট করা যায়নি। সংস্করণ {from} কাজ করতে থাকবে।',
  },
  ru: {
    updated: 'WhatsApp на этом компьютере обновлён с версии {from} до {to}.',
    ready:
      'WhatsApp {to} готов на этом компьютере. Он запустится при следующем подключении WhatsApp.',
    failed: 'Не удалось обновить WhatsApp на этом компьютере. Версия {from} продолжает работать.',
  },
  ur: {
    updated: 'اس کمپیوٹر پر WhatsApp کو {from} سے {to} میں اپ ڈیٹ کر دیا گیا ہے۔',
    ready: 'اس کمپیوٹر پر WhatsApp {to} تیار ہے۔ اگلی بار WhatsApp کنیکٹ ہونے پر یہ شروع ہوگا۔',
    failed: 'اس کمپیوٹر پر WhatsApp اپ ڈیٹ نہیں ہو سکا۔ ورژن {from} کام کرتا رہے گا۔',
  },
  gn: {
    updated: 'WhatsApp ko komputadórape oñembopyahu {from} guive {to} peve.',
    ready: 'WhatsApp {to} oĩma ko komputadórape. Oñepyrũta WhatsApp oikévo jey.',
    failed: 'Ndaikatúi oñembopyahu WhatsApp ko komputadórape. Versión {from} omba’apo gueteri.',
  },
  de: {
    updated: 'WhatsApp wurde auf diesem Computer von {from} auf {to} aktualisiert.',
    ready:
      'WhatsApp {to} ist auf diesem Computer bereit. Es startet, wenn WhatsApp sich das nächste Mal verbindet.',
    failed:
      'WhatsApp konnte auf diesem Computer nicht aktualisiert werden. Version {from} funktioniert weiter.',
  },
  pl: {
    updated: 'WhatsApp na tym komputerze zaktualizowano z wersji {from} do {to}.',
    ready:
      'WhatsApp {to} jest gotowy na tym komputerze. Uruchomi się przy następnym połączeniu WhatsApp.',
    failed: 'Nie udało się zaktualizować WhatsApp na tym komputerze. Wersja {from} nadal działa.',
  },
  uk: {
    updated: 'WhatsApp на цьому комп’ютері оновлено з версії {from} до {to}.',
    ready:
      'WhatsApp {to} готовий на цьому комп’ютері. Він запуститься під час наступного підключення WhatsApp.',
    failed: 'Не вдалося оновити WhatsApp на цьому комп’ютері. Версія {from} продовжує працювати.',
  },
}

export function whatsappNotice(
  notice: WhatsappNotice,
  versions: { from: string; to?: string },
  env: NodeJS.ProcessEnv = process.env,
): string {
  const { LC_ALL, LC_MESSAGES, LANG } = env
  const tag = (LC_ALL || LC_MESSAGES || LANG || '').split(/[.@]/u)[0] ?? ''

  return messages[matchLocale(tag.replaceAll('_', '-')) ?? 'en'][notice]
    .replace('{from}', versions.from)
    .replace('{to}', versions.to ?? '')
}

// The one line of the card: where it goes and where the address came from.
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { ReadFrom } from './store'

const LINES: Record<SupportedLanguage, Record<ReadFrom, string>> = {
  en: {
    mail: 'Send to {to}, an address the Agent found in an e-mail and you did not write',
    page: 'Send to {to}, an address the Agent found on a web page and you did not write',
    service:
      'Send to {to}, an address the Agent found in a connected service and you did not write',
  },
  'pt-BR': {
    mail: 'Enviar para {to}, endereço que o Agente achou em um e-mail e você não escreveu',
    page: 'Enviar para {to}, endereço que o Agente achou em uma página da internet e você não escreveu',
    service:
      'Enviar para {to}, endereço que o Agente achou em um serviço conectado e você não escreveu',
  },
  'pt-PT': {
    mail: 'Enviar para {to}, endereço que o Agente encontrou num e-mail e que não escreveu',
    page: 'Enviar para {to}, endereço que o Agente encontrou numa página da Internet e que não escreveu',
    service:
      'Enviar para {to}, endereço que o Agente encontrou num serviço ligado e que não escreveu',
  },
  es: {
    mail: 'Enviar a {to}, una dirección que el Agente encontró en un correo y que tú no escribiste',
    page: 'Enviar a {to}, una dirección que el Agente encontró en una página web y que tú no escribiste',
    service:
      'Enviar a {to}, una dirección que el Agente encontró en un servicio conectado y que tú no escribiste',
  },
  'es-AR': {
    mail: 'Enviar a {to}, una dirección que el Agente encontró en un correo y que vos no escribiste',
    page: 'Enviar a {to}, una dirección que el Agente encontró en una página web y que vos no escribiste',
    service:
      'Enviar a {to}, una dirección que el Agente encontró en un servicio conectado y que vos no escribiste',
  },
  fr: {
    mail: 'Envoyer à {to}, une adresse que l’Agent a trouvée dans un e-mail et que vous n’avez pas écrite',
    page: 'Envoyer à {to}, une adresse que l’Agent a trouvée sur une page web et que vous n’avez pas écrite',
    service:
      'Envoyer à {to}, une adresse que l’Agent a trouvée dans un service connecté et que vous n’avez pas écrite',
  },
  it: {
    mail: 'Inviare a {to}, un indirizzo che l’Agente ha trovato in un’e-mail e che tu non hai scritto',
    page: 'Inviare a {to}, un indirizzo che l’Agente ha trovato in una pagina web e che tu non hai scritto',
    service:
      'Inviare a {to}, un indirizzo che l’Agente ha trovato in un servizio collegato e che tu non hai scritto',
  },
  de: {
    mail: 'An {to} senden, eine Adresse, die der Agent in einer E-Mail gefunden hat und die nicht von dir stammt',
    page: 'An {to} senden, eine Adresse, die der Agent auf einer Webseite gefunden hat und die nicht von dir stammt',
    service:
      'An {to} senden, eine Adresse, die der Agent in einem verbundenen Dienst gefunden hat und die nicht von dir stammt',
  },
  pl: {
    mail: 'Wysłać na {to}, adres znaleziony przez Agenta w e-mailu, a nie podany przez Ciebie',
    page: 'Wysłać na {to}, adres znaleziony przez Agenta na stronie internetowej, a nie podany przez Ciebie',
    service:
      'Wysłać na {to}, adres znaleziony przez Agenta w połączonej usłudze, a nie podany przez Ciebie',
  },
  ru: {
    mail: 'Отправить на {to}: этот адрес Агент нашёл в письме, вы его не писали',
    page: 'Отправить на {to}: этот адрес Агент нашёл на веб-странице, вы его не писали',
    service: 'Отправить на {to}: этот адрес Агент нашёл в подключённом сервисе, вы его не писали',
  },
  uk: {
    mail: 'Надіслати на {to}: цю адресу Агент знайшов у листі, ви її не писали',
    page: 'Надіслати на {to}: цю адресу Агент знайшов на вебсторінці, ви її не писали',
    service: 'Надіслати на {to}: цю адресу Агент знайшов у підключеному сервісі, ви її не писали',
  },
  hi: {
    mail: '{to} पर भेजें: यह पता एजेंट को एक ईमेल में मिला, आपने नहीं लिखा',
    page: '{to} पर भेजें: यह पता एजेंट को एक वेब पेज पर मिला, आपने नहीं लिखा',
    service: '{to} पर भेजें: यह पता एजेंट को एक जुड़ी हुई सेवा में मिला, आपने नहीं लिखा',
  },
  bn: {
    mail: '{to}-এ পাঠান: এই ঠিকানা এজেন্ট একটি ইমেইলে পেয়েছে, আপনি লেখেননি',
    page: '{to}-এ পাঠান: এই ঠিকানা এজেন্ট একটি ওয়েব পৃষ্ঠায় পেয়েছে, আপনি লেখেননি',
    service: '{to}-এ পাঠান: এই ঠিকানা এজেন্ট একটি সংযুক্ত পরিষেবায় পেয়েছে, আপনি লেখেননি',
  },
  ur: {
    mail: '{to} پر بھیجیں: یہ پتہ ایجنٹ کو ایک ای میل میں ملا، آپ نے نہیں لکھا',
    page: '{to} پر بھیجیں: یہ پتہ ایجنٹ کو ایک ویب صفحے پر ملا، آپ نے نہیں لکھا',
    service: '{to} پر بھیجیں: یہ پتہ ایجنٹ کو ایک منسلک سروس میں ملا، آپ نے نہیں لکھا',
  },
  gn: {
    mail: 'Emondo {to}-pe: Agente ojuhu ko dirección peteĩ correo-pe, nde nderehaíri',
    page: 'Emondo {to}-pe: Agente ojuhu ko dirección peteĩ página web-pe, nde nderehaíri',
    service:
      'Emondo {to}-pe: Agente ojuhu ko dirección peteĩ servicio oñembojoajúvape, nde nderehaíri',
  },
  id: {
    mail: 'Kirim ke {to}, alamat yang ditemukan Agen di sebuah email dan tidak Anda tulis',
    page: 'Kirim ke {to}, alamat yang ditemukan Agen di sebuah halaman web dan tidak Anda tulis',
    service: 'Kirim ke {to}, alamat yang ditemukan Agen di layanan terhubung dan tidak Anda tulis',
  },
  ja: {
    mail: '{to} に送信: エージェントがメールで見つけた宛先で、あなたが書いたものではありません',
    page: '{to} に送信: エージェントがウェブページで見つけた宛先で、あなたが書いたものではありません',
    service:
      '{to} に送信: エージェントが接続済みサービスで見つけた宛先で、あなたが書いたものではありません',
  },
  ko: {
    mail: '{to}(으)로 보내기: 에이전트가 이메일에서 찾은 주소이며 직접 쓰신 주소가 아닙니다',
    page: '{to}(으)로 보내기: 에이전트가 웹페이지에서 찾은 주소이며 직접 쓰신 주소가 아닙니다',
    service:
      '{to}(으)로 보내기: 에이전트가 연결된 서비스에서 찾은 주소이며 직접 쓰신 주소가 아닙니다',
  },
  th: {
    mail: 'ส่งไปที่ {to} ซึ่งเป็นที่อยู่ที่เอเจนต์พบในอีเมลและคุณไม่ได้เขียนเอง',
    page: 'ส่งไปที่ {to} ซึ่งเป็นที่อยู่ที่เอเจนต์พบในหน้าเว็บและคุณไม่ได้เขียนเอง',
    service: 'ส่งไปที่ {to} ซึ่งเป็นที่อยู่ที่เอเจนต์พบในบริการที่เชื่อมต่อและคุณไม่ได้เขียนเอง',
  },
  'zh-Hans': {
    mail: '发送到 {to}：这个地址是智能体在一封邮件中找到的，不是你写的',
    page: '发送到 {to}：这个地址是智能体在一个网页上找到的，不是你写的',
    service: '发送到 {to}：这个地址是智能体在已连接的服务中找到的，不是你写的',
  },
  'zh-Hant': {
    mail: '傳送到 {to}：這個地址是智慧體在一封郵件中找到的，不是你寫的',
    page: '傳送到 {to}：這個地址是智慧體在一個網頁上找到的，不是你寫的',
    service: '傳送到 {to}：這個地址是智慧體在已連接的服務中找到的，不是你寫的',
  },
}

/** The card's button says "once", and once is enough for this address. */
const ENOUGH: Record<SupportedLanguage, string> = {
  en: 'Approving it once is enough.',
  'pt-BR': 'Basta aprovar uma vez.',
  'pt-PT': 'Basta aprovar uma vez.',
  es: 'Basta con aprobarla una vez.',
  'es-AR': 'Alcanza con aprobarla una vez.',
  fr: 'Il suffit de l’approuver une fois.',
  it: 'Basta approvarlo una volta.',
  de: 'Einmal genehmigen genügt.',
  pl: 'Wystarczy zatwierdzić raz.',
  ru: 'Достаточно одобрить один раз.',
  uk: 'Достатньо схвалити один раз.',
  hi: 'एक बार मंज़ूरी देना काफ़ी है।',
  bn: 'একবার অনুমোদন করাই যথেষ্ট।',
  ur: 'ایک بار منظوری دینا کافی ہے۔',
  gn: 'Peteĩ jey remoneĩramo oĩma.',
  id: 'Cukup setujui sekali.',
  ja: '承認は一度だけで済みます。',
  ko: '한 번만 승인하면 됩니다.',
  th: 'อนุมัติเพียงครั้งเดียวก็พอ',
  'zh-Hans': '批准一次即可。',
  'zh-Hant': '核准一次即可。',
}

export function cardLine(language: SupportedLanguage, from: ReadFrom, to: string): string {
  const line = LINES[language][from].replace('{to}', () => to)

  return `${line}${/^(?:ja|zh)/u.test(language) ? '。' : '. '}${ENOUGH[language]}`
}

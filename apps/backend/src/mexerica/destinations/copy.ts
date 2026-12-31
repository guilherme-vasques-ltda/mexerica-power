// What the card asks: where it goes, where the address came from and what a yes means.
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { Handing } from './handing'
import type { ReadFrom } from './store'

const ASK: Record<SupportedLanguage, Record<Handing, string>> = {
  en: {
    send: 'Send to {to}?',
    share: 'Share with {to}?',
    pay: 'Pay {to}?',
    forward: 'Always forward your e-mails to {to}?',
  },
  'pt-BR': {
    send: 'Enviar para {to}?',
    share: 'Compartilhar com {to}?',
    pay: 'Pagar para {to}?',
    forward: 'Encaminhar sempre seus e-mails para {to}?',
  },
  'pt-PT': {
    send: 'Enviar para {to}?',
    share: 'Partilhar com {to}?',
    pay: 'Pagar a {to}?',
    forward: 'Reencaminhar sempre os seus e-mails para {to}?',
  },
  es: {
    send: '¿Enviar a {to}?',
    share: '¿Compartir con {to}?',
    pay: '¿Pagar a {to}?',
    forward: '¿Reenviar siempre tus correos a {to}?',
  },
  'es-AR': {
    send: '¿Enviar a {to}?',
    share: '¿Compartir con {to}?',
    pay: '¿Pagarle a {to}?',
    forward: '¿Reenviar siempre tus correos a {to}?',
  },
  fr: {
    send: 'Envoyer à {to} ?',
    share: 'Partager avec {to} ?',
    pay: 'Payer {to} ?',
    forward: 'Transférer toujours vos e-mails à {to} ?',
  },
  it: {
    send: 'Inviare a {to}?',
    share: 'Condividere con {to}?',
    pay: 'Pagare {to}?',
    forward: 'Inoltrare sempre le tue e-mail a {to}?',
  },
  de: {
    send: 'An {to} senden?',
    share: 'Mit {to} teilen?',
    pay: 'An {to} zahlen?',
    forward: 'Deine E-Mails immer an {to} weiterleiten?',
  },
  pl: {
    send: 'Wysłać do {to}?',
    share: 'Udostępnić {to}?',
    pay: 'Zapłacić {to}?',
    forward: 'Zawsze przekazywać Twoje e-maile do {to}?',
  },
  ru: {
    send: 'Отправить на {to}?',
    share: 'Поделиться с {to}?',
    pay: 'Заплатить {to}?',
    forward: 'Всегда пересылать ваши письма на {to}?',
  },
  uk: {
    send: 'Надіслати на {to}?',
    share: 'Поділитися з {to}?',
    pay: 'Заплатити {to}?',
    forward: 'Завжди пересилати ваші листи на {to}?',
  },
  hi: {
    send: '{to} को भेजें?',
    share: '{to} के साथ साझा करें?',
    pay: '{to} को भुगतान करें?',
    forward: 'आपके ईमेल हमेशा {to} को आगे भेजें?',
  },
  bn: {
    send: '{to}-কে পাঠাবেন?',
    share: '{to}-এর সঙ্গে শেয়ার করবেন?',
    pay: '{to}-কে পেমেন্ট করবেন?',
    forward: 'আপনার ইমেইল সব সময় {to}-কে ফরোয়ার্ড করবেন?',
  },
  ur: {
    send: '{to} کو بھیجیں؟',
    share: '{to} کے ساتھ شیئر کریں؟',
    pay: '{to} کو ادائیگی کریں؟',
    forward: 'آپ کی ای میلز ہمیشہ {to} کو فارورڈ کریں؟',
  },
  gn: {
    send: '¿Emondo {to}-pe?',
    share: '¿Emoherakuã {to} ndive?',
    pay: '¿Ehepyme’ẽ {to}-pe?',
    forward: '¿Emondo jepi ne correo-kuéra {to}-pe?',
  },
  id: {
    send: 'Kirim ke {to}?',
    share: 'Bagikan dengan {to}?',
    pay: 'Bayar ke {to}?',
    forward: 'Selalu teruskan email Anda ke {to}?',
  },
  ja: {
    send: '{to} に送信しますか？',
    share: '{to} と共有しますか？',
    pay: '{to} に支払いますか？',
    forward: 'あなたのメールを常に {to} に転送しますか？',
  },
  ko: {
    send: '{to}(으)로 보낼까요?',
    share: '{to}와(과) 공유할까요?',
    pay: '{to}에 결제할까요?',
    forward: '내 이메일을 항상 {to}(으)로 전달할까요?',
  },
  th: {
    send: 'ส่งไปที่ {to} ไหม',
    share: 'แชร์กับ {to} ไหม',
    pay: 'จ่ายให้ {to} ไหม',
    forward: 'ส่งต่ออีเมลของคุณไปที่ {to} เสมอไหม',
  },
  'zh-Hans': {
    send: '发送到 {to}？',
    share: '与 {to} 共享？',
    pay: '付款给 {to}？',
    forward: '始终将你的邮件转发到 {to}？',
  },
  'zh-Hant': {
    send: '傳送到 {to}？',
    share: '與 {to} 共用？',
    pay: '付款給 {to}？',
    forward: '一律將你的郵件轉寄到 {to}？',
  },
}

const CAME: Record<SupportedLanguage, Record<ReadFrom, string>> = {
  en: {
    mail: 'This address came from an e-mail, not from you.',
    page: 'This address came from a web page, not from you.',
    file: 'This address came from a file, not from you.',
    service: 'This address came from a connected service, not from you.',
  },
  'pt-BR': {
    mail: 'Este endereço veio de um e-mail, não de você.',
    page: 'Este endereço veio de uma página da internet, não de você.',
    file: 'Este endereço veio de um arquivo, não de você.',
    service: 'Este endereço veio de um serviço conectado, não de você.',
  },
  'pt-PT': {
    mail: 'Este endereço veio de um e-mail, não de si.',
    page: 'Este endereço veio de uma página da Internet, não de si.',
    file: 'Este endereço veio de um ficheiro, não de si.',
    service: 'Este endereço veio de um serviço ligado, não de si.',
  },
  es: {
    mail: 'Esta dirección vino de un correo, no de ti.',
    page: 'Esta dirección vino de una página web, no de ti.',
    file: 'Esta dirección vino de un archivo, no de ti.',
    service: 'Esta dirección vino de un servicio conectado, no de ti.',
  },
  'es-AR': {
    mail: 'Esta dirección vino de un correo, no de vos.',
    page: 'Esta dirección vino de una página web, no de vos.',
    file: 'Esta dirección vino de un archivo, no de vos.',
    service: 'Esta dirección vino de un servicio conectado, no de vos.',
  },
  fr: {
    mail: 'Cette adresse vient d’un e-mail, pas de vous.',
    page: 'Cette adresse vient d’une page web, pas de vous.',
    file: 'Cette adresse vient d’un fichier, pas de vous.',
    service: 'Cette adresse vient d’un service connecté, pas de vous.',
  },
  it: {
    mail: 'Questo indirizzo viene da un’e-mail, non da te.',
    page: 'Questo indirizzo viene da una pagina web, non da te.',
    file: 'Questo indirizzo viene da un file, non da te.',
    service: 'Questo indirizzo viene da un servizio collegato, non da te.',
  },
  de: {
    mail: 'Diese Adresse stammt aus einer E-Mail, nicht von dir.',
    page: 'Diese Adresse stammt von einer Webseite, nicht von dir.',
    file: 'Diese Adresse stammt aus einer Datei, nicht von dir.',
    service: 'Diese Adresse stammt aus einem verbundenen Dienst, nicht von dir.',
  },
  pl: {
    mail: 'Ten adres pochodzi z e-maila, nie od Ciebie.',
    page: 'Ten adres pochodzi ze strony internetowej, nie od Ciebie.',
    file: 'Ten adres pochodzi z pliku, nie od Ciebie.',
    service: 'Ten adres pochodzi z połączonej usługi, nie od Ciebie.',
  },
  ru: {
    mail: 'Этот адрес взят из письма, а не от вас.',
    page: 'Этот адрес взят с веб-страницы, а не от вас.',
    file: 'Этот адрес взят из файла, а не от вас.',
    service: 'Этот адрес взят из подключённого сервиса, а не от вас.',
  },
  uk: {
    mail: 'Ця адреса взята з листа, а не від вас.',
    page: 'Ця адреса взята з вебсторінки, а не від вас.',
    file: 'Ця адреса взята з файлу, а не від вас.',
    service: 'Ця адреса взята з підключеного сервісу, а не від вас.',
  },
  hi: {
    mail: 'यह पता एक ईमेल से आया है, आपसे नहीं।',
    page: 'यह पता एक वेब पेज से आया है, आपसे नहीं।',
    file: 'यह पता एक फ़ाइल से आया है, आपसे नहीं।',
    service: 'यह पता एक जुड़ी हुई सेवा से आया है, आपसे नहीं।',
  },
  bn: {
    mail: 'এই ঠিকানা একটি ইমেইল থেকে এসেছে, আপনার কাছ থেকে নয়।',
    page: 'এই ঠিকানা একটি ওয়েব পৃষ্ঠা থেকে এসেছে, আপনার কাছ থেকে নয়।',
    file: 'এই ঠিকানা একটি ফাইল থেকে এসেছে, আপনার কাছ থেকে নয়।',
    service: 'এই ঠিকানা একটি সংযুক্ত পরিষেবা থেকে এসেছে, আপনার কাছ থেকে নয়।',
  },
  ur: {
    mail: 'یہ پتہ ایک ای میل سے آیا ہے، آپ سے نہیں۔',
    page: 'یہ پتہ ایک ویب صفحے سے آیا ہے، آپ سے نہیں۔',
    file: 'یہ پتہ ایک فائل سے آیا ہے، آپ سے نہیں۔',
    service: 'یہ پتہ ایک منسلک سروس سے آیا ہے، آپ سے نہیں۔',
  },
  gn: {
    mail: 'Ko dirección ou peteĩ correo-gui, ndaha’éi ndehegui.',
    page: 'Ko dirección ou peteĩ página web-gui, ndaha’éi ndehegui.',
    file: 'Ko dirección ou peteĩ archivo-gui, ndaha’éi ndehegui.',
    service: 'Ko dirección ou peteĩ servicio oñembojoajúvagui, ndaha’éi ndehegui.',
  },
  id: {
    mail: 'Alamat ini berasal dari sebuah email, bukan dari Anda.',
    page: 'Alamat ini berasal dari sebuah halaman web, bukan dari Anda.',
    file: 'Alamat ini berasal dari sebuah file, bukan dari Anda.',
    service: 'Alamat ini berasal dari layanan terhubung, bukan dari Anda.',
  },
  ja: {
    mail: 'この宛先はメールにあったもので、あなたが伝えたものではありません。',
    page: 'この宛先はウェブページにあったもので、あなたが伝えたものではありません。',
    file: 'この宛先はファイルにあったもので、あなたが伝えたものではありません。',
    service: 'この宛先は接続済みサービスにあったもので、あなたが伝えたものではありません。',
  },
  ko: {
    mail: '이 주소는 이메일에서 나온 것이며 직접 알려 주신 것이 아닙니다.',
    page: '이 주소는 웹페이지에서 나온 것이며 직접 알려 주신 것이 아닙니다.',
    file: '이 주소는 파일에서 나온 것이며 직접 알려 주신 것이 아닙니다.',
    service: '이 주소는 연결된 서비스에서 나온 것이며 직접 알려 주신 것이 아닙니다.',
  },
  th: {
    mail: 'ที่อยู่นี้มาจากอีเมล ไม่ใช่จากคุณ',
    page: 'ที่อยู่นี้มาจากหน้าเว็บ ไม่ใช่จากคุณ',
    file: 'ที่อยู่นี้มาจากไฟล์ ไม่ใช่จากคุณ',
    service: 'ที่อยู่นี้มาจากบริการที่เชื่อมต่อ ไม่ใช่จากคุณ',
  },
  'zh-Hans': {
    mail: '这个地址来自一封邮件，不是你提供的。',
    page: '这个地址来自一个网页，不是你提供的。',
    file: '这个地址来自一个文件，不是你提供的。',
    service: '这个地址来自已连接的服务，不是你提供的。',
  },
  'zh-Hant': {
    mail: '這個地址來自一封郵件，不是你提供的。',
    page: '這個地址來自一個網頁，不是你提供的。',
    file: '這個地址來自一個檔案，不是你提供的。',
    service: '這個地址來自已連接的服務，不是你提供的。',
  },
}

const AFTER: Record<SupportedLanguage, Record<Handing, string>> = {
  en: {
    send: 'If you approve, the Agent will not ask again to send to it.',
    share: 'If you approve, the Agent will not ask again to share with it.',
    pay: 'If you approve, the Agent will not ask again to pay it.',
    forward: 'If you approve, the Agent will not ask again to forward to it.',
  },
  'pt-BR': {
    send: 'Se aprovar, o Agente não pergunta de novo para enviar a ele.',
    share: 'Se aprovar, o Agente não pergunta de novo para compartilhar com ele.',
    pay: 'Se aprovar, o Agente não pergunta de novo para pagar a ele.',
    forward: 'Se aprovar, o Agente não pergunta de novo para encaminhar a ele.',
  },
  'pt-PT': {
    send: 'Se aprovar, o Agente não volta a perguntar para enviar para ele.',
    share: 'Se aprovar, o Agente não volta a perguntar para partilhar com ele.',
    pay: 'Se aprovar, o Agente não volta a perguntar para lhe pagar.',
    forward: 'Se aprovar, o Agente não volta a perguntar para reencaminhar para ele.',
  },
  es: {
    send: 'Si la apruebas, el Agente no volverá a preguntar para enviar a ella.',
    share: 'Si la apruebas, el Agente no volverá a preguntar para compartir con ella.',
    pay: 'Si la apruebas, el Agente no volverá a preguntar para pagar a ella.',
    forward: 'Si la apruebas, el Agente no volverá a preguntar para reenviar a ella.',
  },
  'es-AR': {
    send: 'Si la aprobás, el Agente no vuelve a preguntar para enviar a ella.',
    share: 'Si la aprobás, el Agente no vuelve a preguntar para compartir con ella.',
    pay: 'Si la aprobás, el Agente no vuelve a preguntar para pagar a ella.',
    forward: 'Si la aprobás, el Agente no vuelve a preguntar para reenviar a ella.',
  },
  fr: {
    send: 'Si vous approuvez, l’Agent ne redemandera plus pour y envoyer quelque chose.',
    share: 'Si vous approuvez, l’Agent ne redemandera plus pour partager avec elle.',
    pay: 'Si vous approuvez, l’Agent ne redemandera plus pour la payer.',
    forward: 'Si vous approuvez, l’Agent ne redemandera plus pour y transférer vos e-mails.',
  },
  it: {
    send: 'Se approvi, l’Agente non lo chiederà più per inviare a questo indirizzo.',
    share: 'Se approvi, l’Agente non lo chiederà più per condividere con questo indirizzo.',
    pay: 'Se approvi, l’Agente non lo chiederà più per pagare questo indirizzo.',
    forward: 'Se approvi, l’Agente non lo chiederà più per inoltrare a questo indirizzo.',
  },
  de: {
    send: 'Wenn du zustimmst, fragt der Agent nicht mehr nach, bevor er an sie sendet.',
    share: 'Wenn du zustimmst, fragt der Agent nicht mehr nach, bevor er mit ihr teilt.',
    pay: 'Wenn du zustimmst, fragt der Agent nicht mehr nach, bevor er an sie zahlt.',
    forward: 'Wenn du zustimmst, fragt der Agent nicht mehr nach, bevor er an sie weiterleitet.',
  },
  pl: {
    send: 'Jeśli zatwierdzisz, Agent nie zapyta ponownie przed wysłaniem na ten adres.',
    share: 'Jeśli zatwierdzisz, Agent nie zapyta ponownie przed udostępnieniem temu adresowi.',
    pay: 'Jeśli zatwierdzisz, Agent nie zapyta ponownie przed płatnością na ten adres.',
    forward: 'Jeśli zatwierdzisz, Agent nie zapyta ponownie przed przekazywaniem na ten adres.',
  },
  ru: {
    send: 'Если вы одобрите, Агент больше не будет спрашивать, чтобы отправить на него.',
    share: 'Если вы одобрите, Агент больше не будет спрашивать, чтобы поделиться с ним.',
    pay: 'Если вы одобрите, Агент больше не будет спрашивать, чтобы заплатить ему.',
    forward: 'Если вы одобрите, Агент больше не будет спрашивать, чтобы пересылать на него.',
  },
  uk: {
    send: 'Якщо ви схвалите, Агент більше не питатиме, щоб надіслати на неї.',
    share: 'Якщо ви схвалите, Агент більше не питатиме, щоб поділитися з нею.',
    pay: 'Якщо ви схвалите, Агент більше не питатиме, щоб заплатити їй.',
    forward: 'Якщо ви схвалите, Агент більше не питатиме, щоб пересилати на неї.',
  },
  hi: {
    send: 'मंज़ूरी देने पर एजेंट इस पते पर भेजने के लिए दोबारा नहीं पूछेगा।',
    share: 'मंज़ूरी देने पर एजेंट इस पते के साथ साझा करने के लिए दोबारा नहीं पूछेगा।',
    pay: 'मंज़ूरी देने पर एजेंट इस पते को भुगतान करने के लिए दोबारा नहीं पूछेगा।',
    forward: 'मंज़ूरी देने पर एजेंट इस पते पर आगे भेजने के लिए दोबारा नहीं पूछेगा।',
  },
  bn: {
    send: 'অনুমোদন দিলে এজেন্ট এই ঠিকানায় পাঠাতে আর জিজ্ঞাসা করবে না।',
    share: 'অনুমোদন দিলে এজেন্ট এই ঠিকানার সঙ্গে শেয়ার করতে আর জিজ্ঞাসা করবে না।',
    pay: 'অনুমোদন দিলে এজেন্ট এই ঠিকানায় পেমেন্ট করতে আর জিজ্ঞাসা করবে না।',
    forward: 'অনুমোদন দিলে এজেন্ট এই ঠিকানায় ফরোয়ার্ড করতে আর জিজ্ঞাসা করবে না।',
  },
  ur: {
    send: 'منظوری دینے پر ایجنٹ اس پتے پر بھیجنے کے لیے دوبارہ نہیں پوچھے گا۔',
    share: 'منظوری دینے پر ایجنٹ اس پتے کے ساتھ شیئر کرنے کے لیے دوبارہ نہیں پوچھے گا۔',
    pay: 'منظوری دینے پر ایجنٹ اس پتے کو ادائیگی کرنے کے لیے دوبارہ نہیں پوچھے گا۔',
    forward: 'منظوری دینے پر ایجنٹ اس پتے پر فارورڈ کرنے کے لیے دوبارہ نہیں پوچھے گا۔',
  },
  gn: {
    send: 'Remoneĩramo, Agente noporanduvéima omondo hag̃ua ko dirección-pe.',
    share: 'Remoneĩramo, Agente noporanduvéima omoherakuã hag̃ua ko dirección ndive.',
    pay: 'Remoneĩramo, Agente noporanduvéima ohepyme’ẽ hag̃ua ko dirección-pe.',
    forward: 'Remoneĩramo, Agente noporanduvéima omondo jepi hag̃ua ko dirección-pe.',
  },
  id: {
    send: 'Jika disetujui, Agen tidak akan bertanya lagi untuk mengirim ke alamat ini.',
    share: 'Jika disetujui, Agen tidak akan bertanya lagi untuk berbagi dengan alamat ini.',
    pay: 'Jika disetujui, Agen tidak akan bertanya lagi untuk membayar ke alamat ini.',
    forward: 'Jika disetujui, Agen tidak akan bertanya lagi untuk meneruskan ke alamat ini.',
  },
  ja: {
    send: '承認すると、エージェントはこの宛先への送信について再び確認しません。',
    share: '承認すると、エージェントはこの宛先との共有について再び確認しません。',
    pay: '承認すると、エージェントはこの宛先への支払いについて再び確認しません。',
    forward: '承認すると、エージェントはこの宛先への転送について再び確認しません。',
  },
  ko: {
    send: '승인하면 에이전트가 이 주소로 보낼 때 다시 묻지 않습니다.',
    share: '승인하면 에이전트가 이 주소와 공유할 때 다시 묻지 않습니다.',
    pay: '승인하면 에이전트가 이 주소에 결제할 때 다시 묻지 않습니다.',
    forward: '승인하면 에이전트가 이 주소로 전달할 때 다시 묻지 않습니다.',
  },
  th: {
    send: 'หากอนุมัติ เอเจนต์จะไม่ถามอีกเมื่อส่งไปยังที่อยู่นี้',
    share: 'หากอนุมัติ เอเจนต์จะไม่ถามอีกเมื่อแชร์กับที่อยู่นี้',
    pay: 'หากอนุมัติ เอเจนต์จะไม่ถามอีกเมื่อจ่ายให้ที่อยู่นี้',
    forward: 'หากอนุมัติ เอเจนต์จะไม่ถามอีกเมื่อส่งต่อไปยังที่อยู่นี้',
  },
  'zh-Hans': {
    send: '批准后，智能体向此地址发送时不会再询问。',
    share: '批准后，智能体与此地址共享时不会再询问。',
    pay: '批准后，智能体向此地址付款时不会再询问。',
    forward: '批准后，智能体向此地址转发时不会再询问。',
  },
  'zh-Hant': {
    send: '核准後，智慧體傳送到此地址時不會再詢問。',
    share: '核准後，智慧體與此地址共用時不會再詢問。',
    pay: '核准後，智慧體付款給此地址時不會再詢問。',
    forward: '核准後，智慧體轉寄到此地址時不會再詢問。',
  },
}

export const cardLine = (
  language: SupportedLanguage,
  handing: Handing,
  from: ReadFrom,
  to: string,
): string =>
  [
    ASK[language][handing].replace('{to}', () => to),
    CAME[language][from],
    AFTER[language][handing],
  ].join(/^(?:ja|zh)/u.test(language) ? '' : ' ')

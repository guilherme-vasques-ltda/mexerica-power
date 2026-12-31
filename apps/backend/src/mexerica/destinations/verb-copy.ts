// What the card says for each thing a call does: its question, and what a yes covers.
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { Access, Handing } from './handing'

type Verb = Exclude<Handing, Access>

export const ASK: Record<SupportedLanguage, Record<Verb, string>> = {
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

export const AFTER: Record<SupportedLanguage, Record<Verb, string>> = {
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

import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const COPY: Record<SupportedLanguage, string> = {
  en: 'Not run: reread the person’s request and retry once with a reason why changing several files helps achieve their goal.',
  'pt-BR':
    'Não foi executado: releia o pedido da pessoa e tente de novo uma vez, explicando por que mudar vários arquivos ajuda a atender ao pedido.',
  'pt-PT':
    'Não foi executado: releia o pedido da pessoa e tente novamente uma vez, explicando por que motivo alterar vários ficheiros ajuda a satisfazer o pedido.',
  es: 'No se ejecutó: vuelve a leer lo que pidió la persona y prueba una vez más explicando por qué cambiar varios archivos ayuda a cumplir su objetivo.',
  'es-AR':
    'No se ejecutó: volvé a leer lo que pidió la persona y probá una vez más explicando por qué cambiar varios archivos ayuda a cumplir su objetivo.',
  fr: 'Non exécuté : relisez la demande de la personne et réessayez une fois en expliquant en quoi modifier plusieurs fichiers répond à sa demande.',
  it: 'Non eseguito: rileggi la richiesta della persona e riprova una volta spiegando perché modificare più file aiuta a raggiungere il suo obiettivo.',
  de: 'Nicht ausgeführt: Lies die Anfrage erneut und versuche es einmal mit einer Begründung, warum Änderungen an mehreren Dateien dabei helfen.',
  pl: 'Nie wykonano: przeczytaj prośbę ponownie i spróbuj raz jeszcze, wyjaśniając, dlaczego zmiana kilku plików pomoże ją spełnić.',
  ru: 'Не выполнено: перечитайте запрос и попробуйте ещё раз, объяснив, почему изменение нескольких файлов поможет выполнить просьбу.',
  uk: 'Не виконано: перечитайте прохання й спробуйте ще раз, пояснивши, чому зміна кількох файлів допоможе його виконати.',
  hi: 'चलाया नहीं गया: व्यक्ति का अनुरोध फिर पढ़ें और एक बार फिर कोशिश करें, यह बताते हुए कि कई फ़ाइलों को बदलने से उसका काम कैसे पूरा होगा।',
  bn: 'চালানো হয়নি: ব্যক্তির অনুরোধ আবার পড়ুন এবং একবার আবার চেষ্টা করুন, কয়েকটি ফাইল বদলালে কীভাবে তাঁর কাজটি হবে তা বুঝিয়ে বলুন।',
  ur: 'چلایا نہیں گیا: درخواست دوبارہ پڑھیں اور ایک بار پھر کوشش کریں۔ بتائیں کہ کئی فائلیں بدلنے سے درخواست پوری کرنے میں کیسے مدد ملے گی۔',
  gn: 'Ndojejapói: emoñe’ẽ jey pe tapicha ojeruréva ha eñeha’ã jey peteĩ jey, emyesakãvo mba’éichapa heta marandurenda ñemoambue oipytyvõ chupe.',
  id: 'Tidak dijalankan: baca ulang permintaan orang tersebut dan coba sekali lagi dengan menjelaskan mengapa mengubah beberapa berkas membantu memenuhi permintaannya.',
  ja: '実行していません。依頼を読み直し、複数のファイルを変更すると目的の達成にどう役立つかを説明して、一度だけやり直してください。',
  ko: '실행하지 않았습니다. 요청을 다시 읽고 여러 파일을 변경하는 것이 목적을 달성하는 데 왜 도움이 되는지 설명하며 한 번만 다시 시도하세요.',
  th: 'ยังไม่ได้ดำเนินการ โปรดอ่านคำขออีกครั้งแล้วลองใหม่หนึ่งครั้ง โดยอธิบายว่าการแก้ไขหลายไฟล์ช่วยให้บรรลุจุดประสงค์อย่างไร',
  'zh-Hans': '未执行：请重读对方的请求并重试一次，说明为什么更改多个文件有助于实现其目标。',
  'zh-Hant': '未執行：請重讀對方的請求並重試一次，說明為什麼變更多個檔案有助於達成目標。',
}

export const reflectionPrompt = (locale: string | undefined) =>
  COPY[normalizeLanguage(locale) ?? 'en']

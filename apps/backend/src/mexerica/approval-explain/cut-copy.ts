// Said by the server, not by the AI, under an explanation of an action too long to read whole.
import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const CUT: Record<SupportedLanguage, string> = {
  en: 'This request is very long. Part of it was left out of this explanation.',
  'pt-BR': 'Este pedido é muito longo. Uma parte dele ficou de fora desta explicação.',
  'pt-PT': 'Este pedido é muito longo. Uma parte dele ficou de fora desta explicação.',
  es: 'Esta solicitud es muy larga. Una parte quedó fuera de esta explicación.',
  'es-AR': 'Esta solicitud es muy larga. Una parte quedó fuera de esta explicación.',
  fr: 'Cette demande est très longue. Une partie n’est pas couverte par cette explication.',
  it: 'Questa richiesta è molto lunga. Una parte è rimasta fuori da questa spiegazione.',
  de: 'Diese Anfrage ist sehr lang. Ein Teil davon fehlt in dieser Erklärung.',
  pl: 'Ta prośba jest bardzo długa. Część z niej nie została ujęta w tym wyjaśnieniu.',
  ru: 'Этот запрос очень длинный. Часть его не вошла в это объяснение.',
  uk: 'Цей запит дуже довгий. Частина його не увійшла до цього пояснення.',
  hi: 'यह अनुरोध बहुत लंबा है। इसका एक हिस्सा इस व्याख्या में शामिल नहीं है।',
  bn: 'এই অনুরোধটি খুব দীর্ঘ। এর একটি অংশ এই ব্যাখ্যায় নেই।',
  ur: 'یہ درخواست بہت لمبی ہے۔ اس کا ایک حصہ اس وضاحت میں شامل نہیں ہے۔',
  gn: 'Ko mba’ejerure ipukueterei. Oĩ hendague ndoikéiva ko ñemyesakãme.',
  id: 'Permintaan ini sangat panjang. Sebagian isinya tidak tercakup dalam penjelasan ini.',
  ja: 'この依頼はとても長いため、一部はこの説明に含まれていません。',
  ko: '이 요청은 매우 깁니다. 일부 내용은 이 설명에 포함되지 않았습니다.',
  th: 'คำขอนี้ยาวมาก มีบางส่วนที่ไม่ได้รวมอยู่ในคำอธิบายนี้',
  'zh-Hans': '此请求很长，其中一部分未包含在这段说明中。',
  'zh-Hant': '此請求很長，其中一部分未包含在這段說明中。',
}

export const cutNotice = (locale: string): string => CUT[normalizeLanguage(locale) ?? 'en']

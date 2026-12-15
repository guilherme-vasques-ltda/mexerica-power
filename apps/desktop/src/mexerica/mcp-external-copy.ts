import { locale } from '../i18n'

import type { Locale } from '../i18n'

const words: Record<Locale, readonly [string, string, string]> = {
  en: [
    'External tool',
    'The effects of this action are not classified.',
    'The Bot read external data. Review this action before allowing it.',
  ],
  'pt-BR': [
    'Ferramenta externa',
    'Os efeitos desta ação não foram classificados.',
    'O Bot leu dados externos. Confira esta ação antes de permitir.',
  ],
  es: [
    'Herramienta externa',
    'Los efectos de esta acción no están clasificados.',
    'El Bot leyó datos externos. Revisa esta acción antes de permitirla.',
  ],
  fr: [
    'Outil externe',
    'Les effets de cette action ne sont pas classifiés.',
    'Le Bot a lu des données externes. Vérifiez cette action avant de l’autoriser.',
  ],
  id: [
    'Alat eksternal',
    'Dampak tindakan ini belum diklasifikasikan.',
    'Bot membaca data eksternal. Tinjau tindakan ini sebelum mengizinkannya.',
  ],
  ja: [
    '外部ツール',
    'この操作の影響は分類されていません。',
    'ボットが外部データを読み取りました。許可する前に操作を確認してください。',
  ],
  ko: [
    '외부 도구',
    '이 작업의 영향은 분류되지 않았습니다.',
    '봇이 외부 데이터를 읽었습니다. 허용하기 전에 작업을 검토하세요.',
  ],
  th: [
    'เครื่องมือภายนอก',
    'ยังไม่ได้จัดประเภทผลกระทบของการทำงานนี้',
    'บอตอ่านข้อมูลภายนอก โปรดตรวจสอบการทำงานนี้ก่อนอนุญาต',
  ],
  'zh-CN': ['外部工具', '此操作的影响尚未分类。', '机器人读取了外部数据。请检查此操作后再允许。'],
  'zh-TW': ['外部工具', '此操作的影響尚未分類。', '機器人已讀取外部資料。請檢查此操作後再允許。'],
}

export const externalMcpCopy = () => words[locale]

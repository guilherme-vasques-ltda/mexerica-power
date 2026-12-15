import { fillText } from '../../i18n/languages.ts'

import type { Locale } from '../../i18n/languages.ts'

const english = {
  guidance: 'Guidance',
  execution: 'Execution',
  optIn: 'Ask a stronger model for guidance',
  limit:
    'Only when the Bot is stuck or before a risky action. At most once per reply, up to {seconds}s and {tokens} output tokens.',
  explanation:
    'Simulation only. Nothing is collected or charged. Approvals and your model choice do not change.',
  repeated: 'The Bot hit the same error twice without making progress.',
  risk: 'A risky action was identified before it started.',
  noPrice: 'Guidance was skipped because the cost could not be verified.',
  unsafe: 'Guidance was skipped because the Bot could not safely pause.',
  cost: '{amount} simulated units',
}

const messages: Record<Locale, typeof english> = {
  en: english,
  'pt-BR': {
    guidance: 'Orientação',
    execution: 'Execução',
    optIn: 'Pedir orientação a um modelo mais forte',
    limit:
      'Só quando o Bot travar ou antes de uma ação de risco. No máximo uma vez por resposta, até {seconds}s e {tokens} tokens de saída.',
    explanation:
      'Apenas uma simulação. Nada é coletado ou cobrado. As aprovações e sua escolha de modelo não mudam.',
    repeated: 'O Bot encontrou o mesmo erro duas vezes sem avançar.',
    risk: 'Uma ação de risco foi identificada antes de começar.',
    noPrice: 'A orientação foi pulada porque não foi possível confirmar o custo.',
    unsafe: 'A orientação foi pulada porque o Bot não podia pausar com segurança.',
    cost: '{amount} unid. simuladas',
  },
  es: {
    guidance: 'Orientación',
    execution: 'Ejecución',
    optIn: 'Pedir orientación a un modelo más potente',
    limit:
      'Solo si el Bot se atasca o antes de una acción de riesgo. Como máximo una vez por respuesta, hasta {seconds} s y {tokens} tokens de salida.',
    explanation:
      'Solo una simulación. No se recopila ni se cobra nada. Las aprobaciones y tu elección de modelo no cambian.',
    repeated: 'El Bot encontró el mismo error dos veces sin avanzar.',
    risk: 'Se detectó una acción de riesgo antes de iniciarla.',
    noPrice: 'Se omitió la orientación porque no se pudo verificar el coste.',
    unsafe: 'Se omitió la orientación porque el Bot no podía detenerse de forma segura.',
    cost: '{amount} unidades simuladas',
  },
  fr: {
    guidance: 'Conseil',
    execution: 'Exécution',
    optIn: 'Demander conseil à un modèle plus puissant',
    limit:
      'Uniquement si le Bot est bloqué ou avant une action risquée. Au plus une fois par réponse, jusqu’à {seconds} s et {tokens} jetons de sortie.',
    explanation:
      'Simulation uniquement. Rien n’est collecté ni facturé. Les approbations et votre choix de modèle ne changent pas.',
    repeated: 'Le Bot a rencontré deux fois la même erreur sans avancer.',
    risk: 'Une action risquée a été détectée avant son début.',
    noPrice: 'Aucun conseil demandé : le coût n’a pas pu être vérifié.',
    unsafe: 'Aucun conseil demandé : le Bot ne pouvait pas se mettre en pause en toute sécurité.',
    cost: '{amount} unités simulées',
  },
  id: {
    guidance: 'Panduan',
    execution: 'Eksekusi',
    optIn: 'Minta panduan dari model yang lebih kuat',
    limit:
      'Hanya saat Bot buntu atau sebelum tindakan berisiko. Maksimal sekali per respons, hingga {seconds} detik dan {tokens} token keluaran.',
    explanation:
      'Hanya simulasi. Tidak ada data yang dikumpulkan atau biaya yang dikenakan. Persetujuan dan pilihan model Anda tidak berubah.',
    repeated: 'Bot mengalami kesalahan yang sama dua kali tanpa kemajuan.',
    risk: 'Tindakan berisiko terdeteksi sebelum dimulai.',
    noPrice: 'Panduan dilewati karena biayanya tidak dapat diverifikasi.',
    unsafe: 'Panduan dilewati karena Bot tidak dapat berhenti sejenak dengan aman.',
    cost: '{amount} unit simulasi',
  },
  ja: {
    guidance: '助言',
    execution: '実行',
    optIn: 'より高性能なモデルに助言を求める',
    limit:
      'Bot が行き詰まったとき、またはリスクのある操作の前に限ります。応答ごとに最大1回、{seconds}秒・出力{tokens}トークンまでです。',
    explanation:
      'シミュレーションのみです。データの収集や課金はありません。承認やモデルの選択は変わりません。',
    repeated: '進展がないまま、Bot で同じエラーが2回発生しました。',
    risk: '開始前にリスクのある操作を検出しました。',
    noPrice: '費用を確認できなかったため、助言は求めませんでした。',
    unsafe: 'Bot を安全に一時停止できなかったため、助言は求めませんでした。',
    cost: '{amount} シミュレーション単位',
  },
  ko: {
    guidance: '조언',
    execution: '실행',
    optIn: '더 강력한 모델에 조언 요청',
    limit:
      'Bot이 막히거나 위험한 작업을 시작하기 직전에만 요청합니다. 응답당 최대 한 번, {seconds}초 및 출력 {tokens}토큰까지입니다.',
    explanation:
      '시뮬레이션입니다. 데이터 수집이나 요금 청구는 없습니다. 승인과 모델 선택은 바뀌지 않습니다.',
    repeated: 'Bot이 진행하지 못하고 같은 오류를 두 번 만났습니다.',
    risk: '작업을 시작하기 전에 위험이 확인되었습니다.',
    noPrice: '비용을 확인할 수 없어 조언을 요청하지 않았습니다.',
    unsafe: 'Bot을 안전하게 일시 정지할 수 없어 조언을 요청하지 않았습니다.',
    cost: '시뮬레이션 단위 {amount}',
  },
  th: {
    guidance: 'คำแนะนำ',
    execution: 'การดำเนินงาน',
    optIn: 'ขอคำแนะนำจากโมเดลที่มีความสามารถสูงกว่า',
    limit:
      'เฉพาะเมื่อ Bot ทำงานต่อไม่ได้หรือก่อนทำสิ่งที่มีความเสี่ยง ไม่เกินหนึ่งครั้งต่อคำตอบ สูงสุด {seconds} วินาทีและ {tokens} โทเค็นเอาต์พุต',
    explanation:
      'เป็นเพียงการจำลอง ไม่มีการเก็บข้อมูลหรือเรียกเก็บเงิน การอนุมัติและโมเดลที่คุณเลือกจะไม่เปลี่ยนแปลง',
    repeated: 'Bot พบข้อผิดพลาดเดิมสองครั้งโดยไม่มีความคืบหน้า',
    risk: 'ตรวจพบการดำเนินงานที่มีความเสี่ยงก่อนเริ่ม',
    noPrice: 'ข้ามการขอคำแนะนำเพราะยืนยันค่าใช้จ่ายไม่ได้',
    unsafe: 'ข้ามการขอคำแนะนำเพราะ Bot ไม่สามารถหยุดพักอย่างปลอดภัยได้',
    cost: '{amount} หน่วยจำลอง',
  },
  'zh-CN': {
    guidance: '建议',
    execution: '执行',
    optIn: '向更强的模型征求建议',
    limit:
      '仅在 Bot 卡住或执行有风险的操作前征求建议。每次回复最多一次，限 {seconds} 秒和 {tokens} 个输出词元。',
    explanation: '仅为模拟。不会收集数据或收费。审批和你选择的模型保持不变。',
    repeated: 'Bot 连续两次遇到相同错误，且未取得进展。',
    risk: '在开始前发现了有风险的操作。',
    noPrice: '无法确认费用，因此没有征求建议。',
    unsafe: 'Bot 无法安全暂停，因此没有征求建议。',
    cost: '{amount} 个模拟单位',
  },
  'zh-TW': {
    guidance: '建議',
    execution: '執行',
    optIn: '向更強的模型徵求建議',
    limit:
      '僅在 Bot 卡住或執行有風險的操作前徵求建議。每次回覆最多一次，限 {seconds} 秒和 {tokens} 個輸出詞元。',
    explanation: '僅為模擬。不會收集資料或收費。核准和你選擇的模型保持不變。',
    repeated: 'Bot 連續兩次遇到相同錯誤，且未取得進展。',
    risk: '在開始前發現了有風險的操作。',
    noPrice: '無法確認費用，因此沒有徵求建議。',
    unsafe: 'Bot 無法安全暫停，因此沒有徵求建議。',
    cost: '{amount} 個模擬單位',
  },
}

export function previewCopy(locale: Locale, seconds: number, tokens: number): typeof english {
  const copy = messages[locale]

  return { ...copy, limit: fillText(copy.limit, { seconds, tokens }) }
}

import { fillText } from '../../i18n/languages.ts'

import type { Locale } from '../../i18n/languages.ts'

export type PreviewLimits = Readonly<{ seconds: number; maximumCost: number }>

export type PreviewStatus =
  | { kind: 'repeated' | 'risk'; cost: number }
  | { kind: 'noPrice' | 'unsafe' }
  | { kind: 'uncertain'; reserved: number }

const english = {
  guidance: 'Guidance',
  execution: 'Execution',
  simulation: 'Simulation',
  optIn: 'Ask a stronger model for guidance',
  limit:
    'Only when the Bot is stuck or before a risky action. At most once per reply, for up to {seconds} s.',
  budget:
    'Guidance can use up to {maximumCost} simulated units per reply. This does not reduce the execution reserve.',
  explanation:
    'Simulation only. Nothing is collected or charged. Approvals and your model choice do not change.',
  repeated: 'The Bot hit the same error twice without making progress.',
  risk: 'A risky action was identified before it started.',
  noPrice: 'Guidance was skipped because the price was unavailable before the call.',
  unsafe: 'Guidance was skipped because the Bot could not safely pause.',
  uncertain: 'The call was made, but its cost is not confirmed. The amount remains reserved.',
  notConsulted: 'Not requested',
  reserved: '{amount} simulated units reserved',
  cost: '{amount} simulated units',
}

const messages: Record<Locale, typeof english> = {
  en: english,
  'pt-BR': {
    guidance: 'Orientação',
    execution: 'Execução',
    simulation: 'Simulação',
    optIn: 'Pedir orientação a um modelo mais forte',
    limit:
      'Só quando o Bot travar ou antes de uma ação de risco. No máximo uma vez por resposta, por até {seconds} s.',
    budget:
      'Até {maximumCost} unidades simuladas por resposta, só para orientação. Isso não reduz a reserva da execução.',
    explanation:
      'Apenas uma simulação. Nada é coletado ou cobrado. As aprovações e sua escolha de modelo não mudam.',
    repeated: 'O Bot encontrou o mesmo erro duas vezes sem avançar.',
    risk: 'Uma ação de risco foi identificada antes de começar.',
    noPrice: 'A orientação foi pulada: o preço não estava disponível antes da consulta.',
    unsafe: 'A orientação foi pulada porque o Bot não podia pausar com segurança.',
    uncertain:
      'A consulta foi feita, mas o custo ainda não foi confirmado. A reserva continua separada.',
    notConsulted: 'Não consultado',
    reserved: '{amount} unid. simuladas reservadas',
    cost: '{amount} unid. simuladas',
  },
  es: {
    guidance: 'Orientación',
    execution: 'Ejecución',
    simulation: 'Simulación',
    optIn: 'Pedir orientación a un modelo más potente',
    limit:
      'Solo si el Bot se atasca o antes de una acción de riesgo. Como máximo una vez por respuesta, durante hasta {seconds} s.',
    budget:
      'Hasta {maximumCost} unidades simuladas por respuesta para la orientación. Esto no reduce la reserva para la ejecución.',
    explanation:
      'Solo una simulación. No se recopila ni se cobra nada. Las aprobaciones y tu elección de modelo no cambian.',
    repeated: 'El Bot encontró el mismo error dos veces sin avanzar.',
    risk: 'Se detectó una acción de riesgo antes de iniciarla.',
    noPrice: 'Se omitió la orientación porque no se conocía el precio antes de la consulta.',
    unsafe: 'Se omitió la orientación porque el Bot no podía detenerse de forma segura.',
    uncertain:
      'Se hizo la consulta, pero su coste sigue sin confirmar. El importe continúa reservado.',
    notConsulted: 'No se solicitó',
    reserved: '{amount} unidades simuladas reservadas',
    cost: '{amount} unidades simuladas',
  },
  fr: {
    guidance: 'Conseil',
    execution: 'Exécution',
    simulation: 'Simulation',
    optIn: 'Demander conseil à un modèle plus puissant',
    limit:
      'Uniquement si le Bot est bloqué ou avant une action risquée. Au plus une fois par réponse, pendant {seconds} s maximum.',
    budget:
      'Jusqu’à {maximumCost} unités simulées par réponse pour le conseil. Cela ne réduit pas la réserve d’exécution.',
    explanation:
      'Simulation uniquement. Rien n’est collecté ni facturé. Les approbations et votre choix de modèle ne changent pas.',
    repeated: 'Le Bot a rencontré deux fois la même erreur sans avancer.',
    risk: 'Une action risquée a été détectée avant son début.',
    noPrice: 'Aucun conseil demandé : le prix n’était pas disponible avant la consultation.',
    unsafe: 'Aucun conseil demandé : le Bot ne pouvait pas se mettre en pause en toute sécurité.',
    uncertain:
      'Le conseil a été demandé, mais le coût n’est pas confirmé. Le montant reste réservé.',
    notConsulted: 'Non demandé',
    reserved: '{amount} unités simulées réservées',
    cost: '{amount} unités simulées',
  },
  id: {
    guidance: 'Panduan',
    execution: 'Eksekusi',
    simulation: 'Simulasi',
    optIn: 'Minta panduan dari model yang lebih kuat',
    limit:
      'Hanya saat Bot buntu atau sebelum tindakan berisiko. Maksimal sekali per respons, selama hingga {seconds} detik.',
    budget:
      'Hingga {maximumCost} unit simulasi per respons untuk panduan. Ini tidak mengurangi cadangan eksekusi.',
    explanation:
      'Hanya simulasi. Tidak ada data yang dikumpulkan atau biaya yang dikenakan. Persetujuan dan pilihan model Anda tidak berubah.',
    repeated: 'Bot mengalami kesalahan yang sama dua kali tanpa kemajuan.',
    risk: 'Tindakan berisiko terdeteksi sebelum dimulai.',
    noPrice: 'Panduan dilewati karena harga belum tersedia sebelum permintaan.',
    unsafe: 'Panduan dilewati karena Bot tidak dapat berhenti sejenak dengan aman.',
    uncertain:
      'Panduan telah diminta, tetapi biayanya belum dikonfirmasi. Jumlahnya tetap dicadangkan.',
    notConsulted: 'Tidak diminta',
    reserved: '{amount} unit simulasi dicadangkan',
    cost: '{amount} unit simulasi',
  },
  ja: {
    guidance: '助言',
    execution: '実行',
    simulation: 'シミュレーション',
    optIn: 'より高性能なモデルに助言を求める',
    limit:
      'Bot が行き詰まったとき、またはリスクのある操作の前に限ります。応答ごとに最大1回、{seconds}秒までです。',
    budget:
      '助言には応答ごとに最大{maximumCost}シミュレーション単位を使います。実行用の確保分は減りません。',
    explanation:
      'シミュレーションのみです。データの収集や課金はありません。承認やモデルの選択は変わりません。',
    repeated: '進展がないまま、Bot で同じエラーが2回発生しました。',
    risk: '開始前にリスクのある操作を検出しました。',
    noPrice: '依頼前に料金を確認できなかったため、助言は求めませんでした。',
    unsafe: 'Bot を安全に一時停止できなかったため、助言は求めませんでした。',
    uncertain: '助言を求めましたが、費用はまだ確定していません。確保分はそのままです。',
    notConsulted: '未依頼',
    reserved: '{amount} シミュレーション単位を確保中',
    cost: '{amount} シミュレーション単位',
  },
  ko: {
    guidance: '조언',
    execution: '실행',
    simulation: '시뮬레이션',
    optIn: '더 강력한 모델에 조언 요청',
    limit:
      'Bot이 막히거나 위험한 작업을 시작하기 직전에만 요청합니다. 응답당 한 번, 최대 {seconds}초입니다.',
    budget:
      '조언에는 응답당 시뮬레이션 단위 {maximumCost}까지 쓸 수 있습니다. 실행용 예약분은 줄어들지 않습니다.',
    explanation:
      '시뮬레이션입니다. 데이터 수집이나 요금 청구는 없습니다. 승인과 모델 선택은 바뀌지 않습니다.',
    repeated: 'Bot이 진행하지 못하고 같은 오류를 두 번 만났습니다.',
    risk: '작업을 시작하기 전에 위험이 확인되었습니다.',
    noPrice: '요청 전에 가격을 확인할 수 없어 조언을 요청하지 않았습니다.',
    unsafe: 'Bot을 안전하게 일시 정지할 수 없어 조언을 요청하지 않았습니다.',
    uncertain: '조언을 요청했지만 비용은 아직 확인되지 않았습니다. 예약분은 그대로 유지됩니다.',
    notConsulted: '요청하지 않음',
    reserved: '시뮬레이션 단위 {amount} 예약 중',
    cost: '시뮬레이션 단위 {amount}',
  },
  th: {
    guidance: 'คำแนะนำ',
    execution: 'การดำเนินงาน',
    simulation: 'การจำลอง',
    optIn: 'ขอคำแนะนำจากโมเดลที่มีความสามารถสูงกว่า',
    limit:
      'เฉพาะเมื่อ Bot ทำงานต่อไม่ได้หรือก่อนทำสิ่งที่มีความเสี่ยง ไม่เกินหนึ่งครั้งต่อคำตอบ ครั้งละไม่เกิน {seconds} วินาที',
    budget:
      'ใช้หน่วยจำลองสำหรับคำแนะนำได้ไม่เกิน {maximumCost} หน่วยต่อคำตอบ โดยไม่ลดส่วนที่สำรองไว้สำหรับการดำเนินงาน',
    explanation:
      'เป็นเพียงการจำลอง ไม่มีการเก็บข้อมูลหรือเรียกเก็บเงิน การอนุมัติและโมเดลที่คุณเลือกจะไม่เปลี่ยนแปลง',
    repeated: 'Bot พบข้อผิดพลาดเดิมสองครั้งโดยไม่มีความคืบหน้า',
    risk: 'ตรวจพบการดำเนินงานที่มีความเสี่ยงก่อนเริ่ม',
    noPrice: 'ข้ามการขอคำแนะนำเพราะไม่มีข้อมูลราคาก่อนส่งคำขอ',
    unsafe: 'ข้ามการขอคำแนะนำเพราะ Bot ไม่สามารถหยุดพักอย่างปลอดภัยได้',
    uncertain: 'ขอคำแนะนำแล้ว แต่ยังยืนยันค่าใช้จ่ายไม่ได้ จึงยังคงสำรองจำนวนนี้ไว้',
    notConsulted: 'ไม่มีการขอคำแนะนำ',
    reserved: 'สำรองไว้ {amount} หน่วยจำลอง',
    cost: '{amount} หน่วยจำลอง',
  },
  'zh-CN': {
    guidance: '建议',
    execution: '执行',
    simulation: '模拟',
    optIn: '向更强的模型征求建议',
    limit: '仅在 Bot 卡住或执行有风险的操作前征求建议。每次回复最多一次，限 {seconds} 秒。',
    budget: '每次回复最多为建议使用 {maximumCost} 个模拟单位，不会减少为执行保留的额度。',
    explanation: '仅为模拟。不会收集数据或收费。审批和你选择的模型保持不变。',
    repeated: 'Bot 连续两次遇到相同错误，且未取得进展。',
    risk: '在开始前发现了有风险的操作。',
    noPrice: '请求前无法获取价格，因此没有征求建议。',
    unsafe: 'Bot 无法安全暂停，因此没有征求建议。',
    uncertain: '已征求建议，但费用尚未确认，仍保留相应额度。',
    notConsulted: '未征求建议',
    reserved: '已保留 {amount} 个模拟单位',
    cost: '{amount} 个模拟单位',
  },
  'zh-TW': {
    guidance: '建議',
    execution: '執行',
    simulation: '模擬',
    optIn: '向更強的模型徵求建議',
    limit: '僅在 Bot 卡住或執行有風險的操作前徵求建議。每次回覆最多一次，限 {seconds} 秒。',
    budget: '每次回覆最多為建議使用 {maximumCost} 個模擬單位，不會減少為執行保留的額度。',
    explanation: '僅為模擬。不會收集資料或收費。核准和你選擇的模型保持不變。',
    repeated: 'Bot 連續兩次遇到相同錯誤，且未取得進展。',
    risk: '在開始前發現了有風險的操作。',
    noPrice: '發出請求前無法取得價格，因此沒有徵求建議。',
    unsafe: 'Bot 無法安全暫停，因此沒有徵求建議。',
    uncertain: '已徵求建議，但費用尚未確認，仍保留相應額度。',
    notConsulted: '未徵求建議',
    reserved: '已保留 {amount} 個模擬單位',
    cost: '{amount} 個模擬單位',
  },
}

export function previewCopy(locale: Locale, limits: PreviewLimits): typeof english {
  const copy = messages[locale]

  return {
    ...copy,
    limit: fillText(copy.limit, { seconds: limits.seconds }),
    budget: fillText(copy.budget, { maximumCost: limits.maximumCost }),
  }
}

export function previewCharge(copy: typeof english, status?: PreviewStatus): string | undefined {
  if (!status) return undefined
  if (status.kind === 'uncertain') return fillText(copy.reserved, { amount: status.reserved })
  if ('cost' in status) return fillText(copy.cost, { amount: status.cost })

  return copy.notConsulted
}

import type { Locale } from '../../i18n/languages.ts'

// Live cost meter and cap, in every app locale (English key).
export const LIVE_COST_PT_BR = {
  '{time} · about {spent} of {cap}': '{time} · cerca de {spent} de {cap}',
  'Close to the cap': 'Perto do teto',
  'Estimate. The provider bills your account.': 'Estimativa. O provedor cobra na sua conta.',
  'Live paused: cost cap reached': 'Live pausado: teto de custo atingido',
  'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
    'Esta sessão chegou ao teto de {cap} (estimativa). Aumente o teto em Configurações › Skyberga para continuar.',
  'This session reached its cost cap': 'Esta sessão chegou ao teto de custo',
  'Raise the cap in Settings › Skyberga, or start a new session.':
    'Aumente o teto em Configurações › Skyberga, ou comece uma nova sessão.',
  'Cost cap per session': 'Teto de custo por sessão',
  'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
    'O Live encerra quando o custo estimado da sessão chega a este valor. A estimativa usa o preço de tabela do provedor; a cobrança vem do provedor.',
} as const

export type LiveCostKey = keyof typeof LIVE_COST_PT_BR

export const LIVE_COST_LOCALES: Record<Exclude<Locale, 'en'>, Record<LiveCostKey, string>> = {
  'pt-BR': LIVE_COST_PT_BR,
  es: {
    '{time} · about {spent} of {cap}': '{time} · unos {spent} de {cap}',
    'Close to the cap': 'Cerca del límite',
    'Estimate. The provider bills your account.': 'Estimación. El proveedor cobra en tu cuenta.',
    'Live paused: cost cap reached': 'Live en pausa: se alcanzó el límite de costo',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      'Esta sesión llegó a su límite de {cap} (estimación). Sube el límite en Ajustes › Skyberga para seguir.',
    'This session reached its cost cap': 'Esta sesión llegó a su límite de costo',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      'Sube el límite en Ajustes › Skyberga o empieza una nueva sesión.',
    'Cost cap per session': 'Límite de costo por sesión',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      'Live termina cuando el costo estimado de la sesión llega a este valor. La estimación usa el precio de lista del proveedor; el cobro lo hace el proveedor.',
  },
  fr: {
    '{time} · about {spent} of {cap}': '{time} · environ {spent} sur {cap}',
    'Close to the cap': 'Proche du plafond',
    'Estimate. The provider bills your account.':
      'Estimation. Le fournisseur facture votre compte.',
    'Live paused: cost cap reached': 'Live en pause : plafond de coût atteint',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      'Cette session a atteint son plafond de {cap} (estimation). Augmentez le plafond dans Réglages › Skyberga pour continuer.',
    'This session reached its cost cap': 'Cette session a atteint son plafond de coût',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      'Augmentez le plafond dans Réglages › Skyberga, ou commencez une nouvelle session.',
    'Cost cap per session': 'Plafond de coût par session',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      'Live s’arrête quand le coût estimé de la session atteint cette valeur. L’estimation utilise le prix public du fournisseur ; la facture vient du fournisseur.',
  },
  'zh-TW': {
    '{time} · about {spent} of {cap}': '{time} · 約 {spent} / {cap}',
    'Close to the cap': '接近上限',
    'Estimate. The provider bills your account.': '估算值。費用由供應商向你的帳戶收取。',
    'Live paused: cost cap reached': 'Live 已暫停：達到費用上限',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      '此工作階段已達 {cap} 的上限（估算）。請到「設定 › Skyberga」調高上限後再繼續。',
    'This session reached its cost cap': '此工作階段已達費用上限',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      '請到「設定 › Skyberga」調高上限，或開始新的工作階段。',
    'Cost cap per session': '每個工作階段的費用上限',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      '工作階段的估算費用達到此金額時，Live 會結束。估算依供應商的定價計算，實際帳單由供應商開立。',
  },
  'zh-CN': {
    '{time} · about {spent} of {cap}': '{time} · 约 {spent} / {cap}',
    'Close to the cap': '接近上限',
    'Estimate. The provider bills your account.': '估算值。费用由服务商向你的账户收取。',
    'Live paused: cost cap reached': 'Live 已暂停：达到费用上限',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      '本次会话已达到 {cap} 的上限（估算）。请在“设置 › Skyberga”中提高上限后继续。',
    'This session reached its cost cap': '本次会话已达到费用上限',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      '请在“设置 › Skyberga”中提高上限，或开始新的会话。',
    'Cost cap per session': '每次会话的费用上限',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      '会话的估算费用达到此金额时，Live 会结束。估算按服务商的标价计算，实际账单由服务商出具。',
  },
  ja: {
    '{time} · about {spent} of {cap}': '{time} · 約 {spent} / {cap}',
    'Close to the cap': '上限に近づいています',
    'Estimate. The provider bills your account.':
      '概算です。請求はプロバイダーからあなたのアカウントに届きます。',
    'Live paused: cost cap reached': 'Live を一時停止しました：費用の上限に達しました',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      'このセッションは上限の {cap}（概算）に達しました。続けるには「設定 › Skyberga」で上限を上げてください。',
    'This session reached its cost cap': 'このセッションは費用の上限に達しました',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      '「設定 › Skyberga」で上限を上げるか、新しいセッションを始めてください。',
    'Cost cap per session': 'セッションごとの費用上限',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      'セッションの概算費用がこの金額に達すると Live は終了します。概算はプロバイダーの定価で計算し、請求はプロバイダーから届きます。',
  },
  ko: {
    '{time} · about {spent} of {cap}': '{time} · 약 {spent} / {cap}',
    'Close to the cap': '한도에 가까움',
    'Estimate. The provider bills your account.':
      '추정치입니다. 요금은 제공업체가 내 계정에 청구합니다.',
    'Live paused: cost cap reached': 'Live 일시 중지: 비용 한도 도달',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      '이 세션이 {cap} 한도(추정)에 도달했습니다. 계속하려면 설정 › Skyberga에서 한도를 올리세요.',
    'This session reached its cost cap': '이 세션이 비용 한도에 도달했습니다',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      '설정 › Skyberga에서 한도를 올리거나 새 세션을 시작하세요.',
    'Cost cap per session': '세션당 비용 한도',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      '세션의 추정 비용이 이 금액에 도달하면 Live가 종료됩니다. 추정치는 제공업체의 정가로 계산하며, 청구는 제공업체가 합니다.',
  },
  th: {
    '{time} · about {spent} of {cap}': '{time} · ประมาณ {spent} จาก {cap}',
    'Close to the cap': 'ใกล้ถึงเพดาน',
    'Estimate. The provider bills your account.':
      'เป็นค่าประมาณ ผู้ให้บริการเรียกเก็บจากบัญชีของคุณ',
    'Live paused: cost cap reached': 'Live หยุดชั่วคราว: ถึงเพดานค่าใช้จ่าย',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      'เซสชันนี้ถึงเพดาน {cap} แล้ว (ค่าประมาณ) เพิ่มเพดานได้ที่ การตั้งค่า › Skyberga เพื่อใช้งานต่อ',
    'This session reached its cost cap': 'เซสชันนี้ถึงเพดานค่าใช้จ่ายแล้ว',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      'เพิ่มเพดานที่ การตั้งค่า › Skyberga หรือเริ่มเซสชันใหม่',
    'Cost cap per session': 'เพดานค่าใช้จ่ายต่อเซสชัน',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      'Live จะสิ้นสุดเมื่อค่าใช้จ่ายโดยประมาณของเซสชันถึงจำนวนนี้ ค่าประมาณคิดจากราคาตั้งของผู้ให้บริการ และใบเรียกเก็บเงินมาจากผู้ให้บริการ',
  },
  id: {
    '{time} · about {spent} of {cap}': '{time} · sekitar {spent} dari {cap}',
    'Close to the cap': 'Mendekati batas',
    'Estimate. The provider bills your account.': 'Perkiraan. Penyedia menagih akun Anda.',
    'Live paused: cost cap reached': 'Live dijeda: batas biaya tercapai',
    'This session reached its cap of {cap} (estimate). Raise the cap in Settings › Skyberga to go on.':
      'Sesi ini mencapai batas {cap} (perkiraan). Naikkan batas di Pengaturan › Skyberga untuk melanjutkan.',
    'This session reached its cost cap': 'Sesi ini mencapai batas biayanya',
    'Raise the cap in Settings › Skyberga, or start a new session.':
      'Naikkan batas di Pengaturan › Skyberga, atau mulai sesi baru.',
    'Cost cap per session': 'Batas biaya per sesi',
    'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.':
      'Live berakhir saat perkiraan biaya sesi mencapai nilai ini. Perkiraan memakai harga daftar penyedia; tagihannya dari penyedia.',
  },
}

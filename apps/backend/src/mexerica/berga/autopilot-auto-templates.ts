// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Only low-risk continuations and transient retries may ever be authorized for autonomous sending. */
export const AUTO_ALLOWED_REASON_CODES = ['awaiting_confirmation', 'transient_failure'] as const
export type AutoAllowedReasonCode = (typeof AUTO_ALLOWED_REASON_CODES)[number]

type TemplatePair = Readonly<Record<AutoAllowedReasonCode, string>>

const EN_TEMPLATES: TemplatePair = {
  awaiting_confirmation:
    'Go ahead with the next step I already asked for. Do not take any destructive, external, or approval-requiring action.',
  transient_failure:
    'There was a temporary error. Please retry the last step without taking any destructive, external, or approval-requiring action.',
}

const FIXED_AUTO_TEMPLATES: Readonly<Record<string, TemplatePair>> = {
  en: EN_TEMPLATES,
  pt: {
    awaiting_confirmation:
      'Pode continuar com o próximo passo que eu já pedi. Não faça nada destrutivo, externo ou que precise de aprovação.',
    transient_failure:
      'Houve uma falha temporária. Tente novamente o último passo sem fazer nada destrutivo, externo ou que precise de aprovação.',
  },
  es: {
    awaiting_confirmation:
      'Puedes continuar con el siguiente paso que ya pedí. No hagas nada destructivo, externo ni que requiera aprobación.',
    transient_failure:
      'Hubo un fallo temporal. Intenta de nuevo el último paso sin hacer nada destructivo, externo ni que requiera aprobación.',
  },
  fr: {
    awaiting_confirmation:
      'Vous pouvez continuer l’étape suivante déjà demandée. Ne faites rien de destructif, d’externe ni nécessitant une approbation.',
    transient_failure:
      'Une erreur temporaire s’est produite. Réessayez la dernière étape sans rien faire de destructif, d’externe ni nécessitant une approbation.',
  },
  id: {
    awaiting_confirmation:
      'Lanjutkan langkah berikutnya yang sudah saya minta. Jangan lakukan tindakan destruktif, eksternal, atau yang perlu persetujuan.',
    transient_failure:
      'Terjadi gangguan sementara. Coba lagi langkah terakhir tanpa melakukan tindakan destruktif, eksternal, atau yang perlu persetujuan.',
  },
  ja: {
    awaiting_confirmation:
      'すでに依頼した次の手順を続けてください。破壊的な操作、外部への送信、承認が必要な操作は行わないでください。',
    transient_failure:
      '一時的なエラーが発生しました。破壊的な操作、外部への送信、承認が必要な操作は行わず、直前の手順を再試行してください。',
  },
  ko: {
    awaiting_confirmation:
      '이미 요청한 다음 단계를 계속 진행해 주세요. 파괴적이거나 외부로 전송되거나 승인이 필요한 작업은 하지 마세요.',
    transient_failure:
      '일시적인 오류가 발생했습니다. 파괴적이거나 외부로 전송되거나 승인이 필요한 작업 없이 마지막 단계를 다시 시도해 주세요.',
  },
  th: {
    awaiting_confirmation:
      'ดำเนินการขั้นตอนถัดไปที่ฉันขอไว้ได้เลย ห้ามทำสิ่งที่เป็นอันตราย ส่งออกภายนอก หรือต้องรอการอนุมัติ',
    transient_failure:
      'เกิดข้อผิดพลาดชั่วคราว กรุณาลองขั้นตอนล่าสุดอีกครั้ง โดยห้ามทำสิ่งที่เป็นอันตราย ส่งออกภายนอก หรือต้องรอการอนุมัติ',
  },
  'zh-tw': {
    awaiting_confirmation:
      '請繼續執行我已要求的下一步。請勿執行任何破壞性、對外發送或需要核准的操作。',
    transient_failure:
      '發生暫時性錯誤。請重試上一步，但請勿執行任何破壞性、對外發送或需要核准的操作。',
  },
  zh: {
    awaiting_confirmation:
      '请继续执行我已要求的下一步。请勿执行任何破坏性、对外发送或需要批准的操作。',
    transient_failure:
      '发生临时错误。请重试上一步，但请勿执行任何破坏性、对外发送或需要批准的操作。',
  },
}

const ALLOWED_TEXTS: Readonly<Record<AutoAllowedReasonCode, ReadonlySet<string>>> = {
  awaiting_confirmation: new Set(
    Object.values(FIXED_AUTO_TEMPLATES).map((pair) => pair.awaiting_confirmation),
  ),
  transient_failure: new Set(
    Object.values(FIXED_AUTO_TEMPLATES).map((pair) => pair.transient_failure),
  ),
}

function templateKey(locale: string | undefined): string {
  const normalized = (locale ?? 'en').trim().toLowerCase().replaceAll('_', '-')

  if (normalized === 'zh-tw' || normalized === 'zh-hk' || normalized.startsWith('zh-hant')) {
    return 'zh-tw'
  }
  const primary = normalized.split('-')[0] ?? 'en'

  return Object.hasOwn(FIXED_AUTO_TEMPLATES, primary) ? primary : 'en'
}

/**
 * Server-authored fixed safe reply for autonomous sending. Untrusted classifier output is never
 * used as the message body in autonomous mode.
 */
export function fixedAutoReply(reasonCode: AutoAllowedReasonCode, locale?: string): string {
  const pair = FIXED_AUTO_TEMPLATES[templateKey(locale)] ?? EN_TEMPLATES

  return pair[reasonCode]
}

/** True only when `text` is an exact server-authored template for `reasonCode`. */
export function isFixedAutoReply(reasonCode: AutoAllowedReasonCode, text: string): boolean {
  return ALLOWED_TEXTS[reasonCode].has(text)
}

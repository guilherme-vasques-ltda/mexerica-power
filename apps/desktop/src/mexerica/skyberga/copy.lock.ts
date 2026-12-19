import type { Locale } from '../../i18n/languages.ts'

// Why the approval card asks: the fixed lock (password field, Vault, payment), in every app locale.
export const LOCK_PT_BR = {
  'Why|lock': 'Por quê',
  'Password field': 'Campo de senha',
  'Vault|lock': 'Cofre',
  'Payment|lock': 'Pagamento',
} as const

export type LockKey = keyof typeof LOCK_PT_BR

export const LOCK_LOCALES: Record<Exclude<Locale, 'en'>, Record<LockKey, string>> = {
  'pt-BR': LOCK_PT_BR,
  es: {
    'Why|lock': 'Por qué',
    'Password field': 'Campo de contraseña',
    'Vault|lock': 'Bóveda',
    'Payment|lock': 'Pago',
  },
  fr: {
    'Why|lock': 'Pourquoi',
    'Password field': 'Champ de mot de passe',
    'Vault|lock': 'Coffre',
    'Payment|lock': 'Paiement',
  },
  'zh-TW': {
    'Why|lock': '原因',
    'Password field': '密碼欄位',
    'Vault|lock': '保險庫',
    'Payment|lock': '付款',
  },
  'zh-CN': {
    'Why|lock': '原因',
    'Password field': '密码字段',
    'Vault|lock': '保险库',
    'Payment|lock': '付款',
  },
  ja: {
    'Why|lock': '理由',
    'Password field': 'パスワード欄',
    'Vault|lock': 'ボールト',
    'Payment|lock': '支払い',
  },
  ko: {
    'Why|lock': '이유',
    'Password field': '비밀번호 입력란',
    'Vault|lock': '보관함',
    'Payment|lock': '결제',
  },
  th: {
    'Why|lock': 'เหตุผล',
    // eslint-disable-next-line sonarjs/no-hardcoded-passwords -- A field name, not a secret.
    'Password field': 'ช่องรหัสผ่าน',
    'Vault|lock': 'ห้องนิรภัย',
    'Payment|lock': 'การชำระเงิน',
  },
  id: {
    'Why|lock': 'Alasan',
    'Password field': 'Kolom kata sandi',
    'Vault|lock': 'Vault',
    'Payment|lock': 'Pembayaran',
  },
}

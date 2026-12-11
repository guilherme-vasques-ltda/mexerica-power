// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// User-facing copy for server errors and push notifications, in every language
// the apps ship (MEP-402). The stable error code is the contract: apps map the
// code to their own catalog when they can, and this server-side copy is the
// fallback for anyone planning to read `error.message` — older app versions
// included, which keep working because the code and the shape never change.
//
// pt-BR follows the glossary in the MEP-400 iOS audit handoff: "equipe" for
// team, "computador" for computer, no "turno" for a turn's reply.

export const SUPPORTED_LANGUAGES = [
  'en',
  'pt-BR',
  'es',
  'fr',
  'id',
  'ja',
  'ko',
  'th',
  'zh-Hans',
  'zh-Hant',
] as const

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

const LANGUAGE_BY_TAG: Record<string, SupportedLanguage> = {
  en: 'en',
  pt: 'pt-BR',
  es: 'es',
  fr: 'fr',
  id: 'id',
  in: 'id',
  ja: 'ja',
  ko: 'ko',
  th: 'th',
  zh: 'zh-Hans',
}

/** One BCP-47-ish tag ("pt-BR", "zh-TW", "es-ES") to a shipped language. */
export function normalizeLanguage(tag: string | null | undefined): SupportedLanguage | null {
  if (!tag) return null
  const value = tag.trim().toLowerCase()
  if (!value) return null
  if (value.startsWith('zh-hant') || /(^|[-_])(tw|hk|mo)([-_]|$)/.test(value)) return 'zh-Hant'
  if (value.startsWith('pt')) return 'pt-BR'
  if (value.startsWith('zh')) return 'zh-Hans'
  const primary = value.split(/[-_]/)[0] ?? ''

  return LANGUAGE_BY_TAG[primary] ?? null
}

/** Best shipped language for an Accept-Language header, or null when none fits. */
export function languageFromAcceptLanguage(
  header: string | null | undefined,
): SupportedLanguage | null {
  if (!header) return null
  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';')
      const quality = params.map((param) => param.trim()).find((param) => param.startsWith('q='))
      const weight = quality ? Number(quality.slice(2)) : 1

      return { tag: tag ?? '', weight: Number.isFinite(weight) ? weight : 0, index }
    })
    .filter((entry) => entry.tag && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)

  for (const { tag } of ranked) {
    const language = normalizeLanguage(tag)

    if (language) return language
  }

  return null
}

/**
 * The language a request's answers are written in: the account's saved
 * language when the caller is signed in, else the client-sent locale
 * (X-Atlas-Locale, then Accept-Language), else English — the copy the server
 * used before this existed.
 */
export function resolveLanguage(input: {
  accountLanguage?: string | null
  acceptLanguage?: string | null
  atlasLocale?: string | null
}): SupportedLanguage {
  return (
    normalizeLanguage(input.accountLanguage) ??
    normalizeLanguage(input.atlasLocale) ??
    languageFromAcceptLanguage(input.acceptLanguage) ??
    'en'
  )
}

type Copy = Record<SupportedLanguage, string>

// `any` entries are applied by code alone (the message varies per throw site
// but the meaning does not); the rest only when the original matches the
// English canonical, so parametrized messages keep their detail in English
// instead of being silently replaced by a generic translation.
type ErrorCopy = ({ match: 'any' } & Copy) | ({ match: 'exact'; en: string } & Copy)

export const ERROR_COPY: Record<string, ErrorCopy> = {
  invalid_credentials: {
    match: 'exact',
    en: 'Incorrect email or password',
    'pt-BR': 'E-mail ou senha incorretos.',
    es: 'Correo electrónico o contraseña incorrectos.',
    fr: 'E-mail ou mot de passe incorrect.',
    id: 'Email atau kata sandi salah.',
    ja: 'メールアドレスまたはパスワードが正しくありません。',
    ko: '이메일 또는 비밀번호가 올바르지 않습니다.',
    th: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'zh-Hans': '邮箱或密码不正确。',
    'zh-Hant': '電子郵件或密碼不正確。',
  },
  otp_invalid: {
    match: 'exact',
    en: 'Incorrect or expired code',
    'pt-BR': 'Código incorreto ou expirado.',
    es: 'Código incorrecto o caducado.',
    fr: 'Code incorrect ou expiré.',
    id: 'Kode salah atau kedaluwarsa.',
    ja: 'コードが正しくないか、期限切れです。',
    ko: '코드가 올바르지 않거나 만료되었습니다.',
    th: 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว',
    'zh-Hans': '代码不正确或已过期。',
    'zh-Hant': '代碼不正確或已過期。',
  },
  otp_cooldown: {
    match: 'exact',
    en: 'Too many codes requested — try again later',
    'pt-BR': 'Muitos códigos pedidos seguidos. Tente de novo mais tarde.',
    es: 'Pediste demasiados códigos seguidos. Inténtalo de nuevo más tarde.',
    fr: 'Trop de codes demandés à la suite. Réessaie plus tard.',
    id: 'Terlalu banyak permintaan kode. Coba lagi nanti.',
    ja: 'コードのリクエストが多すぎます。後で再試行してください。',
    ko: '코드 요청이 너무 많습니다. 나중에 다시 시도하세요.',
    th: 'ขอรหัสบ่อยเกินไป โปรดลองอีกครั้งภายหลัง',
    'zh-Hans': '请求的代码过多。请稍后再试。',
    'zh-Hant': '請求的代碼過多。請稍後再試。',
  },
  unauthorized: {
    match: 'any',
    en: 'Invalid or expired session. Sign in again.',
    'pt-BR': 'Sessão inválida ou expirada. Entre de novo.',
    es: 'Sesión inválida o caducada. Vuelve a iniciar sesión.',
    fr: 'Session invalide ou expirée. Reconnecte-toi.',
    id: 'Sesi tidak valid atau kedaluwarsa. Masuk lagi.',
    ja: 'セッションが無効か期限切れです。再度サインインしてください。',
    ko: '세션이 유효하지 않거나 만료되었습니다. 다시 로그인하세요.',
    th: 'เซสชันไม่ถูกต้องหรือหมดอายุ โปรดเข้าสู่ระบบอีกครั้ง',
    'zh-Hans': '会话无效或已过期。请重新登录。',
    'zh-Hant': '工作階段無效或已過期。請重新登入。',
  },
  forbidden: {
    match: 'exact',
    en: 'You are not a member of this team',
    'pt-BR': 'Você não faz parte desta equipe.',
    es: 'No formas parte de este equipo.',
    fr: 'Tu ne fais pas partie de cette équipe.',
    id: 'Kamu bukan anggota tim ini.',
    ja: 'このチームのメンバーではありません。',
    ko: '이 팀의 구성원이 아닙니다.',
    th: 'คุณไม่ได้เป็นสมาชิกของทีมนี้',
    'zh-Hans': '你不是此团队的成员。',
    'zh-Hant': '你不是此團隊的成員。',
  },
  validation_error: {
    match: 'exact',
    en: 'Invalid input',
    'pt-BR': 'Dados inválidos. Confira o que você preencheu e tente de novo.',
    es: 'Datos no válidos. Revisa lo que escribiste e inténtalo de nuevo.',
    fr: 'Données invalides. Vérifie ta saisie et réessaie.',
    id: 'Input tidak valid. Periksa isianmu dan coba lagi.',
    ja: '入力が無効です。入力内容を確認して再試行してください。',
    ko: '입력값이 유효하지 않습니다. 입력한 내용을 확인하고 다시 시도하세요.',
    th: 'ข้อมูลไม่ถูกต้อง โปรดตรวจสอบและลองอีกครั้ง',
    'zh-Hans': '输入无效。请检查后重试。',
    'zh-Hant': '輸入無效。請檢查後重試。',
  },
  internal_error: {
    match: 'exact',
    en: 'Internal server error',
    'pt-BR': 'Erro no servidor. Tente de novo mais tarde.',
    es: 'Error del servidor. Inténtalo de nuevo más tarde.',
    fr: 'Erreur du serveur. Réessaie plus tard.',
    id: 'Kesalahan server. Coba lagi nanti.',
    ja: 'サーバーエラーが発生しました。後で再試行してください。',
    ko: '서버 오류가 발생했습니다. 나중에 다시 시도하세요.',
    th: 'เกิดข้อผิดพลาดของเซิร์ฟเวอร์ โปรดลองอีกครั้งภายหลัง',
    'zh-Hans': '服务器出错。请稍后再试。',
    'zh-Hant': '伺服器發生錯誤。請稍後再試。',
  },
  runtime_offline: {
    match: 'any',
    en: 'The computer is offline. Open it and try again.',
    'pt-BR': 'O computador está offline. Abra-o e tente de novo.',
    es: 'La computadora está apagada. Ábrela e inténtalo de nuevo.',
    fr: 'L’ordinateur est hors ligne. Ouvre-le et réessaie.',
    id: 'Komputer offline. Buka dan coba lagi.',
    ja: 'コンピューターがオフラインです。起動して再試行してください。',
    ko: '컴퓨터가 오프라인입니다. 켜고 다시 시도하세요.',
    th: 'คอมพิวเตอร์ออฟไลน์อยู่ เปิดเครื่องแล้วลองอีกครั้ง',
    'zh-Hans': '计算机已离线。请打开后重试。',
    'zh-Hant': '電腦已離線。請開啟後重試。',
  },
  sign_in_failed: {
    match: 'exact',
    en: 'Sign-in failed. Use your existing sign-in method or try again.',
    'pt-BR': 'Não foi possível entrar. Use a forma de entrar que você já usa ou tente de novo.',
    es: 'No se pudo iniciar sesión. Usa el método que ya usas o inténtalo de nuevo.',
    fr: 'Connexion impossible. Utilise ta méthode habituelle ou réessaie.',
    id: 'Gagal masuk. Gunakan cara masuk yang biasa atau coba lagi.',
    ja: 'サインインできませんでした。通常の方法を使うか、再試行してください。',
    ko: '로그인하지 못했습니다. 평소 사용하는 방법으로 로그인하거나 다시 시도하세요.',
    th: 'เข้าสู่ระบบไม่สำเร็จ ใช้วิธีที่เคยใช้หรือลองอีกครั้ง',
    'zh-Hans': '登录失败。请使用原有登录方式或重试。',
    'zh-Hant': '登入失敗。請使用原有登入方式或重試。',
  },
  account_exists: {
    match: 'exact',
    en: 'Use your existing sign-in method',
    'pt-BR': 'Use a forma de entrar que você já usa.',
    es: 'Usa el método de inicio de sesión que ya usas.',
    fr: 'Utilise la méthode de connexion que tu utilises déjà.',
    id: 'Gunakan cara masuk yang sudah kamu pakai.',
    ja: '既存のサインイン方法を使用してください。',
    ko: '기존 로그인 방법을 사용하세요.',
    th: 'ใช้วิธีเข้าสู่ระบบที่เคยใช้',
    'zh-Hans': '请使用你已有的登录方式。',
    'zh-Hant': '請使用你已有的登入方式。',
  },
  invalid_state: {
    match: 'exact',
    en: 'Sign-in expired. Please try again.',
    'pt-BR': 'O login expirou. Tente de novo.',
    es: 'La sesión expiró. Inténtalo de nuevo.',
    fr: 'La connexion a expiré. Réessaie.',
    id: 'Sesi masuk kedaluwarsa. Coba lagi.',
    ja: 'サインインの期限が切れました。再試行してください。',
    ko: '로그인이 만료되었습니다. 다시 시도하세요.',
    th: 'การเข้าสู่ระบบหมดอายุ โปรดลองอีกครั้ง',
    'zh-Hans': '登录已过期。请重试。',
    'zh-Hant': '登入已過期。請重試。',
  },
  invalid_handle: {
    match: 'exact',
    en: 'Start sign-in again from the app',
    'pt-BR': 'Comece o login de novo pelo app.',
    es: 'Vuelve a iniciar sesión desde la aplicación.',
    fr: 'Recommence la connexion depuis l’application.',
    id: 'Mulai masuk lagi dari aplikasi.',
    ja: 'アプリから再度サインインしてください。',
    ko: '앱에서 다시 로그인을 시작하세요.',
    th: 'เริ่มเข้าสู่ระบบอีกครั้งจากแอป',
    'zh-Hans': '请从应用重新开始登录。',
    'zh-Hant': '請從應用程式重新開始登入。',
  },
  invalid_mfa_code: {
    match: 'exact',
    en: 'That code is not valid',
    'pt-BR': 'Esse código não é válido.',
    es: 'Ese código no es válido.',
    fr: 'Ce code n’est pas valide.',
    id: 'Kode itu tidak valid.',
    ja: 'そのコードは無効です。',
    ko: '코드가 유효하지 않습니다.',
    th: 'รหัสนั้นไม่ถูกต้อง',
    'zh-Hans': '该代码无效。',
    'zh-Hant': '該代碼無效。',
  },
  mfa_challenge_expired: {
    match: 'exact',
    en: 'This sign-in has expired. Sign in again.',
    'pt-BR': 'Este login expirou. Entre de novo.',
    es: 'Este inicio de sesión caducó. Inicia sesión de nuevo.',
    fr: 'Cette connexion a expiré. Reconnecte-toi.',
    id: 'Sesi masuk ini kedaluwarsa. Masuk lagi.',
    ja: 'このサインインは期限切れです。再度サインインしてください。',
    ko: '이 로그인이 만료되었습니다. 다시 로그인하세요.',
    th: 'การเข้าสู่ระบบนี้หมดอายุแล้ว โปรดเข้าสู่ระบบอีกครั้ง',
    'zh-Hans': '此登录已过期。请重新登录。',
    'zh-Hant': '此登入已過期。請重新登入。',
  },
  rate_limited: {
    match: 'exact',
    en: 'Too many attempts; wait a few minutes',
    'pt-BR': 'Muitas tentativas. Aguarde alguns minutos.',
    es: 'Demasiados intentos. Espera unos minutos.',
    fr: 'Trop de tentatives. Attends quelques minutes.',
    id: 'Terlalu banyak percobaan. Tunggu beberapa menit.',
    ja: '試行回数が多すぎます。数分待ってください。',
    ko: '시도가 너무 많습니다. 몇 분 기다린 후 다시 시도하세요.',
    th: 'ลองหลายครั้งเกินไป โปรดรอสองสามนาที',
    'zh-Hans': '尝试次数过多。请等待几分钟。',
    'zh-Hant': '嘗試次數過多。請等待幾分鐘。',
  },
  user_not_found: {
    match: 'exact',
    en: 'Your account no longer exists',
    'pt-BR': 'Sua conta não existe mais.',
    es: 'Tu cuenta ya no existe.',
    fr: 'Ton compte n’existe plus.',
    id: 'Akunmu sudah tidak ada.',
    ja: 'アカウントは存在しません。',
    ko: '계정이 더 이상 존재하지 않습니다.',
    th: 'บัญชีของคุณไม่มีอยู่แล้ว',
    'zh-Hans': '你的账户已不存在。',
    'zh-Hant': '你的帳戶已不存在。',
  },
  username_taken: {
    match: 'exact',
    en: 'This username is already in use',
    'pt-BR': 'Este nome de usuário já está em uso.',
    es: 'Este nombre de usuario ya está en uso.',
    fr: 'Ce nom d’utilisateur est déjà utilisé.',
    id: 'Nama pengguna ini sudah dipakai.',
    ja: 'このユーザー名は既に使用されています。',
    ko: '이 사용자 이름은 이미 사용 중입니다.',
    th: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว',
    'zh-Hans': '该用户名已被使用。',
    'zh-Hant': '該使用者名稱已被使用。',
  },
  invalid_user_code: {
    match: 'exact',
    en: 'This code is wrong or has expired',
    'pt-BR': 'Este código está incorreto ou expirou.',
    es: 'Este código es incorrecto o ha caducado.',
    fr: 'Ce code est incorrect ou expiré.',
    id: 'Kode ini salah atau kedaluwarsa.',
    ja: 'このコードは正しくないか、期限切れです。',
    ko: '코드가 올바르지 않거나 만료되었습니다.',
    th: 'รหัสนี้ไม่ถูกต้องหรือหมดอายุแล้ว',
    'zh-Hans': '此代码不正确或已过期。',
    'zh-Hant': '此代碼不正確或已過期。',
  },
  email_not_configured: {
    match: 'exact',
    en: 'Email sign-in is not available on this server',
    'pt-BR': 'Entrar por e-mail não está disponível neste servidor.',
    es: 'El inicio de sesión por correo no está disponible en este servidor.',
    fr: 'La connexion par e-mail n’est pas disponible sur ce serveur.',
    id: 'Masuk dengan email tidak tersedia di server ini.',
    ja: 'このサーバーではメールサインインは利用できません。',
    ko: '이 서버에서는 이메일 로그인을 사용할 수 없습니다.',
    th: 'การเข้าสู่ระบบด้วยอีเมลไม่พร้อมใช้งานบนเซิร์ฟเวอร์นี้',
    'zh-Hans': '此服务器不支持邮箱登录。',
    'zh-Hant': '此伺服器不支援電子郵件登入。',
  },
  session_required: {
    match: 'exact',
    en: 'Sign in again to continue',
    'pt-BR': 'Entre de novo para continuar.',
    es: 'Inicia sesión de nuevo para continuar.',
    fr: 'Reconnecte-toi pour continuer.',
    id: 'Masuk lagi untuk melanjutkan.',
    ja: '続けるには再度サインインしてください。',
    ko: '계속하려면 다시 로그인하세요.',
    th: 'โปรดเข้าสู่ระบบอีกครั้งเพื่อดำเนินการต่อ',
    'zh-Hans': '请重新登录以继续。',
    'zh-Hant': '請重新登入以繼續。',
  },
  ai_consent_required: {
    match: 'exact',
    en: 'Review and accept the current AI data sharing notice in the app before using AI features',
    'pt-BR':
      'Revise e aceite o aviso atual de compartilhamento de dados com IA no app antes de usar os recursos de IA.',
    es: 'Revisa y acepta el aviso actual de uso compartido de datos de IA en la aplicación antes de usar las funciones de IA.',
    fr: 'Consulte et accepte l’avis actuel de partage de données d’IA dans l’application avant d’utiliser les fonctions d’IA.',
    id: 'Tinjau dan setujui pemberitahuan berbagi data AI saat ini di aplikasi sebelum menggunakan fitur AI.',
    ja: 'AI機能を使用する前に、アプリ内の現在のAIデータ共有に関する通知を確認して同意してください。',
    ko: 'AI 기능을 사용하기 전에 앱의 현재 AI 데이터 공유 고지를 확인하고 동의하세요.',
    th: 'โปรดตรวจสอบและยอมรับประกาศการแชร์ข้อมูล AI ปัจจุบันในแอปก่อนใช้ฟีเจอร์ AI',
    'zh-Hans': '在使用 AI 功能前，请在应用内查看并接受当前的 AI 数据共享声明。',
    'zh-Hant': '在使用 AI 功能前，請在應用程式內查看並接受目前的 AI 資料共享聲明。',
  },
}

const FORBIDDEN_ROLES_COPY: Copy = {
  en: 'Requires one of: {roles}.',
  'pt-BR': 'Requer uma destas funções: {roles}.',
  es: 'Requiere uno de estos roles: {roles}.',
  fr: 'Nécessite l’un de ces rôles : {roles}.',
  id: 'Memerlukan salah satu peran: {roles}.',
  ja: '次のいずれかの権限が必要です: {roles}',
  ko: '다음 역할 중 하나가 필요합니다: {roles}',
  th: 'ต้องการบทบาทใดบทบาทหนึ่งต่อไปนี้: {roles}',
  'zh-Hans': '需要以下角色之一：{roles}',
  'zh-Hant': '需要以下角色之一：{roles}',
}

/** Every error code this catalog localizes (the client-side roadmap, MEP-402). */
export const LOCALIZED_ERROR_CODES = Object.keys(ERROR_COPY)

/**
 * The message to send for `code`: the localized copy when the catalog covers
 * this exact message (or the code is marked `any`), else the original
 * message untouched so older clients and parametrized detail keep working.
 */
export function localizedErrorMessage(
  code: string,
  original: string,
  language: SupportedLanguage,
): string {
  if (code === 'forbidden' && original.startsWith('Requires one of: ')) {
    return FORBIDDEN_ROLES_COPY[language].replace(
      '{roles}',
      original.slice('Requires one of: '.length),
    )
  }
  const entry = ERROR_COPY[code]

  if (!entry) return original
  if (entry.match === 'exact' && original !== entry.en) return original

  return entry[language]
}

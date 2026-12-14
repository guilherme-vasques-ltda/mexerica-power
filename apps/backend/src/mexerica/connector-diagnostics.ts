import { PLUGINS_BRAND_NAME, pluginsBrandText } from './brand'
import { normalizeLanguage } from './error-copy'

import type { SupportedLanguage } from './error-copy'

const categories = [
  'auth_expired',
  'forbidden',
  'rate_limited',
  'unreachable',
  'misconfigured',
  'policy_refusal',
  'outcome_unknown',
] as const

type Category = (typeof categories)[number]
type Copy = Record<
  SupportedLanguage,
  readonly [string, string, string, string, string, string, string]
>

const messages: Copy = {
  en: [
    'This app needs authorization.',
    'This app refused access.',
    'This app received too many requests. Try the connection later.',
    'Could not reach this app.',
    'Check the configuration for this app.',
    'The current permissions do not allow this action.',
    'The action may have run. Check the result before trying again.',
  ],
  'pt-BR': [
    'Este app precisa de autorização.',
    'Este app recusou a solicitação de acesso.',
    'Este app recebeu solicitações demais. Verifique a conexão mais tarde.',
    'Não foi possível acessar este app.',
    'Confira a configuração deste app.',
    'As permissões atuais não permitem esta ação.',
    'A ação pode ter sido executada. Confira o resultado antes de tentar novamente.',
  ],
  es: [
    'Esta app necesita autorización.',
    'Esta app denegó el acceso.',
    'Esta app recibió demasiadas solicitudes. Comprueba la conexión más tarde.',
    'No se pudo acceder a esta app.',
    'Comprueba la configuración de esta app.',
    'Los permisos actuales no permiten esta acción.',
    'Es posible que la acción se haya ejecutado. Comprueba el resultado antes de repetirla.',
  ],
  fr: [
    'Cette application nécessite une autorisation.',
    'Cette application a refusé l’accès.',
    'Cette application a reçu trop de requêtes. Réessayez la connexion plus tard.',
    'Impossible de joindre cette application.',
    'Vérifiez la configuration de cette application.',
    'Les autorisations actuelles ne permettent pas cette action.',
    'L’action a peut-être été exécutée. Vérifiez le résultat avant de réessayer.',
  ],
  id: [
    'Aplikasi ini memerlukan otorisasi.',
    'Aplikasi ini menolak akses.',
    'Aplikasi ini menerima terlalu banyak permintaan. Coba koneksi nanti.',
    'Tidak dapat menjangkau aplikasi ini.',
    'Periksa konfigurasi aplikasi ini.',
    'Izin saat ini tidak mengizinkan tindakan ini.',
    'Tindakan mungkin sudah berjalan. Periksa hasilnya sebelum mencoba lagi.',
  ],
  ja: [
    'このアプリには認証が必要です。',
    'このアプリはアクセスを拒否しました。',
    'このアプリへのリクエストが多すぎます。後でもう一度接続を確認してください。',
    'このアプリに接続できませんでした。',
    'このアプリの設定を確認してください。',
    '現在の権限ではこの操作は許可されていません。',
    '操作が実行された可能性があります。再試行する前に結果を確認してください。',
  ],
  ko: [
    '이 앱에는 인증이 필요합니다.',
    '이 앱에서 액세스를 거부했습니다.',
    '이 앱에 요청이 너무 많습니다. 나중에 연결을 확인하세요.',
    '이 앱에 연결할 수 없습니다.',
    '이 앱의 설정을 확인하세요.',
    '현재 권한으로는 이 작업을 할 수 없습니다.',
    '작업이 실행되었을 수 있습니다. 다시 시도하기 전에 결과를 확인하세요.',
  ],
  th: [
    'แอปนี้ต้องได้รับการอนุญาต',
    'แอปนี้ปฏิเสธการเข้าถึง',
    'แอปนี้ได้รับคำขอมากเกินไป โปรดตรวจสอบการเชื่อมต่ออีกครั้งในภายหลัง',
    'ไม่สามารถเชื่อมต่อแอปนี้ได้',
    'ตรวจสอบการตั้งค่าของแอปนี้',
    'สิทธิ์ปัจจุบันไม่อนุญาตให้ทำรายการนี้',
    'รายการอาจดำเนินการไปแล้ว ตรวจสอบผลก่อนลองอีกครั้ง',
  ],
  'zh-Hans': [
    '此应用需要授权。',
    '此应用拒绝了访问。',
    '此应用收到的请求过多，请稍后检查连接。',
    '无法连接到此应用。',
    '请检查此应用的配置。',
    '当前权限不允许执行此操作。',
    '操作可能已经执行。重试前请检查结果。',
  ],
  'zh-Hant': [
    '此應用程式需要授權。',
    '此應用程式拒絕了存取。',
    '此應用程式收到的請求過多，請稍後檢查連線。',
    '無法連線至此應用程式。',
    '請檢查此應用程式的設定。',
    '目前的權限不允許執行此操作。',
    '操作可能已經執行。重試前請檢查結果。',
  ],
}

export type ConnectorFailureDiagnostic = {
  version: 1
  provider: 'mcp' | 'mexerica_plugins'
  appName: string
  connectionId?: string
  shared?: true
  httpStatus?: number
  category: Category
  userMessage: string
  retryable: boolean
  reconnectable: boolean
  probeAt: string
}

function categoryFor(httpStatus?: number): Category {
  if (httpStatus === 401) return 'auth_expired'
  if (httpStatus === 403) return 'forbidden'
  if (httpStatus === 429) return 'rate_limited'
  if (!httpStatus || httpStatus === 408 || httpStatus >= 500) return 'unreachable'

  return 'misconfigured'
}

export function connectorAppName(provider: ConnectorFailureDiagnostic['provider'], value: string) {
  const name = pluginsBrandText(value)

  return /^[\p{L}\p{N} ._+&()-]{1,100}$/u.test(name) && name.trim()
    ? name
    : provider === 'mcp'
      ? 'MCP'
      : PLUGINS_BRAND_NAME
}

export function connectorDiagnostic(input: {
  provider: ConnectorFailureDiagnostic['provider']
  appName: string
  connectionId?: string
  shared?: true
  httpStatus?: number
  locale?: string | null
  category?: Category
  mayProbe?: boolean
  mayReconnect?: boolean
}): ConnectorFailureDiagnostic {
  const category = input.category ?? categoryFor(input.httpStatus)
  const index = categories.indexOf(category)
  const language = normalizeLanguage(input.locale) ?? 'en'

  return {
    version: 1,
    provider: input.provider,
    appName: connectorAppName(input.provider, input.appName),
    ...(input.connectionId && !input.shared ? { connectionId: input.connectionId } : {}),
    ...(input.shared ? { shared: true } : {}),
    ...(input.httpStatus ? { httpStatus: input.httpStatus } : {}),
    category,
    userMessage: messages[language][index]!,
    retryable: Boolean(
      input.mayProbe &&
      (category === 'rate_limited' ||
        category === 'unreachable' ||
        category === 'outcome_unknown' ||
        (input.provider === 'mexerica_plugins' && category === 'auth_expired')),
    ),
    reconnectable: Boolean(input.mayReconnect && category === 'auth_expired'),
    probeAt: new Date().toISOString(),
  }
}

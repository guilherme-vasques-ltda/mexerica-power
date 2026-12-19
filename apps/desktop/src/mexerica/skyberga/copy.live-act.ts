import type { Locale } from '../../i18n/languages.ts'

// What Live and the Act mode do on their own, in every app locale (English key).
export const LIVE_ACT_PT_BR = {
  'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
    'Aqui o Live age direto: clica, digita e troca de app por você. Ele para e pede você só em campo de senha, no Cofre e em pagamento.',
  'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
    'Se você trocar de janela ou app, o Live passa a ver a nova e mandá-la ao provedor, sem perguntar de novo.',
  'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
    'Desligado, o Skyberga só mostra. Ligado, as sessões começam em Agir, e você pode trocar para Mostre-me ou Segundo plano.',
} as const

export type LiveActKey = keyof typeof LIVE_ACT_PT_BR

export const LIVE_ACT_LOCALES: Record<Exclude<Locale, 'en'>, Record<LiveActKey, string>> = {
  'pt-BR': LIVE_ACT_PT_BR,
  es: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Aquí Live actúa por su cuenta: hace clic, escribe y cambia de app por ti. Solo se detiene y te pide en campos de contraseña, la Bóveda y pagos.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Si cambias a otra ventana o app, Live pasa a ver la nueva y enviarla al proveedor, sin volver a preguntar.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Apagado, Skyberga solo muestra. Encendido, las sesiones empiezan en Act y puedes cambiar a Show me o Background.',
  },
  fr: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Ici, Live agit seul : il clique, tape et change d’app pour vous. Il s’arrête et vous demande seulement sur un champ de mot de passe, le Coffre et un paiement.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Si vous passez à une autre fenêtre ou app, Live voit la nouvelle et l’envoie au fournisseur, sans redemander.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Désactivé, Skyberga montre seulement. Activé, les sessions commencent en Act, et vous pouvez passer à Show me ou Background.',
  },
  'zh-TW': {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Live 會在這裡直接操作：替你點按、輸入和切換 App。只有在密碼欄位、保險庫和付款時才會停下來問你。',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      '如果你切換到其他視窗或 App，Live 會改看新的視窗並傳給供應商，不會再問一次。',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '關閉時，Skyberga 只會指出。開啟時，工作階段從 Act 開始，你可以切換到 Show me 或 Background。',
  },
  'zh-CN': {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Live 会在这里直接操作：替你点击、输入和切换应用。只有在密码字段、保险库和付款时才会停下来问你。',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      '如果你切换到其他窗口或应用，Live 会改看新的窗口并发送给提供商，不会再问一次。',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '关闭时，Skyberga 只会指出。开启时，会话从 Act 开始，你可以切换到 Show me 或 Background。',
  },
  ja: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'ここでは Live が自分で操作します。クリック、入力、アプリの切り替えを代わりに行います。止まって確認するのは、パスワード欄、ボールト、支払いのときだけです。',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      '別のウィンドウやアプリに切り替えると、Live は新しい画面を見てプロバイダに送ります。もう一度は確認しません。',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'オフのとき、Skyberga は示すだけです。オンのとき、セッションは Act で始まり、Show me や Background に切り替えられます。',
  },
  ko: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      '여기서 Live는 직접 작업합니다. 대신 클릭하고, 입력하고, 앱을 전환합니다. 비밀번호 입력란, 보관함, 결제에서만 멈추고 확인을 요청합니다.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      '다른 창이나 앱으로 전환하면 Live가 새 창을 보고 제공자에게 보냅니다. 다시 묻지 않습니다.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '끄면 Skyberga는 보여 주기만 합니다. 켜면 세션이 Act로 시작하고, Show me나 Background로 바꿀 수 있습니다.',
  },
  th: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'ที่นี่ Live ทำงานเองได้เลย: คลิก พิมพ์ และสลับแอปแทนคุณ จะหยุดและถามคุณเฉพาะที่ช่องรหัสผ่าน ห้องนิรภัย และการชำระเงิน',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'ถ้าคุณสลับไปหน้าต่างหรือแอปอื่น Live จะเห็นหน้าต่างใหม่และส่งให้ผู้ให้บริการ โดยไม่ถามซ้ำ',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'เมื่อปิด Skyberga จะแค่ชี้ให้ดู เมื่อเปิด เซสชันจะเริ่มที่ Act และคุณสลับเป็น Show me หรือ Background ได้',
  },
  id: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Di sini Live bertindak sendiri: mengeklik, mengetik, dan berpindah aplikasi untuk Anda. Live berhenti dan meminta Anda hanya di kolom kata sandi, Vault, dan pembayaran.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Jika Anda pindah ke jendela atau aplikasi lain, Live melihat yang baru dan mengirimkannya ke penyedia, tanpa bertanya lagi.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Mati, Skyberga hanya menunjukkan. Nyala, sesi dimulai di Act, dan Anda bisa beralih ke Show me atau Background.',
  },
}

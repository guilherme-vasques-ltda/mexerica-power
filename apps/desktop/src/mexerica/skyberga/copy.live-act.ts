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
  'es-AR': {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Acá Live actúa por su cuenta: hace clic, escribe y cambia de app por vos. Solo frena y te pregunta en campos de contraseña, la Bóveda y pagos.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Si cambiás a otra ventana o app, Live pasa a ver la nueva y enviarla al proveedor, sin volver a preguntar.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Apagado, Skyberga solo muestra. Encendido, las sesiones empiezan en Act y podés cambiar a Show me o Background.',
  },
  'pt-PT': {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Aqui o Live age sozinho: clica, escreve e muda de app por si. Só para e lhe pede em campos de palavra-passe, no Cofre e em pagamentos.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Se mudar para outra janela ou app, o Live passa a ver a nova e a enviá-la ao fornecedor, sem perguntar novamente.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Desativado, o Skyberga apenas mostra. Ativado, as sessões começam em Act e pode mudar para Show me ou Background.',
  },
  hi: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'यहाँ Live खुद काम करता है: यह आपके लिए क्लिक करता है, टाइप करता है और ऐप बदलता है। यह सिर्फ़ पासवर्ड फ़ील्ड, वॉल्ट और भुगतान पर रुककर आपसे पूछता है।',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'यदि आप किसी दूसरी विंडो या ऐप पर जाते हैं, तो Live नई विंडो देखता है और दोबारा पूछे बिना उसे प्रदाता को भेज देता है।',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'बंद होने पर, Skyberga केवल दिखाता है। चालू होने पर, सत्र Act में शुरू होते हैं और आप Show me या Background पर बदल सकते हैं।',
  },
  it: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Qui Live agisce da solo: fa clic, scrive e cambia app per te. Si ferma e ti chiede solo nei campi password, nella Cassaforte e nei pagamenti.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Se passi a un’altra finestra o app, Live vede la nuova e la invia al provider, senza chiedere di nuovo.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Disattivato, Skyberga mostra soltanto. Attivato, le sessioni iniziano in Act e puoi passare a Show me o Background.',
  },
  bn: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'এখানে Live নিজেই কাজ করে: আপনার হয়ে ক্লিক করে, টাইপ করে এবং অ্যাপ বদলায়। শুধু পাসওয়ার্ড ক্ষেত্র, ভল্ট ও পেমেন্টে থেমে আপনাকে জিজ্ঞেস করে।',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'আপনি অন্য উইন্ডো বা অ্যাপে গেলে, Live নতুনটি দেখে এবং আবার না জিজ্ঞেস করেই প্রদানকারীর কাছে পাঠায়।',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'বন্ধ থাকলে Skyberga শুধু দেখায়। চালু থাকলে সেশন Act-এ শুরু হয় এবং আপনি Show me বা Background-এ যেতে পারেন।',
  },
  ru: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Здесь Live действует сам: нажимает, печатает и переключает приложения за вас. Он останавливается и спрашивает только на полях пароля, в Хранилище и при оплате.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Если переключиться на другое окно или приложение, Live видит новое и отправляет его провайдеру без повторного вопроса.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Когда выключено, Skyberga только показывает. Когда включено, сессии начинаются в Act, и можно переключиться на Show me или Background.',
  },
  ur: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'یہاں Live خود کام کرتا ہے: یہ آپ کے لیے کلک کرتا ہے، ٹائپ کرتا ہے اور ایپس بدلتا ہے۔ یہ صرف پاس ورڈ فیلڈ، والٹ اور ادائیگی پر رک کر آپ سے پوچھتا ہے۔',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'اگر آپ کسی دوسری ونڈو یا ایپ پر جائیں، تو Live نئی ونڈو دیکھتا ہے اور دوبارہ پوچھے بغیر فراہم کنندہ کو بھیج دیتا ہے۔',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'بند ہونے پر Skyberga صرف دکھاتا ہے۔ آن ہونے پر سیشن Act میں شروع ہوتے ہیں اور آپ Show me یا Background پر بدل سکتے ہیں۔',
  },
  gn: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Ko’ápe Live ojapo ha’eñohápe: oklika, ohaikuaáva ha omoambue app nderehehápe. Opyta ha oporandu ñe’ẽñemi renda, Ryru ha ñehepýpe añoite.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Ereko ramo ambue ventana térã app, Live ohecha pe pyahu ha omondo ome’ẽvape, oporanduve’ỹre.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Ogue ramo, Skyberga ohechaukánte. Omyendy ramo, ñemongeta oñepyrũ Act-pe ha ikatu emoambue Show me térã Background-pe.',
  },
  de: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Hier handelt Live selbstständig: Es klickt, tippt und wechselt Apps für dich. Es stoppt und fragt nur bei Passwortfeldern, im Tresor und bei Zahlungen.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Wenn du zu einem anderen Fenster oder einer anderen App wechselst, sieht Live das neue Fenster und sendet es ohne erneute Nachfrage an den Anbieter.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Aus: Skyberga zeigt nur. Ein: Sitzungen starten in Act, und du kannst zu Show me oder Background wechseln.',
  },
  pl: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Tutaj Live działa samodzielnie: klika, pisze i przełącza aplikacje za ciebie. Zatrzymuje się i pyta tylko przy polach haseł, w Sejfie i przy płatnościach.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Jeśli przełączysz się na inne okno lub aplikację, Live zobaczy nowe i wyśle je do dostawcy bez ponownego pytania.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Wyłączone: Skyberga tylko pokazuje. Włączone: sesje zaczynają się w trybie Act i możesz przełączyć na Show me lub Background.',
  },
  uk: {
    'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.':
      'Тут Live діє самостійно: натискає, друкує та перемикає застосунки за вас. Він зупиняється й питає лише в полях пароля, у Сховищі та під час оплати.',
    'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.':
      'Якщо перемкнутися на інше вікно чи застосунок, Live бачить нове й надсилає його постачальнику без повторного запиту.',
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Коли вимкнено, Skyberga лише показує. Коли ввімкнено, сесії починаються в Act, і ви можете перемкнутися на Show me або Background.',
  },
}

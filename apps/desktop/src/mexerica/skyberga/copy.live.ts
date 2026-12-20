import type { Locale } from '../../i18n/languages.ts'

export const LIVE_AVAILABILITY = {
  en: { setup: 'Available · setup required', off: 'Skyberga is off' },
  'pt-BR': { setup: 'Disponível · falta configurar', off: 'Skyberga desligado' },
  es: { setup: 'Disponible · falta configurar', off: 'Skyberga desactivado' },
  fr: { setup: 'Disponible · à configurer', off: 'Skyberga est désactivé' },
  'zh-TW': { setup: '可用 · 尚待設定', off: 'Skyberga 已關閉' },
  'zh-CN': { setup: '可用 · 尚待设置', off: 'Skyberga 已关闭' },
  ja: { setup: '利用可能 · 設定が必要です', off: 'Skyberga はオフです' },
  ko: { setup: '사용 가능 · 설정 필요', off: 'Skyberga 꺼짐' },
  th: { setup: 'พร้อมใช้งาน · ต้องตั้งค่า', off: 'ปิด Skyberga อยู่' },
  id: { setup: 'Tersedia · perlu dikonfigurasi', off: 'Skyberga dinonaktifkan' },
  'es-AR': { setup: 'Disponible · falta configurar', off: 'Skyberga desactivado' },
  'pt-PT': { setup: 'Disponível · falta configurar', off: 'Skyberga desativado' },
  hi: { setup: 'उपलब्ध · सेटअप ज़रूरी है', off: 'Skyberga बंद है' },
  it: { setup: 'Disponibile · configurazione richiesta', off: 'Skyberga è disattivato' },
  bn: { setup: 'উপলব্ধ · সেটআপ প্রয়োজন', off: 'Skyberga বন্ধ আছে' },
  ru: { setup: 'Доступно · нужна настройка', off: 'Skyberga выключен' },
  ur: { setup: 'دستیاب · سیٹ اپ درکار ہے', off: 'Skyberga بند ہے' },
  gn: { setup: 'Oĩma · tekotevẽ oñemohenda', off: 'Skyberga ogue' },
  de: { setup: 'Verfügbar · Einrichtung nötig', off: 'Skyberga ist aus' },
  pl: { setup: 'Dostępne · wymaga konfiguracji', off: 'Skyberga wyłączony' },
  uk: { setup: 'Доступно · потрібне налаштування', off: 'Skyberga вимкнено' },
} satisfies Record<Locale, { setup: string; off: string }>

// Skyberga's texts for Live mode, contract 1.4 (English key, pt-BR beside it): the microphone
// and the screen sent live to one provider the person chose, and every way that can pause or
// fail. See `copy.hud.ts`.
export const LIVE_PT_BR = {
  'Live mode': 'Modo Live',
  Live: 'Live',
  'Gemini Live': 'Gemini Live',
  'OpenAI Realtime': 'OpenAI',
  'Mexerica Cloud|live': 'Mexerica Cloud',
  'Own key|live': 'Chave própria',
  'through Mexerica Cloud': 'pelo Mexerica Cloud',
  'with your own key': 'com a sua chave',
  '{provider} · {source}': '{provider} · {source}',
  'Turn Live mode on': 'Ligar o Modo Live',
  'End Live mode': 'Encerrar o Modo Live',
  'End Live': 'Encerrar o Live',
  'Start a session to use Live mode': 'Comece uma sessão para usar o Modo Live',
  'Reading the Live settings…': 'Lendo as configurações do Live…',
  'The microphone is with Live mode': 'O microfone está com o Modo Live',
  'Live now': 'Ao vivo',
  Listening: 'Ouvindo',
  Speaking: 'Falando',
  'Connecting to {provider}…': 'Conectando ao {provider}…',
  'Nothing is being sent yet.': 'Nada está sendo enviado ainda.',
  'Microphone live': 'Microfone ao vivo',
  'Microphone off air': 'Microfone fora do ar',
  'Microphone paused': 'Microfone pausado',
  'Screen live': 'Tela ao vivo',
  'Screen off air': 'Tela fora do ar',
  'Screen paused': 'Tela pausada',
  'Mute microphone': 'Silenciar microfone',
  'Unmute microphone': 'Reativar microfone',
  'Interrupt speech': 'Interromper fala',
  'Esc interrupts the speech. Stop, or Esc twice, ends everything.':
    'Esc interrompe a fala. Parar, ou Esc duas vezes, encerra tudo.',
  'Stop, or Esc twice, ends everything.': 'Parar, ou Esc duas vezes, encerra tudo.',
  'Turn Live mode on?': 'Ligar o Modo Live?',
  'Your microphone and your screen go live to {provider}, {source}, until you stop.':
    'O seu microfone e a sua tela vão ao vivo para o {provider}, {source}, até você parar.',
  'Your microphone goes live to {provider}, {source}, until you stop.':
    'O seu microfone vai ao vivo para o {provider}, {source}, até você parar.',
  'Your screen goes live to {provider}, {source}, until you stop.':
    'A sua tela vai ao vivo para o {provider}, {source}, até você parar.',
  'Protected apps and password fields pause everything.':
    'Apps protegidos e campos de senha pausam tudo.',
  'Turn Live on': 'Ligar o Live',
  'Live mode is not set up yet': 'O Modo Live ainda não está configurado',
  'Choose the provider and what goes live in Settings › Skyberga.':
    'Escolha o provedor e o que vai ao vivo em Configurações › Skyberga.',
  'Live mode needs your permission': 'O Modo Live precisa da sua permissão',
  'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
    'Dê a permissão do Modo Live em Configurações › Skyberga.',
  'Microphone and screen are paused. Nothing is being sent.':
    'Microfone e tela estão pausados. Nada está sendo enviado.',
  'Live does not come back on its own.': 'O Live não volta sozinho.',
  'Continue Live': 'Continuar o Live',
  'The Live choice or its permission changed in Settings. Check it there first.':
    'A escolha do Live ou a permissão mudou nas Configurações. Confira lá primeiro.',
  'Live paused: protected app': 'Live pausado: app protegido',
  'You are in a protected app. Here I neither listen nor look.':
    'Você está num app protegido. Aqui eu não ouço nem olho.',
  'Live paused: password field': 'Live pausado: campo de senha',
  'A password field is in focus. Here I neither listen nor look.':
    'Um campo de senha está em foco. Aqui eu não ouço nem olho.',
  'Live paused: you interrupted': 'Live pausado: você interrompeu',
  'I stopped speaking right away.': 'Parei de falar na hora.',
  'Live paused: microphone muted': 'Live pausado: microfone silenciado',
  'With the microphone muted and no screen, nothing is live.':
    'Com o microfone silenciado e sem tela, nada está ao vivo.',
  'Live paused: I lost the window': 'Live pausado: perdi a janela',
  'The window I was following closed or changed.': 'A janela que eu acompanhava fechou ou mudou.',
  'Live paused: {provider} disconnected': 'Live pausado: o {provider} desconectou',
  'The connection to {provider} dropped. I did not switch providers.':
    'A conexão com o {provider} caiu. Não troquei de provedor.',
  'Live paused: permission withdrawn': 'Live pausado: permissão retirada',
  'You withdrew the Live mode permission in Settings.':
    'Você retirou a permissão do Modo Live em Configurações.',
  'I cannot read the state of Live mode': 'Não consigo ler o estado do Modo Live',
  'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
    'Não sei se o microfone e a tela estão sendo enviados. Pare para garantir.',
  'Stop Live': 'Parar o Live',
  'Got it': 'Entendi',
  'I did not switch providers or keys: that choice is yours alone.':
    'Não troquei de provedor nem de chave: essa escolha é só sua.',
  'Gemini Live has no key': 'Falta a chave do Google',
  'OpenAI Realtime has no key': 'Falta a chave da OpenAI',
  'Add the key in Settings, or choose Mexerica Cloud there.':
    'Adicione a chave em Configurações, ou escolha o Mexerica Cloud lá.',
  'Google refused the Gemini Live key': 'O Google recusou a chave do Gemini Live',
  'OpenAI refused the Realtime key': 'A OpenAI recusou a chave',
  'Gemini Live disconnected': 'O Gemini Live desconectou',
  'OpenAI Realtime disconnected': 'A OpenAI desconectou',
  'Live stopped. The microphone and the screen are not being sent.':
    'O Live parou. O microfone e a tela não estão sendo enviados.',
  'macOS did not allow the microphone': 'O macOS não liberou o microfone',
  'Allow the microphone for Mexerica in System Settings › Privacy & Security.':
    'Libere o microfone para o Mexerica em Ajustes do Sistema › Privacidade e Segurança.',
  'The screen is not available for Live': 'A tela não está disponível para o Live',
  'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
    'Confira a permissão de Gravação de Tela do Mexerica em Ajustes do Sistema › Privacidade e Segurança.',
  'This app is protected|live': 'Este app é protegido',
  'In this app I neither listen nor look. Nothing was sent.':
    'Neste app eu não ouço nem olho. Nada foi enviado.',
  'Password field in focus|live': 'Campo de senha em foco',
  'With a password field in focus I neither listen nor look. Leave the field and try again.':
    'Com um campo de senha em foco eu não ouço nem olho. Saia do campo e tente de novo.',
  'That request is no longer valid|live': 'Esse pedido não vale mais',
  'The session changed while the request was on its way. Nothing was done.|live':
    'A sessão mudou enquanto o pedido ia. Nada foi feito.',
  'Live mode is not allowed right now': 'O Modo Live não é permitido agora',
  'A Skyberga safety rule refused the request. Nothing was sent.':
    'Uma regra de segurança do Skyberga recusou o pedido. Nada foi enviado.',
  'I lost the connection to the Mac|live': 'Perdi a conexão com o Mac',
  'I do not know whether the request arrived. If Live was on, end it with Stop or Esc twice.':
    'Não sei se o pedido chegou. Se o Live estava ligado, encerre com Parar ou Esc duas vezes.',
  // Settings
  'Ready: {provider} {source}, with {media}.': 'Pronto: {provider} {source}, com {media}.',
  'Chosen, without permission: {provider} {source}, with {media}.':
    'Escolhido, sem permissão: {provider} {source}, com {media}.',
  'Missing: {missing}.': 'Falta: {missing}.',
  'the provider': 'o provedor',
  'where the credential comes from': 'de onde vem a chave',
  'voice or screen': 'voz ou tela',
  'microphone and screen': 'microfone e tela',
  'microphone only': 'só microfone',
  'screen only': 'só tela',
  'Live provider': 'Provedor do Live',
  'Voice conversation by Google, with the screen at up to 1 frame per second.':
    'Conversa por voz do Google, com a tela a até 1 quadro por segundo.',
  'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
    'Conversa por voz da OpenAI, com a tela a até 1 quadro por segundo.',
  'Live credential': 'Chave usada',
  'Mexerica Cloud issues a temporary credential. You need no key.':
    'Incluído no Mexerica Cloud. Você não precisa de chave.',
  'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
    'A sua chave do provedor escolhido, guardada nas Chaves do macOS. O provedor cobra de você.',
  'Choose the provider to see its key.': 'Escolha o provedor para ver a chave dele.',
  'The key is missing. Live does not start without it, and no other credential is used.':
    'Falta a chave. Adicione uma para usar o Modo Live.',
  'Voice|live': 'Voz',
  'Your microphone goes live while Live mode is on, and the answer is spoken.':
    'O seu microfone vai ao vivo enquanto o Modo Live estiver ligado, e a resposta vem falada.',
  'Screen|live': 'Tela',
  'Your screen goes at up to 1 frame per second, only when it changes.':
    'A sua tela vai a até 1 quadro por segundo, só quando muda.',
  'At least one of the two stays on.': 'Pelo menos um dos dois fica ligado.',
  'Allow Live mode': 'Permitir o Modo Live',
  'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
    'Vale só para o que está escolhido acima. Se algo mudar, eu peço de novo.',
  'Choose the provider, the credential and what goes live first.':
    'Escolha antes o provedor, a chave e o que vai ao vivo.',
  'Allow sending live to {provider}?': 'Permitir enviar ao vivo para o {provider}?',
  'Goes live: {media}. To: {provider}, {source}.':
    'Vai ao vivo: {media}. Para: {provider}, {source}.',
  'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
    'Se o provedor falhar, o Live para e avisa. O Skyberga nunca troca de provedor nem de chave sozinho.',
  'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
    'Voz e tela em tempo real, com um provedor que você escolhe. Apps protegidos e campos de senha pausam tudo.',
} as const

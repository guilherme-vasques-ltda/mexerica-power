/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords -- One table per app language; interface text, not secrets. */
// What the panel says about Live mode, in the other app locales.
// Portuguese is beside each key in the other copy files.
import type { Locale } from '../../i18n/languages.ts'

const ES = {
  'Turn Live mode on': 'Activar el Modo Live',
  'Start a session to use Live mode': 'Inicia una sesión para usar el Modo Live',
  'Reading the Live settings…': 'Leyendo los ajustes de Live…',
  'The microphone is with Live mode': 'El micrófono está con el Modo Live',
  'Live now': 'En directo',
  'Nothing is being sent yet.': 'Todavía no se está enviando nada.',
  'Microphone live': 'Micrófono en directo',
  'Microphone off air': 'Micrófono fuera del aire',
  'Microphone paused': 'Micrófono en pausa',
  'Screen live': 'Pantalla en directo',
  'Screen off air': 'Pantalla fuera del aire',
  'Screen paused': 'Pantalla en pausa',
  'Live mode is not set up yet': 'El Modo Live aún no está configurado',
  'Choose the provider and what goes live in Settings › Skyberga.':
    'Elige el proveedor y qué va en directo en Configuración › Skyberga.',
  'Live mode needs your permission': 'El Modo Live necesita tu permiso',
  'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
    'Da el permiso del Modo Live en Configuración › Skyberga.',
  'Microphone and screen are paused. Nothing is being sent.':
    'El micrófono y la pantalla están en pausa. No se está enviando nada.',
  'Live does not come back on its own.': 'Live no vuelve solo.',
  'The Live choice or its permission changed in Settings. Check it there first.':
    'La elección de Live o su permiso cambió en Configuración. Compruébalo allí primero.',
  'Live paused: protected app': 'Live en pausa: app protegida',
  'You are in a protected app. Here I neither listen nor look.':
    'Estás en una app protegida. Aquí no escucho ni miro.',
  'Live paused: password field': 'Live en pausa: campo de contraseña',
  'A password field is in focus. Here I neither listen nor look.':
    'Hay un campo de contraseña activo. Aquí no escucho ni miro.',
  'Live paused: you interrupted': 'Live en pausa: interrumpiste',
  'I stopped speaking right away.': 'Dejé de hablar al momento.',
  'Live paused: microphone muted': 'Live en pausa: micrófono silenciado',
  'With the microphone muted and no screen, nothing is live.':
    'Con el micrófono silenciado y sin pantalla, no hay nada en directo.',
  'Live paused: I lost the window': 'Live en pausa: perdí la ventana',
  'The window I was following closed or changed.': 'La ventana que seguía se cerró o cambió.',
  'Live paused: {provider} disconnected': 'Live en pausa: {provider} se desconectó',
  'The connection to {provider} dropped. I did not switch providers.':
    'Se cortó la conexión con {provider}. No cambié de proveedor.',
  'Live paused: permission withdrawn': 'Live en pausa: permiso retirado',
  'You withdrew the Live mode permission in Settings.':
    'Retiraste el permiso del Modo Live en Configuración.',
  'I cannot read the state of Live mode': 'No puedo leer el estado del Modo Live',
  'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
    'No sé si se están enviando el micrófono y la pantalla. Páralo para asegurarte.',
  'I did not switch providers or keys: that choice is yours alone.':
    'No cambié de proveedor ni de clave: esa elección es solo tuya.',
  'Gemini Live has no key': 'Falta la clave de Google',
  'OpenAI Realtime has no key': 'Falta la clave de OpenAI',
  'Add the key in Settings, or choose Mexerica Cloud there.':
    'Añade la clave en Configuración o elige allí Mexerica Cloud.',
  'Google refused the Gemini Live key': 'Google rechazó la clave de Gemini Live',
  'OpenAI refused the Realtime key': 'OpenAI rechazó la clave',
  'Gemini Live disconnected': 'Gemini Live se desconectó',
  'OpenAI Realtime disconnected': 'OpenAI se desconectó',
  'Live stopped. The microphone and the screen are not being sent.':
    'Live se detuvo. El micrófono y la pantalla no se están enviando.',
  'The screen is not available for Live': 'La pantalla no está disponible para Live',
  'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
    'Comprueba el permiso de Grabación de pantalla de Mexerica en Ajustes del Sistema › Privacidad y seguridad.',
  'This app is protected|live': 'Esta app está protegida',
  'In this app I neither listen nor look. Nothing was sent.':
    'En esta app no escucho ni miro. No se envió nada.',
  'Password field in focus|live': 'Campo de contraseña activo',
  'With a password field in focus I neither listen nor look. Leave the field and try again.':
    'Con un campo de contraseña activo no escucho ni miro. Sal del campo y vuelve a intentarlo.',
  'That request is no longer valid|live': 'Esa petición ya no es válida',
  'The session changed while the request was on its way. Nothing was done.|live':
    'La sesión cambió mientras llegaba la petición. No se hizo nada.',
  'Live mode is not allowed right now': 'El Modo Live no está permitido ahora mismo',
  'A Skyberga safety rule refused the request. Nothing was sent.':
    'Una regla de seguridad de Skyberga rechazó la petición. No se envió nada.',
  'I lost the connection to the Mac|live': 'Perdí la conexión con el Mac',
}

export const LIVE_MODE_LOCALES: Record<
  Exclude<Locale, 'en' | 'pt-BR'>,
  Record<keyof typeof ES, string>
> = {
  es: ES,
  'es-AR': {
    'Turn Live mode on': 'Activar el Modo Live',
    'Start a session to use Live mode': 'Empezá una sesión para usar el Modo Live',
    'Reading the Live settings…': 'Leyendo la configuración de Live…',
    'The microphone is with Live mode': 'El micrófono está con el Modo Live',
    'Live now': 'En vivo',
    'Nothing is being sent yet.': 'Todavía no se está enviando nada.',
    'Microphone live': 'Micrófono en vivo',
    'Microphone off air': 'Micrófono fuera del aire',
    'Microphone paused': 'Micrófono en pausa',
    'Screen live': 'Pantalla en vivo',
    'Screen off air': 'Pantalla fuera del aire',
    'Screen paused': 'Pantalla en pausa',
    'Live mode is not set up yet': 'El Modo Live todavía no está configurado',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Elegí el proveedor y qué va en vivo en Configuración › Skyberga.',
    'Live mode needs your permission': 'El Modo Live necesita tu permiso',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Dale el permiso al Modo Live en Configuración › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'El micrófono y la pantalla están en pausa. No se está enviando nada.',
    'Live does not come back on its own.': 'Live no vuelve solo.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'La elección de Live o su permiso cambió en Configuración. Revisalo ahí primero.',
    'Live paused: protected app': 'Live en pausa: app protegida',
    'You are in a protected app. Here I neither listen nor look.':
      'Estás en una app protegida. Acá no escucho ni miro.',
    'Live paused: password field': 'Live en pausa: campo de contraseña',
    'A password field is in focus. Here I neither listen nor look.':
      'Hay un campo de contraseña activo. Acá no escucho ni miro.',
    'Live paused: you interrupted': 'Live en pausa: interrumpiste',
    'I stopped speaking right away.': 'Dejé de hablar en el momento.',
    'Live paused: microphone muted': 'Live en pausa: micrófono silenciado',
    'With the microphone muted and no screen, nothing is live.':
      'Con el micrófono silenciado y sin pantalla, no hay nada en vivo.',
    'Live paused: I lost the window': 'Live en pausa: perdí la ventana',
    'The window I was following closed or changed.': 'La ventana que seguía se cerró o cambió.',
    'Live paused: {provider} disconnected': 'Live en pausa: {provider} se desconectó',
    'The connection to {provider} dropped. I did not switch providers.':
      'Se cortó la conexión con {provider}. No cambié de proveedor.',
    'Live paused: permission withdrawn': 'Live en pausa: permiso retirado',
    'You withdrew the Live mode permission in Settings.':
      'Sacaste el permiso del Modo Live en Configuración.',
    'I cannot read the state of Live mode': 'No puedo leer el estado del Modo Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'No sé si se están enviando el micrófono y la pantalla. Paralo para estar seguro.',
    'I did not switch providers or keys: that choice is yours alone.':
      'No cambié de proveedor ni de clave: esa elección es solo tuya.',
    'Gemini Live has no key': 'Falta la clave de Google',
    'OpenAI Realtime has no key': 'Falta la clave de OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Agregá la clave en Configuración o elegí Mexerica Cloud ahí.',
    'Google refused the Gemini Live key': 'Google rechazó la clave de Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI rechazó la clave',
    'Gemini Live disconnected': 'Gemini Live se desconectó',
    'OpenAI Realtime disconnected': 'OpenAI se desconectó',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live se detuvo. El micrófono y la pantalla no se están enviando.',
    'The screen is not available for Live': 'La pantalla no está disponible para Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Revisá el permiso de Grabación de pantalla de Mexerica en Ajustes del Sistema › Privacidad y seguridad.',
    'This app is protected|live': 'Esta app está protegida',
    'In this app I neither listen nor look. Nothing was sent.':
      'En esta app no escucho ni miro. No se envió nada.',
    'Password field in focus|live': 'Campo de contraseña activo',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Con un campo de contraseña activo no escucho ni miro. Salí del campo y probá de nuevo.',
    'That request is no longer valid|live': 'Ese pedido ya no es válido',
    'The session changed while the request was on its way. Nothing was done.|live':
      'La sesión cambió mientras llegaba el pedido. No se hizo nada.',
    'Live mode is not allowed right now': 'El Modo Live no está permitido en este momento',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Una regla de seguridad de Skyberga rechazó el pedido. No se envió nada.',
    'I lost the connection to the Mac|live': 'Perdí la conexión con la Mac',
  },
  'pt-PT': {
    'Turn Live mode on': 'Ligar o Modo Live',
    'Start a session to use Live mode': 'Inicie uma sessão para usar o Modo Live',
    'Reading the Live settings…': 'A ler as definições do Live…',
    'The microphone is with Live mode': 'O microfone está com o Modo Live',
    'Live now': 'Em direto',
    'Nothing is being sent yet.': 'Ainda nada está a ser enviado.',
    'Microphone live': 'Microfone em direto',
    'Microphone off air': 'Microfone fora do ar',
    'Microphone paused': 'Microfone em pausa',
    'Screen live': 'Ecrã em direto',
    'Screen off air': 'Ecrã fora do ar',
    'Screen paused': 'Ecrã em pausa',
    'Live mode is not set up yet': 'O Modo Live ainda não está configurado',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Escolha o fornecedor e o que vai em direto em Definições › Skyberga.',
    'Live mode needs your permission': 'O Modo Live precisa da sua permissão',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Dê a permissão do Modo Live em Definições › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'O microfone e o ecrã estão em pausa. Nada está a ser enviado.',
    'Live does not come back on its own.': 'O Live não volta sozinho.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'A escolha do Live ou a permissão mudou nas Definições. Confirme lá primeiro.',
    'Live paused: protected app': 'Live em pausa: app protegida',
    'You are in a protected app. Here I neither listen nor look.':
      'Está numa app protegida. Aqui não ouço nem olho.',
    'Live paused: password field': 'Live em pausa: campo de palavra-passe',
    'A password field is in focus. Here I neither listen nor look.':
      'Há um campo de palavra-passe em foco. Aqui não ouço nem olho.',
    'Live paused: you interrupted': 'Live em pausa: interrompeu',
    'I stopped speaking right away.': 'Parei de falar de imediato.',
    'Live paused: microphone muted': 'Live em pausa: microfone silenciado',
    'With the microphone muted and no screen, nothing is live.':
      'Com o microfone silenciado e sem ecrã, nada está em direto.',
    'Live paused: I lost the window': 'Live em pausa: perdi a janela',
    'The window I was following closed or changed.': 'A janela que eu acompanhava fechou ou mudou.',
    'Live paused: {provider} disconnected': 'Live em pausa: {provider} desligou-se',
    'The connection to {provider} dropped. I did not switch providers.':
      'A ligação a {provider} caiu. Não mudei de fornecedor.',
    'Live paused: permission withdrawn': 'Live em pausa: permissão retirada',
    'You withdrew the Live mode permission in Settings.':
      'Retirou a permissão do Modo Live em Definições.',
    'I cannot read the state of Live mode': 'Não consigo ler o estado do Modo Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Não sei se o microfone e o ecrã estão a ser enviados. Pare para ter a certeza.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Não mudei de fornecedor nem de chave: essa escolha é só sua.',
    'Gemini Live has no key': 'Falta a chave do Google',
    'OpenAI Realtime has no key': 'Falta a chave da OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Adicione a chave em Definições, ou escolha lá o Mexerica Cloud.',
    'Google refused the Gemini Live key': 'O Google recusou a chave do Gemini Live',
    'OpenAI refused the Realtime key': 'A OpenAI recusou a chave',
    'Gemini Live disconnected': 'O Gemini Live desligou-se',
    'OpenAI Realtime disconnected': 'A OpenAI desligou-se',
    'Live stopped. The microphone and the screen are not being sent.':
      'O Live parou. O microfone e o ecrã não estão a ser enviados.',
    'The screen is not available for Live': 'O ecrã não está disponível para o Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Confirme a permissão de Gravação do ecrã do Mexerica em Definições do Sistema › Privacidade e segurança.',
    'This app is protected|live': 'Esta app está protegida',
    'In this app I neither listen nor look. Nothing was sent.':
      'Nesta app não ouço nem olho. Nada foi enviado.',
    'Password field in focus|live': 'Campo de palavra-passe em foco',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Com um campo de palavra-passe em foco não ouço nem olho. Saia do campo e tente de novo.',
    'That request is no longer valid|live': 'Esse pedido já não é válido',
    'The session changed while the request was on its way. Nothing was done.|live':
      'A sessão mudou enquanto o pedido ia a caminho. Nada foi feito.',
    'Live mode is not allowed right now': 'O Modo Live não é permitido neste momento',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Uma regra de segurança do Skyberga recusou o pedido. Nada foi enviado.',
    'I lost the connection to the Mac|live': 'Perdi a ligação ao Mac',
  },
  fr: {
    'Turn Live mode on': 'Activer le Mode Live',
    'Start a session to use Live mode': 'Démarrez une session pour utiliser le Mode Live',
    'Reading the Live settings…': 'Lecture des réglages de Live…',
    'The microphone is with Live mode': 'Le micro est pris par le Mode Live',
    'Live now': 'En direct',
    'Nothing is being sent yet.': 'Rien n’est encore envoyé.',
    'Microphone live': 'Micro en direct',
    'Microphone off air': 'Micro hors antenne',
    'Microphone paused': 'Micro en pause',
    'Screen live': 'Écran en direct',
    'Screen off air': 'Écran hors antenne',
    'Screen paused': 'Écran en pause',
    'Live mode is not set up yet': 'Le Mode Live n’est pas encore configuré',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Choisissez le fournisseur et ce qui passe en direct dans Paramètres › Skyberga.',
    'Live mode needs your permission': 'Le Mode Live a besoin de votre autorisation',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Autorisez le Mode Live dans Paramètres › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Le micro et l’écran sont en pause. Rien n’est envoyé.',
    'Live does not come back on its own.': 'Live ne revient pas tout seul.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Le choix de Live ou son autorisation a changé dans Paramètres. Vérifiez-y d’abord.',
    'Live paused: protected app': 'Live en pause : app protégée',
    'You are in a protected app. Here I neither listen nor look.':
      'Vous êtes dans une app protégée. Ici, je n’écoute pas et je ne regarde pas.',
    'Live paused: password field': 'Live en pause : champ de mot de passe',
    'A password field is in focus. Here I neither listen nor look.':
      'Un champ de mot de passe est actif. Ici, je n’écoute pas et je ne regarde pas.',
    'Live paused: you interrupted': 'Live en pause : vous avez interrompu',
    'I stopped speaking right away.': 'J’ai arrêté de parler aussitôt.',
    'Live paused: microphone muted': 'Live en pause : micro coupé',
    'With the microphone muted and no screen, nothing is live.':
      'Avec le micro coupé et sans écran, rien n’est en direct.',
    'Live paused: I lost the window': 'Live en pause : j’ai perdu la fenêtre',
    'The window I was following closed or changed.':
      'La fenêtre que je suivais s’est fermée ou a changé.',
    'Live paused: {provider} disconnected': 'Live en pause : {provider} s’est déconnecté',
    'The connection to {provider} dropped. I did not switch providers.':
      'La connexion à {provider} a été coupée. Je n’ai pas changé de fournisseur.',
    'Live paused: permission withdrawn': 'Live en pause : autorisation retirée',
    'You withdrew the Live mode permission in Settings.':
      'Vous avez retiré l’autorisation du Mode Live dans Paramètres.',
    'I cannot read the state of Live mode': 'Je n’arrive pas à lire l’état du Mode Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Je ne sais pas si le micro et l’écran sont envoyés. Arrêtez pour en être sûr.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Je n’ai changé ni de fournisseur ni de clé : ce choix n’appartient qu’à vous.',
    'Gemini Live has no key': 'La clé Google manque',
    'OpenAI Realtime has no key': 'La clé OpenAI manque',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Ajoutez la clé dans Paramètres, ou choisissez-y Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google a refusé la clé Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI a refusé la clé',
    'Gemini Live disconnected': 'Gemini Live s’est déconnecté',
    'OpenAI Realtime disconnected': 'OpenAI s’est déconnecté',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live s’est arrêté. Le micro et l’écran ne sont pas envoyés.',
    'The screen is not available for Live': 'L’écran n’est pas disponible pour Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Vérifiez l’autorisation Enregistrement de l’écran de Mexerica dans Réglages Système › Confidentialité et sécurité.',
    'This app is protected|live': 'Cette app est protégée',
    'In this app I neither listen nor look. Nothing was sent.':
      'Dans cette app, je n’écoute pas et je ne regarde pas. Rien n’a été envoyé.',
    'Password field in focus|live': 'Champ de mot de passe actif',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Quand un champ de mot de passe est actif, je n’écoute pas et je ne regarde pas. Quittez le champ et réessayez.',
    'That request is no longer valid|live': 'Cette demande n’est plus valable',
    'The session changed while the request was on its way. Nothing was done.|live':
      'La session a changé pendant l’envoi de la demande. Rien n’a été fait.',
    'Live mode is not allowed right now': 'Le Mode Live n’est pas autorisé pour le moment',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Une règle de sécurité de Skyberga a refusé la demande. Rien n’a été envoyé.',
    'I lost the connection to the Mac|live': 'J’ai perdu la connexion au Mac',
  },
  it: {
    'Turn Live mode on': 'Attiva la modalità Live',
    'Start a session to use Live mode': 'Avvia una sessione per usare la modalità Live',
    'Reading the Live settings…': 'Lettura delle impostazioni di Live…',
    'The microphone is with Live mode': 'Il microfono è in uso dalla modalità Live',
    'Live now': 'In diretta',
    'Nothing is being sent yet.': 'Non viene ancora inviato nulla.',
    'Microphone live': 'Microfono in diretta',
    'Microphone off air': 'Microfono non in onda',
    'Microphone paused': 'Microfono in pausa',
    'Screen live': 'Schermo in diretta',
    'Screen off air': 'Schermo non in onda',
    'Screen paused': 'Schermo in pausa',
    'Live mode is not set up yet': 'La modalità Live non è ancora configurata',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Scegli il provider e cosa va in diretta in Impostazioni › Skyberga.',
    'Live mode needs your permission': 'La modalità Live ha bisogno del tuo permesso',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Dai il permesso alla modalità Live in Impostazioni › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Microfono e schermo sono in pausa. Non viene inviato nulla.',
    'Live does not come back on its own.': 'Live non riparte da solo.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'La scelta di Live o il suo permesso è cambiato in Impostazioni. Controlla prima lì.',
    'Live paused: protected app': 'Live in pausa: app protetta',
    'You are in a protected app. Here I neither listen nor look.':
      'Sei in un’app protetta. Qui non ascolto e non guardo.',
    'Live paused: password field': 'Live in pausa: campo password',
    'A password field is in focus. Here I neither listen nor look.':
      'È attivo un campo password. Qui non ascolto e non guardo.',
    'Live paused: you interrupted': 'Live in pausa: hai interrotto',
    'I stopped speaking right away.': 'Ho smesso subito di parlare.',
    'Live paused: microphone muted': 'Live in pausa: microfono disattivato',
    'With the microphone muted and no screen, nothing is live.':
      'Con il microfono disattivato e senza schermo, non c’è nulla in diretta.',
    'Live paused: I lost the window': 'Live in pausa: ho perso la finestra',
    'The window I was following closed or changed.':
      'La finestra che seguivo si è chiusa o è cambiata.',
    'Live paused: {provider} disconnected': 'Live in pausa: {provider} si è disconnesso',
    'The connection to {provider} dropped. I did not switch providers.':
      'La connessione a {provider} è caduta. Non ho cambiato provider.',
    'Live paused: permission withdrawn': 'Live in pausa: permesso revocato',
    'You withdrew the Live mode permission in Settings.':
      'Hai revocato il permesso della modalità Live in Impostazioni.',
    'I cannot read the state of Live mode': 'Non riesco a leggere lo stato della modalità Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Non so se microfono e schermo vengono inviati. Ferma per sicurezza.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Non ho cambiato provider né chiave: la scelta è solo tua.',
    'Gemini Live has no key': 'Manca la chiave di Google',
    'OpenAI Realtime has no key': 'Manca la chiave di OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Aggiungi la chiave in Impostazioni o scegli lì Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google ha rifiutato la chiave di Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI ha rifiutato la chiave',
    'Gemini Live disconnected': 'Gemini Live si è disconnesso',
    'OpenAI Realtime disconnected': 'OpenAI si è disconnesso',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live si è fermato. Microfono e schermo non vengono inviati.',
    'The screen is not available for Live': 'Lo schermo non è disponibile per Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Controlla il permesso di registrazione dello schermo di Mexerica in Impostazioni di Sistema › Privacy e sicurezza.',
    'This app is protected|live': 'Questa app è protetta',
    'In this app I neither listen nor look. Nothing was sent.':
      'In questa app non ascolto e non guardo. Non è stato inviato nulla.',
    'Password field in focus|live': 'Campo password attivo',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Con un campo password attivo non ascolto e non guardo. Esci dal campo e riprova.',
    'That request is no longer valid|live': 'Quella richiesta non è più valida',
    'The session changed while the request was on its way. Nothing was done.|live':
      'La sessione è cambiata mentre arrivava la richiesta. Non è stato fatto nulla.',
    'Live mode is not allowed right now': 'La modalità Live non è consentita in questo momento',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Una regola di sicurezza di Skyberga ha rifiutato la richiesta. Non è stato inviato nulla.',
    'I lost the connection to the Mac|live': 'Ho perso la connessione al Mac',
  },
  de: {
    'Turn Live mode on': 'Live-Modus einschalten',
    'Start a session to use Live mode': 'Starte eine Sitzung, um den Live-Modus zu nutzen',
    'Reading the Live settings…': 'Live-Einstellungen werden gelesen…',
    'The microphone is with Live mode': 'Das Mikrofon ist beim Live-Modus',
    'Live now': 'Jetzt live',
    'Nothing is being sent yet.': 'Es wird noch nichts gesendet.',
    'Microphone live': 'Mikrofon live',
    'Microphone off air': 'Mikrofon nicht auf Sendung',
    'Microphone paused': 'Mikrofon pausiert',
    'Screen live': 'Bildschirm live',
    'Screen off air': 'Bildschirm nicht auf Sendung',
    'Screen paused': 'Bildschirm pausiert',
    'Live mode is not set up yet': 'Der Live-Modus ist noch nicht eingerichtet',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Wähle unter Einstellungen › Skyberga den Anbieter und was live geht.',
    'Live mode needs your permission': 'Der Live-Modus braucht deine Erlaubnis',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Erlaube den Live-Modus unter Einstellungen › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Mikrofon und Bildschirm sind pausiert. Es wird nichts gesendet.',
    'Live does not come back on its own.': 'Live kommt nicht von selbst zurück.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Die Live-Auswahl oder ihre Erlaubnis hat sich in den Einstellungen geändert. Prüfe sie zuerst dort.',
    'Live paused: protected app': 'Live pausiert: geschützte App',
    'You are in a protected app. Here I neither listen nor look.':
      'Du bist in einer geschützten App. Hier höre und schaue ich nicht zu.',
    'Live paused: password field': 'Live pausiert: Passwortfeld',
    'A password field is in focus. Here I neither listen nor look.':
      'Ein Passwortfeld ist aktiv. Hier höre und schaue ich nicht zu.',
    'Live paused: you interrupted': 'Live pausiert: Du hast unterbrochen',
    'I stopped speaking right away.': 'Ich habe sofort aufgehört zu sprechen.',
    'Live paused: microphone muted': 'Live pausiert: Mikrofon stummgeschaltet',
    'With the microphone muted and no screen, nothing is live.':
      'Mit stummem Mikrofon und ohne Bildschirm ist nichts live.',
    'Live paused: I lost the window': 'Live pausiert: Fenster verloren',
    'The window I was following closed or changed.':
      'Das Fenster, dem ich gefolgt bin, wurde geschlossen oder hat sich geändert.',
    'Live paused: {provider} disconnected': 'Live pausiert: {provider} hat die Verbindung getrennt',
    'The connection to {provider} dropped. I did not switch providers.':
      'Die Verbindung zu {provider} ist abgebrochen. Ich habe den Anbieter nicht gewechselt.',
    'Live paused: permission withdrawn': 'Live pausiert: Erlaubnis entzogen',
    'You withdrew the Live mode permission in Settings.':
      'Du hast dem Live-Modus in den Einstellungen die Erlaubnis entzogen.',
    'I cannot read the state of Live mode': 'Ich kann den Zustand des Live-Modus nicht lesen',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Ich weiß nicht, ob Mikrofon und Bildschirm gesendet werden. Stoppe zur Sicherheit.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Ich habe weder Anbieter noch Schlüssel gewechselt: Das entscheidest nur du.',
    'Gemini Live has no key': 'Der Google-Schlüssel fehlt',
    'OpenAI Realtime has no key': 'Der OpenAI-Schlüssel fehlt',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Füge den Schlüssel in den Einstellungen hinzu oder wähle dort Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google hat den Schlüssel für Gemini Live abgelehnt',
    'OpenAI refused the Realtime key': 'OpenAI hat den Schlüssel abgelehnt',
    'Gemini Live disconnected': 'Gemini Live hat die Verbindung getrennt',
    'OpenAI Realtime disconnected': 'OpenAI hat die Verbindung getrennt',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live wurde gestoppt. Mikrofon und Bildschirm werden nicht gesendet.',
    'The screen is not available for Live': 'Der Bildschirm ist für Live nicht verfügbar',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Prüfe die Erlaubnis zur Bildschirmaufnahme für Mexerica unter Systemeinstellungen › Datenschutz & Sicherheit.',
    'This app is protected|live': 'Diese App ist geschützt',
    'In this app I neither listen nor look. Nothing was sent.':
      'In dieser App höre und schaue ich nicht zu. Es wurde nichts gesendet.',
    'Password field in focus|live': 'Passwortfeld aktiv',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Bei einem aktiven Passwortfeld höre und schaue ich nicht zu. Verlasse das Feld und versuche es erneut.',
    'That request is no longer valid|live': 'Diese Anfrage gilt nicht mehr',
    'The session changed while the request was on its way. Nothing was done.|live':
      'Die Sitzung hat sich geändert, während die Anfrage unterwegs war. Es wurde nichts getan.',
    'Live mode is not allowed right now': 'Der Live-Modus ist gerade nicht erlaubt',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Eine Sicherheitsregel von Skyberga hat die Anfrage abgelehnt. Es wurde nichts gesendet.',
    'I lost the connection to the Mac|live': 'Ich habe die Verbindung zum Mac verloren',
  },
  pl: {
    'Turn Live mode on': 'Włącz tryb Live',
    'Start a session to use Live mode': 'Rozpocznij sesję, aby użyć trybu Live',
    'Reading the Live settings…': 'Odczytuję ustawienia Live…',
    'The microphone is with Live mode': 'Mikrofon jest zajęty przez tryb Live',
    'Live now': 'Teraz na żywo',
    'Nothing is being sent yet.': 'Nic nie jest jeszcze wysyłane.',
    'Microphone live': 'Mikrofon na żywo',
    'Microphone off air': 'Mikrofon poza anteną',
    'Microphone paused': 'Mikrofon wstrzymany',
    'Screen live': 'Ekran na żywo',
    'Screen off air': 'Ekran poza anteną',
    'Screen paused': 'Ekran wstrzymany',
    'Live mode is not set up yet': 'Tryb Live nie jest jeszcze skonfigurowany',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Wybierz dostawcę i to, co idzie na żywo, w Ustawienia › Skyberga.',
    'Live mode needs your permission': 'Tryb Live potrzebuje Twojej zgody',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Zezwól na tryb Live w Ustawienia › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Mikrofon i ekran są wstrzymane. Nic nie jest wysyłane.',
    'Live does not come back on its own.': 'Live nie wraca samo.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Wybór Live lub zgoda zmieniły się w Ustawieniach. Najpierw sprawdź tam.',
    'Live paused: protected app': 'Live wstrzymane: chroniona aplikacja',
    'You are in a protected app. Here I neither listen nor look.':
      'Jesteś w chronionej aplikacji. Tutaj nie słucham i nie patrzę.',
    'Live paused: password field': 'Live wstrzymane: pole hasła',
    'A password field is in focus. Here I neither listen nor look.':
      'Aktywne jest pole hasła. Tutaj nie słucham i nie patrzę.',
    'Live paused: you interrupted': 'Live wstrzymane: przerwano',
    'I stopped speaking right away.': 'Od razu przestałem mówić.',
    'Live paused: microphone muted': 'Live wstrzymane: mikrofon wyciszony',
    'With the microphone muted and no screen, nothing is live.':
      'Przy wyciszonym mikrofonie i bez ekranu nic nie jest na żywo.',
    'Live paused: I lost the window': 'Live wstrzymane: straciłem okno',
    'The window I was following closed or changed.':
      'Okno, które śledziłem, zostało zamknięte lub się zmieniło.',
    'Live paused: {provider} disconnected': 'Live wstrzymane: {provider} się rozłączył',
    'The connection to {provider} dropped. I did not switch providers.':
      'Połączenie z {provider} zostało przerwane. Nie zmieniłem dostawcy.',
    'Live paused: permission withdrawn': 'Live wstrzymane: zgoda wycofana',
    'You withdrew the Live mode permission in Settings.':
      'Zgoda na tryb Live została wycofana w Ustawieniach.',
    'I cannot read the state of Live mode': 'Nie mogę odczytać stanu trybu Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Nie wiem, czy mikrofon i ekran są wysyłane. Zatrzymaj, aby mieć pewność.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Nie zmieniłem dostawcy ani klucza: ten wybór należy tylko do Ciebie.',
    'Gemini Live has no key': 'Brakuje klucza Google',
    'OpenAI Realtime has no key': 'Brakuje klucza OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Dodaj klucz w Ustawieniach lub wybierz tam Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google odrzucił klucz Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI odrzuciło klucz',
    'Gemini Live disconnected': 'Gemini Live się rozłączył',
    'OpenAI Realtime disconnected': 'OpenAI się rozłączyło',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live zatrzymane. Mikrofon i ekran nie są wysyłane.',
    'The screen is not available for Live': 'Ekran nie jest dostępny dla Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Sprawdź zgodę na nagrywanie ekranu dla Mexerica w Ustawienia systemowe › Prywatność i ochrona.',
    'This app is protected|live': 'Ta aplikacja jest chroniona',
    'In this app I neither listen nor look. Nothing was sent.':
      'W tej aplikacji nie słucham i nie patrzę. Nic nie zostało wysłane.',
    'Password field in focus|live': 'Aktywne pole hasła',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Przy aktywnym polu hasła nie słucham i nie patrzę. Wyjdź z pola i spróbuj ponownie.',
    'That request is no longer valid|live': 'Ta prośba nie jest już ważna',
    'The session changed while the request was on its way. Nothing was done.|live':
      'Sesja zmieniła się, gdy prośba była w drodze. Nic nie zostało zrobione.',
    'Live mode is not allowed right now': 'Tryb Live nie jest teraz dozwolony',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Reguła bezpieczeństwa Skyberga odrzuciła prośbę. Nic nie zostało wysłane.',
    'I lost the connection to the Mac|live': 'Straciłem połączenie z Makiem',
  },
  ru: {
    'Turn Live mode on': 'Включить режим Live',
    'Start a session to use Live mode': 'Начните сеанс, чтобы использовать режим Live',
    'Reading the Live settings…': 'Читаю настройки Live…',
    'The microphone is with Live mode': 'Микрофон занят режимом Live',
    'Live now': 'Сейчас в эфире',
    'Nothing is being sent yet.': 'Пока ничего не отправляется.',
    'Microphone live': 'Микрофон в эфире',
    'Microphone off air': 'Микрофон не в эфире',
    'Microphone paused': 'Микрофон на паузе',
    'Screen live': 'Экран в эфире',
    'Screen off air': 'Экран не в эфире',
    'Screen paused': 'Экран на паузе',
    'Live mode is not set up yet': 'Режим Live ещё не настроен',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Выберите провайдера и что идёт в эфир: Настройки › Skyberga.',
    'Live mode needs your permission': 'Режиму Live нужно ваше разрешение',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Дайте разрешение режиму Live: Настройки › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Микрофон и экран на паузе. Ничего не отправляется.',
    'Live does not come back on its own.': 'Live не возобновится сам.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Выбор Live или его разрешение изменились в Настройках. Сначала проверьте там.',
    'Live paused: protected app': 'Live на паузе: защищённое приложение',
    'You are in a protected app. Here I neither listen nor look.':
      'Вы в защищённом приложении. Здесь я не слушаю и не смотрю.',
    'Live paused: password field': 'Live на паузе: поле пароля',
    'A password field is in focus. Here I neither listen nor look.':
      'Активно поле пароля. Здесь я не слушаю и не смотрю.',
    'Live paused: you interrupted': 'Live на паузе: вы прервали',
    'I stopped speaking right away.': 'Я сразу перестал говорить.',
    'Live paused: microphone muted': 'Live на паузе: микрофон выключен',
    'With the microphone muted and no screen, nothing is live.':
      'Микрофон выключен, экрана нет, поэтому в эфире ничего нет.',
    'Live paused: I lost the window': 'Live на паузе: окно потеряно',
    'The window I was following closed or changed.':
      'Окно, за которым я следил, закрылось или изменилось.',
    'Live paused: {provider} disconnected': 'Live на паузе: {provider} отключился',
    'The connection to {provider} dropped. I did not switch providers.':
      'Связь с {provider} прервалась. Я не менял провайдера.',
    'Live paused: permission withdrawn': 'Live на паузе: разрешение отозвано',
    'You withdrew the Live mode permission in Settings.':
      'Вы отозвали разрешение режима Live в Настройках.',
    'I cannot read the state of Live mode': 'Не могу узнать состояние режима Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Я не знаю, отправляются ли микрофон и экран. Остановите, чтобы быть уверенными.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Я не менял ни провайдера, ни ключ: это решаете только вы.',
    'Gemini Live has no key': 'Нет ключа Google',
    'OpenAI Realtime has no key': 'Нет ключа OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Добавьте ключ в Настройках или выберите там Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google отклонил ключ Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI отклонил ключ',
    'Gemini Live disconnected': 'Gemini Live отключился',
    'OpenAI Realtime disconnected': 'OpenAI отключился',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live остановлен. Микрофон и экран не отправляются.',
    'The screen is not available for Live': 'Экран недоступен для Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Проверьте разрешение на запись экрана для Mexerica: Системные настройки › Конфиденциальность и безопасность.',
    'This app is protected|live': 'Это приложение защищено',
    'In this app I neither listen nor look. Nothing was sent.':
      'В этом приложении я не слушаю и не смотрю. Ничего не отправлено.',
    'Password field in focus|live': 'Активно поле пароля',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Когда активно поле пароля, я не слушаю и не смотрю. Выйдите из поля и попробуйте снова.',
    'That request is no longer valid|live': 'Этот запрос больше не действует',
    'The session changed while the request was on its way. Nothing was done.|live':
      'Сеанс изменился, пока запрос был в пути. Ничего не сделано.',
    'Live mode is not allowed right now': 'Режим Live сейчас не разрешён',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Правило безопасности Skyberga отклонило запрос. Ничего не отправлено.',
    'I lost the connection to the Mac|live': 'Пропала связь с Mac',
  },
  uk: {
    'Turn Live mode on': 'Увімкнути режим Live',
    'Start a session to use Live mode': 'Почніть сеанс, щоб користуватися режимом Live',
    'Reading the Live settings…': 'Читаю налаштування Live…',
    'The microphone is with Live mode': 'Мікрофон зайнятий режимом Live',
    'Live now': 'Зараз в ефірі',
    'Nothing is being sent yet.': 'Поки що нічого не надсилається.',
    'Microphone live': 'Мікрофон в ефірі',
    'Microphone off air': 'Мікрофон не в ефірі',
    'Microphone paused': 'Мікрофон на паузі',
    'Screen live': 'Екран в ефірі',
    'Screen off air': 'Екран не в ефірі',
    'Screen paused': 'Екран на паузі',
    'Live mode is not set up yet': 'Режим Live ще не налаштовано',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Виберіть постачальника й що йде в ефір: Налаштування › Skyberga.',
    'Live mode needs your permission': 'Режиму Live потрібен ваш дозвіл',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Дайте дозвіл режиму Live: Налаштування › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Мікрофон і екран на паузі. Нічого не надсилається.',
    'Live does not come back on its own.': 'Live не відновиться сам.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Вибір Live або його дозвіл змінилися в Налаштуваннях. Спершу перевірте там.',
    'Live paused: protected app': 'Live на паузі: захищений застосунок',
    'You are in a protected app. Here I neither listen nor look.':
      'Ви в захищеному застосунку. Тут я не слухаю й не дивлюся.',
    'Live paused: password field': 'Live на паузі: поле пароля',
    'A password field is in focus. Here I neither listen nor look.':
      'Активне поле пароля. Тут я не слухаю й не дивлюся.',
    'Live paused: you interrupted': 'Live на паузі: ви перервали',
    'I stopped speaking right away.': 'Я одразу перестав говорити.',
    'Live paused: microphone muted': 'Live на паузі: мікрофон вимкнено',
    'With the microphone muted and no screen, nothing is live.':
      'Мікрофон вимкнено, екрана немає, тому в ефірі нічого немає.',
    'Live paused: I lost the window': 'Live на паузі: вікно втрачено',
    'The window I was following closed or changed.':
      'Вікно, за яким я стежив, закрилося або змінилося.',
    'Live paused: {provider} disconnected': 'Live на паузі: {provider} від’єднався',
    'The connection to {provider} dropped. I did not switch providers.':
      'Зв’язок із {provider} перервався. Я не змінював постачальника.',
    'Live paused: permission withdrawn': 'Live на паузі: дозвіл відкликано',
    'You withdrew the Live mode permission in Settings.':
      'Ви відкликали дозвіл режиму Live у Налаштуваннях.',
    'I cannot read the state of Live mode': 'Не можу дізнатися стан режиму Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Я не знаю, чи надсилаються мікрофон і екран. Зупиніть, щоб мати певність.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Я не змінював ні постачальника, ні ключ: це вирішуєте лише ви.',
    'Gemini Live has no key': 'Немає ключа Google',
    'OpenAI Realtime has no key': 'Немає ключа OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Додайте ключ у Налаштуваннях або виберіть там Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google відхилив ключ Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI відхилив ключ',
    'Gemini Live disconnected': 'Gemini Live від’єднався',
    'OpenAI Realtime disconnected': 'OpenAI від’єднався',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live зупинено. Мікрофон і екран не надсилаються.',
    'The screen is not available for Live': 'Екран недоступний для Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Перевірте дозвіл на запис екрана для Mexerica: Системні параметри › Приватність і безпека.',
    'This app is protected|live': 'Цей застосунок захищено',
    'In this app I neither listen nor look. Nothing was sent.':
      'У цьому застосунку я не слухаю й не дивлюся. Нічого не надіслано.',
    'Password field in focus|live': 'Активне поле пароля',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Коли активне поле пароля, я не слухаю й не дивлюся. Вийдіть із поля та спробуйте ще раз.',
    'That request is no longer valid|live': 'Цей запит більше не діє',
    'The session changed while the request was on its way. Nothing was done.|live':
      'Сеанс змінився, поки запит був у дорозі. Нічого не зроблено.',
    'Live mode is not allowed right now': 'Режим Live зараз не дозволено',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Правило безпеки Skyberga відхилило запит. Нічого не надіслано.',
    'I lost the connection to the Mac|live': 'Зник зв’язок із Mac',
  },
  'zh-TW': {
    'Turn Live mode on': '開啟 Live 模式',
    'Start a session to use Live mode': '開始工作階段即可使用 Live 模式',
    'Reading the Live settings…': '正在讀取 Live 設定…',
    'The microphone is with Live mode': 'Live 模式正在使用麥克風',
    'Live now': '正在直播',
    'Nothing is being sent yet.': '還沒有傳送任何內容。',
    'Microphone live': '麥克風直播中',
    'Microphone off air': '麥克風未直播',
    'Microphone paused': '麥克風已暫停',
    'Screen live': '螢幕直播中',
    'Screen off air': '螢幕未直播',
    'Screen paused': '螢幕已暫停',
    'Live mode is not set up yet': 'Live 模式尚未設定',
    'Choose the provider and what goes live in Settings › Skyberga.':
      '在「設定 › Skyberga」中選擇供應商和直播內容。',
    'Live mode needs your permission': 'Live 模式需要你的許可',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      '在「設定 › Skyberga」中允許 Live 模式。',
    'Microphone and screen are paused. Nothing is being sent.':
      '麥克風和螢幕已暫停。沒有傳送任何內容。',
    'Live does not come back on its own.': 'Live 不會自行恢復。',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Live 的選擇或許可在「設定」中有了變化。請先在那裡檢查。',
    'Live paused: protected app': 'Live 已暫停：受保護的 App',
    'You are in a protected app. Here I neither listen nor look.':
      '你正在受保護的 App 中。在這裡我不聽也不看。',
    'Live paused: password field': 'Live 已暫停：密碼欄位',
    'A password field is in focus. Here I neither listen nor look.':
      '密碼欄位正在使用中。在這裡我不聽也不看。',
    'Live paused: you interrupted': 'Live 已暫停：你打斷了',
    'I stopped speaking right away.': '我立即停止說話。',
    'Live paused: microphone muted': 'Live 已暫停：麥克風已靜音',
    'With the microphone muted and no screen, nothing is live.':
      '麥克風已靜音且沒有螢幕，因此沒有任何直播內容。',
    'Live paused: I lost the window': 'Live 已暫停：我找不到視窗了',
    'The window I was following closed or changed.': '我跟隨的視窗已關閉或有了變化。',
    'Live paused: {provider} disconnected': 'Live 已暫停：{provider} 已中斷連線',
    'The connection to {provider} dropped. I did not switch providers.':
      '與 {provider} 的連線中斷了。我沒有更換供應商。',
    'Live paused: permission withdrawn': 'Live 已暫停：許可已撤回',
    'You withdrew the Live mode permission in Settings.': '你在「設定」中撤回了 Live 模式的許可。',
    'I cannot read the state of Live mode': '我無法讀取 Live 模式的狀態',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      '我不知道麥克風和螢幕是否正在傳送。為了保險，請停止。',
    'I did not switch providers or keys: that choice is yours alone.':
      '我沒有更換供應商或金鑰：這只能由你決定。',
    'Gemini Live has no key': '缺少 Google 金鑰',
    'OpenAI Realtime has no key': '缺少 OpenAI 金鑰',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      '在「設定」中新增金鑰，或在那裡選擇 Mexerica Cloud。',
    'Google refused the Gemini Live key': 'Google 拒絕了 Gemini Live 金鑰',
    'OpenAI refused the Realtime key': 'OpenAI 拒絕了金鑰',
    'Gemini Live disconnected': 'Gemini Live 已中斷連線',
    'OpenAI Realtime disconnected': 'OpenAI 已中斷連線',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live 已停止。麥克風和螢幕沒有在傳送。',
    'The screen is not available for Live': 'Live 無法使用螢幕',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      '請在「系統設定 › 隱私權與安全性」中檢查 Mexerica 的螢幕錄製權限。',
    'This app is protected|live': '此 App 受到保護',
    'In this app I neither listen nor look. Nothing was sent.':
      '在此 App 中我不聽也不看。沒有傳送任何內容。',
    'Password field in focus|live': '密碼欄位正在使用中',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      '密碼欄位正在使用中時，我不聽也不看。請離開該欄位後再試一次。',
    'That request is no longer valid|live': '該要求已失效',
    'The session changed while the request was on its way. Nothing was done.|live':
      '要求傳送途中工作階段有了變化。什麼都沒有執行。',
    'Live mode is not allowed right now': '目前不允許使用 Live 模式',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga 的一項安全規則拒絕了要求。沒有傳送任何內容。',
    'I lost the connection to the Mac|live': '我與 Mac 的連線中斷了',
  },
  'zh-CN': {
    'Turn Live mode on': '打开 Live 模式',
    'Start a session to use Live mode': '开始会话即可使用 Live 模式',
    'Reading the Live settings…': '正在读取 Live 设置…',
    'The microphone is with Live mode': 'Live 模式正在使用麦克风',
    'Live now': '正在直播',
    'Nothing is being sent yet.': '还没有发送任何内容。',
    'Microphone live': '麦克风直播中',
    'Microphone off air': '麦克风未直播',
    'Microphone paused': '麦克风已暂停',
    'Screen live': '屏幕直播中',
    'Screen off air': '屏幕未直播',
    'Screen paused': '屏幕已暂停',
    'Live mode is not set up yet': 'Live 模式尚未设置',
    'Choose the provider and what goes live in Settings › Skyberga.':
      '在“设置 › Skyberga”中选择服务商和直播内容。',
    'Live mode needs your permission': 'Live 模式需要你的许可',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      '在“设置 › Skyberga”中允许 Live 模式。',
    'Microphone and screen are paused. Nothing is being sent.':
      '麦克风和屏幕已暂停。没有发送任何内容。',
    'Live does not come back on its own.': 'Live 不会自行恢复。',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Live 的选择或许可在“设置”中发生了变化。请先在那里检查。',
    'Live paused: protected app': 'Live 已暂停：受保护的 App',
    'You are in a protected app. Here I neither listen nor look.':
      '你正在受保护的 App 中。在这里我不听也不看。',
    'Live paused: password field': 'Live 已暂停：密码字段',
    'A password field is in focus. Here I neither listen nor look.':
      '密码字段处于焦点。在这里我不听也不看。',
    'Live paused: you interrupted': 'Live 已暂停：你打断了',
    'I stopped speaking right away.': '我立即停止了说话。',
    'Live paused: microphone muted': 'Live 已暂停：麦克风已静音',
    'With the microphone muted and no screen, nothing is live.':
      '麦克风已静音且没有屏幕，因此没有任何直播内容。',
    'Live paused: I lost the window': 'Live 已暂停：我找不到窗口了',
    'The window I was following closed or changed.': '我跟随的窗口已关闭或发生变化。',
    'Live paused: {provider} disconnected': 'Live 已暂停：{provider} 已断开',
    'The connection to {provider} dropped. I did not switch providers.':
      '与 {provider} 的连接中断了。我没有更换服务商。',
    'Live paused: permission withdrawn': 'Live 已暂停：许可已撤回',
    'You withdrew the Live mode permission in Settings.': '你在“设置”中撤回了 Live 模式的许可。',
    'I cannot read the state of Live mode': '我无法读取 Live 模式的状态',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      '我不知道麦克风和屏幕是否正在发送。为保险起见，请停止。',
    'I did not switch providers or keys: that choice is yours alone.':
      '我没有更换服务商或密钥：这只能由你决定。',
    'Gemini Live has no key': '缺少 Google 密钥',
    'OpenAI Realtime has no key': '缺少 OpenAI 密钥',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      '在“设置”中添加密钥，或在那里选择 Mexerica Cloud。',
    'Google refused the Gemini Live key': 'Google 拒绝了 Gemini Live 密钥',
    'OpenAI refused the Realtime key': 'OpenAI 拒绝了密钥',
    'Gemini Live disconnected': 'Gemini Live 已断开',
    'OpenAI Realtime disconnected': 'OpenAI 已断开',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live 已停止。麦克风和屏幕没有在发送。',
    'The screen is not available for Live': 'Live 无法使用屏幕',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      '请在“系统设置 › 隐私与安全性”中检查 Mexerica 的屏幕录制权限。',
    'This app is protected|live': '此 App 受保护',
    'In this app I neither listen nor look. Nothing was sent.':
      '在此 App 中我不听也不看。没有发送任何内容。',
    'Password field in focus|live': '密码字段处于焦点',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      '密码字段处于焦点时，我不听也不看。请离开该字段后重试。',
    'That request is no longer valid|live': '该请求已失效',
    'The session changed while the request was on its way. Nothing was done.|live':
      '请求发送途中会话发生了变化。什么都没有执行。',
    'Live mode is not allowed right now': '目前不允许使用 Live 模式',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga 的一条安全规则拒绝了请求。没有发送任何内容。',
    'I lost the connection to the Mac|live': '我与 Mac 的连接断开了',
  },
  ja: {
    'Turn Live mode on': 'Live モードをオンにする',
    'Start a session to use Live mode': 'Live モードを使うにはセッションを始めてください',
    'Reading the Live settings…': 'Live の設定を読み込んでいます…',
    'The microphone is with Live mode': 'マイクは Live モードが使用中です',
    'Live now': '配信中',
    'Nothing is being sent yet.': 'まだ何も送信していません。',
    'Microphone live': 'マイク配信中',
    'Microphone off air': 'マイクは配信していません',
    'Microphone paused': 'マイク一時停止中',
    'Screen live': '画面配信中',
    'Screen off air': '画面は配信していません',
    'Screen paused': '画面一時停止中',
    'Live mode is not set up yet': 'Live モードはまだ設定されていません',
    'Choose the provider and what goes live in Settings › Skyberga.':
      '「設定 › Skyberga」でプロバイダと配信する内容を選んでください。',
    'Live mode needs your permission': 'Live モードにはあなたの許可が必要です',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      '「設定 › Skyberga」で Live モードを許可してください。',
    'Microphone and screen are paused. Nothing is being sent.':
      'マイクと画面は一時停止中です。何も送信していません。',
    'Live does not come back on its own.': 'Live は自動では再開しません。',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Live の選択または許可が「設定」で変わりました。先にそちらを確認してください。',
    'Live paused: protected app': 'Live 一時停止: 保護されたアプリ',
    'You are in a protected app. Here I neither listen nor look.':
      '保護されたアプリを使っています。ここでは聞くことも見ることもしません。',
    'Live paused: password field': 'Live 一時停止: パスワード欄',
    'A password field is in focus. Here I neither listen nor look.':
      'パスワード欄が選択されています。ここでは聞くことも見ることもしません。',
    'Live paused: you interrupted': 'Live 一時停止: あなたが中断しました',
    'I stopped speaking right away.': 'すぐに話すのをやめました。',
    'Live paused: microphone muted': 'Live 一時停止: マイクがミュートです',
    'With the microphone muted and no screen, nothing is live.':
      'マイクがミュートで画面もないため、何も配信していません。',
    'Live paused: I lost the window': 'Live 一時停止: ウインドウを見失いました',
    'The window I was following closed or changed.':
      '追っていたウインドウが閉じたか、変わりました。',
    'Live paused: {provider} disconnected': 'Live 一時停止: {provider} が切断されました',
    'The connection to {provider} dropped. I did not switch providers.':
      '{provider} との接続が切れました。プロバイダは切り替えていません。',
    'Live paused: permission withdrawn': 'Live 一時停止: 許可が取り消されました',
    'You withdrew the Live mode permission in Settings.':
      'あなたが「設定」で Live モードの許可を取り消しました。',
    'I cannot read the state of Live mode': 'Live モードの状態を読み取れません',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'マイクと画面が送信されているかわかりません。念のため停止してください。',
    'I did not switch providers or keys: that choice is yours alone.':
      'プロバイダもキーも切り替えていません。決めるのはあなただけです。',
    'Gemini Live has no key': 'Google のキーがありません',
    'OpenAI Realtime has no key': 'OpenAI のキーがありません',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      '「設定」でキーを追加するか、Mexerica Cloud を選んでください。',
    'Google refused the Gemini Live key': 'Google が Gemini Live のキーを拒否しました',
    'OpenAI refused the Realtime key': 'OpenAI がキーを拒否しました',
    'Gemini Live disconnected': 'Gemini Live が切断されました',
    'OpenAI Realtime disconnected': 'OpenAI が切断されました',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live が停止しました。マイクと画面は送信していません。',
    'The screen is not available for Live': 'Live で画面を使えません',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      '「システム設定 › プライバシーとセキュリティ」で Mexerica の画面収録の許可を確認してください。',
    'This app is protected|live': 'このアプリは保護されています',
    'In this app I neither listen nor look. Nothing was sent.':
      'このアプリでは聞くことも見ることもしません。何も送信していません。',
    'Password field in focus|live': 'パスワード欄が選択されています',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'パスワード欄が選択されている間は、聞くことも見ることもしません。欄から離れて、もう一度試してください。',
    'That request is no longer valid|live': 'その依頼は無効になりました',
    'The session changed while the request was on its way. Nothing was done.|live':
      '依頼が届く間にセッションが変わりました。何も実行していません。',
    'Live mode is not allowed right now': '現在 Live モードは許可されていません',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga の安全ルールが依頼を拒否しました。何も送信していません。',
    'I lost the connection to the Mac|live': 'Mac との接続が切れました',
  },
  ko: {
    'Turn Live mode on': 'Live 모드 켜기',
    'Start a session to use Live mode': 'Live 모드를 쓰려면 세션을 시작하세요',
    'Reading the Live settings…': 'Live 설정을 읽는 중…',
    'The microphone is with Live mode': 'Live 모드가 마이크를 사용 중입니다',
    'Live now': '지금 라이브',
    'Nothing is being sent yet.': '아직 아무것도 보내지 않습니다.',
    'Microphone live': '마이크 라이브',
    'Microphone off air': '마이크 꺼져 있음',
    'Microphone paused': '마이크 일시 정지됨',
    'Screen live': '화면 라이브',
    'Screen off air': '화면 꺼져 있음',
    'Screen paused': '화면 일시 정지됨',
    'Live mode is not set up yet': 'Live 모드가 아직 설정되지 않았습니다',
    'Choose the provider and what goes live in Settings › Skyberga.':
      '설정 › Skyberga에서 제공자와 라이브로 보낼 것을 고르세요.',
    'Live mode needs your permission': 'Live 모드에는 허락이 필요합니다',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      '설정 › Skyberga에서 Live 모드를 허용하세요.',
    'Microphone and screen are paused. Nothing is being sent.':
      '마이크와 화면이 일시 정지되었습니다. 아무것도 보내지 않습니다.',
    'Live does not come back on its own.': 'Live는 저절로 다시 시작되지 않습니다.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      '설정에서 Live 선택이나 허용이 바뀌었습니다. 먼저 그곳을 확인하세요.',
    'Live paused: protected app': 'Live 일시 정지됨: 보호된 앱',
    'You are in a protected app. Here I neither listen nor look.':
      '보호된 앱을 사용 중입니다. 여기서는 듣지도 보지도 않습니다.',
    'Live paused: password field': 'Live 일시 정지됨: 비밀번호 필드',
    'A password field is in focus. Here I neither listen nor look.':
      '비밀번호 필드가 선택되어 있습니다. 여기서는 듣지도 보지도 않습니다.',
    'Live paused: you interrupted': 'Live 일시 정지됨: 직접 중단함',
    'I stopped speaking right away.': '바로 말을 멈췄습니다.',
    'Live paused: microphone muted': 'Live 일시 정지됨: 마이크 음소거',
    'With the microphone muted and no screen, nothing is live.':
      '마이크가 음소거되고 화면도 없어 라이브로 보내는 것이 없습니다.',
    'Live paused: I lost the window': 'Live 일시 정지됨: 윈도우를 놓침',
    'The window I was following closed or changed.': '따라가던 윈도우가 닫혔거나 바뀌었습니다.',
    'Live paused: {provider} disconnected': 'Live 일시 정지됨: {provider} 연결 끊김',
    'The connection to {provider} dropped. I did not switch providers.':
      '{provider} 연결이 끊겼습니다. 제공자를 바꾸지 않았습니다.',
    'Live paused: permission withdrawn': 'Live 일시 정지됨: 허용 취소됨',
    'You withdrew the Live mode permission in Settings.': '설정에서 Live 모드 허용을 취소했습니다.',
    'I cannot read the state of Live mode': 'Live 모드 상태를 읽을 수 없습니다',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      '마이크와 화면이 전송되고 있는지 알 수 없습니다. 확실히 하려면 중지하세요.',
    'I did not switch providers or keys: that choice is yours alone.':
      '제공자도 키도 바꾸지 않았습니다. 그 선택은 직접 하셔야 합니다.',
    'Gemini Live has no key': 'Google 키가 없습니다',
    'OpenAI Realtime has no key': 'OpenAI 키가 없습니다',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      '설정에서 키를 추가하거나 Mexerica Cloud를 고르세요.',
    'Google refused the Gemini Live key': 'Google이 Gemini Live 키를 거부했습니다',
    'OpenAI refused the Realtime key': 'OpenAI가 키를 거부했습니다',
    'Gemini Live disconnected': 'Gemini Live 연결이 끊겼습니다',
    'OpenAI Realtime disconnected': 'OpenAI 연결이 끊겼습니다',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live가 멈췄습니다. 마이크와 화면을 보내지 않습니다.',
    'The screen is not available for Live': 'Live에서 화면을 사용할 수 없습니다',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      '시스템 설정 › 개인정보 보호 및 보안에서 Mexerica의 화면 기록 권한을 확인하세요.',
    'This app is protected|live': '이 앱은 보호되어 있습니다',
    'In this app I neither listen nor look. Nothing was sent.':
      '이 앱에서는 듣지도 보지도 않습니다. 아무것도 보내지 않았습니다.',
    'Password field in focus|live': '비밀번호 필드가 선택됨',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      '비밀번호 필드가 선택되어 있으면 듣지도 보지도 않습니다. 필드에서 나간 뒤 다시 시도하세요.',
    'That request is no longer valid|live': '그 요청은 더 이상 유효하지 않습니다',
    'The session changed while the request was on its way. Nothing was done.|live':
      '요청이 전달되는 동안 세션이 바뀌었습니다. 아무것도 하지 않았습니다.',
    'Live mode is not allowed right now': '지금은 Live 모드가 허용되지 않습니다',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga 안전 규칙이 요청을 거부했습니다. 아무것도 보내지 않았습니다.',
    'I lost the connection to the Mac|live': 'Mac과의 연결이 끊겼습니다',
  },
  th: {
    'Turn Live mode on': 'เปิดโหมด Live',
    'Start a session to use Live mode': 'เริ่มเซสชันเพื่อใช้โหมด Live',
    'Reading the Live settings…': 'กำลังอ่านการตั้งค่า Live…',
    'The microphone is with Live mode': 'โหมด Live กำลังใช้ไมโครโฟนอยู่',
    'Live now': 'กำลังถ่ายทอดสด',
    'Nothing is being sent yet.': 'ยังไม่มีการส่งอะไร',
    'Microphone live': 'ไมโครโฟนกำลังถ่ายทอดสด',
    'Microphone off air': 'ไมโครโฟนไม่ได้ถ่ายทอดสด',
    'Microphone paused': 'ไมโครโฟนหยุดชั่วคราว',
    'Screen live': 'หน้าจอกำลังถ่ายทอดสด',
    'Screen off air': 'หน้าจอไม่ได้ถ่ายทอดสด',
    'Screen paused': 'หน้าจอหยุดชั่วคราว',
    'Live mode is not set up yet': 'ยังไม่ได้ตั้งค่าโหมด Live',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'เลือกผู้ให้บริการและสิ่งที่จะถ่ายทอดสดในการตั้งค่า › Skyberga',
    'Live mode needs your permission': 'โหมด Live ต้องได้รับอนุญาตจากคุณ',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'อนุญาตโหมด Live ในการตั้งค่า › Skyberga',
    'Microphone and screen are paused. Nothing is being sent.':
      'ไมโครโฟนและหน้าจอหยุดชั่วคราว ไม่มีการส่งอะไร',
    'Live does not come back on its own.': 'Live จะไม่กลับมาเอง',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'ตัวเลือก Live หรือการอนุญาตเปลี่ยนไปในการตั้งค่า ตรวจสอบที่นั่นก่อน',
    'Live paused: protected app': 'Live หยุดชั่วคราว: แอปที่ได้รับการป้องกัน',
    'You are in a protected app. Here I neither listen nor look.':
      'คุณอยู่ในแอปที่ได้รับการป้องกัน ที่นี่ฉันไม่ฟังและไม่ดู',
    'Live paused: password field': 'Live หยุดชั่วคราว: ช่องรหัสผ่าน',
    'A password field is in focus. Here I neither listen nor look.':
      'ช่องรหัสผ่านกำลังใช้งานอยู่ ที่นี่ฉันไม่ฟังและไม่ดู',
    'Live paused: you interrupted': 'Live หยุดชั่วคราว: คุณขัดจังหวะ',
    'I stopped speaking right away.': 'ฉันหยุดพูดทันที',
    'Live paused: microphone muted': 'Live หยุดชั่วคราว: ปิดเสียงไมโครโฟน',
    'With the microphone muted and no screen, nothing is live.':
      'เมื่อปิดเสียงไมโครโฟนและไม่มีหน้าจอ จึงไม่มีการถ่ายทอดสดใดๆ',
    'Live paused: I lost the window': 'Live หยุดชั่วคราว: หาหน้าต่างไม่พบ',
    'The window I was following closed or changed.': 'หน้าต่างที่ฉันติดตามอยู่ปิดหรือเปลี่ยนไป',
    'Live paused: {provider} disconnected': 'Live หยุดชั่วคราว: {provider} ตัดการเชื่อมต่อ',
    'The connection to {provider} dropped. I did not switch providers.':
      'การเชื่อมต่อกับ {provider} หลุด ฉันไม่ได้เปลี่ยนผู้ให้บริการ',
    'Live paused: permission withdrawn': 'Live หยุดชั่วคราว: ถอนการอนุญาตแล้ว',
    'You withdrew the Live mode permission in Settings.': 'คุณถอนการอนุญาตโหมด Live ในการตั้งค่า',
    'I cannot read the state of Live mode': 'ฉันอ่านสถานะของโหมด Live ไม่ได้',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'ฉันไม่รู้ว่ามีการส่งไมโครโฟนและหน้าจออยู่หรือไม่ กดหยุดเพื่อความแน่ใจ',
    'I did not switch providers or keys: that choice is yours alone.':
      'ฉันไม่ได้เปลี่ยนผู้ให้บริการหรือคีย์ คุณเท่านั้นที่เลือกได้',
    'Gemini Live has no key': 'ไม่มีคีย์ของ Google',
    'OpenAI Realtime has no key': 'ไม่มีคีย์ของ OpenAI',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'เพิ่มคีย์ในการตั้งค่า หรือเลือก Mexerica Cloud ที่นั่น',
    'Google refused the Gemini Live key': 'Google ปฏิเสธคีย์ Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI ปฏิเสธคีย์',
    'Gemini Live disconnected': 'Gemini Live ตัดการเชื่อมต่อ',
    'OpenAI Realtime disconnected': 'OpenAI ตัดการเชื่อมต่อ',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live หยุดแล้ว ไม่มีการส่งไมโครโฟนและหน้าจอ',
    'The screen is not available for Live': 'Live ใช้หน้าจอไม่ได้',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'ตรวจสอบสิทธิ์การบันทึกหน้าจอของ Mexerica ในการตั้งค่าระบบ › ความเป็นส่วนตัวและความปลอดภัย',
    'This app is protected|live': 'แอปนี้ได้รับการป้องกัน',
    'In this app I neither listen nor look. Nothing was sent.':
      'ในแอปนี้ฉันไม่ฟังและไม่ดู ไม่ได้ส่งอะไร',
    'Password field in focus|live': 'ช่องรหัสผ่านกำลังใช้งานอยู่',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'ขณะช่องรหัสผ่านใช้งานอยู่ ฉันไม่ฟังและไม่ดู ออกจากช่องนั้นแล้วลองอีกครั้ง',
    'That request is no longer valid|live': 'คำขอนั้นใช้ไม่ได้แล้ว',
    'The session changed while the request was on its way. Nothing was done.|live':
      'เซสชันเปลี่ยนไประหว่างส่งคำขอ ไม่ได้ทำอะไร',
    'Live mode is not allowed right now': 'ขณะนี้ไม่อนุญาตให้ใช้โหมด Live',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'กฎความปลอดภัยของ Skyberga ปฏิเสธคำขอ ไม่ได้ส่งอะไร',
    'I lost the connection to the Mac|live': 'การเชื่อมต่อกับ Mac ขาดหาย',
  },
  id: {
    'Turn Live mode on': 'Aktifkan Mode Live',
    'Start a session to use Live mode': 'Mulai sesi untuk memakai Mode Live',
    'Reading the Live settings…': 'Membaca pengaturan Live…',
    'The microphone is with Live mode': 'Mikrofon sedang dipakai Mode Live',
    'Live now': 'Sedang live',
    'Nothing is being sent yet.': 'Belum ada yang dikirim.',
    'Microphone live': 'Mikrofon live',
    'Microphone off air': 'Mikrofon tidak live',
    'Microphone paused': 'Mikrofon dijeda',
    'Screen live': 'Layar live',
    'Screen off air': 'Layar tidak live',
    'Screen paused': 'Layar dijeda',
    'Live mode is not set up yet': 'Mode Live belum diatur',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Pilih penyedia dan yang akan live di Pengaturan › Skyberga.',
    'Live mode needs your permission': 'Mode Live memerlukan izin Anda',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Berikan izin Mode Live di Pengaturan › Skyberga.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Mikrofon dan layar dijeda. Tidak ada yang dikirim.',
    'Live does not come back on its own.': 'Live tidak kembali dengan sendirinya.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Pilihan Live atau izinnya berubah di Pengaturan. Periksa di sana dulu.',
    'Live paused: protected app': 'Live dijeda: app yang dilindungi',
    'You are in a protected app. Here I neither listen nor look.':
      'Anda berada di app yang dilindungi. Di sini saya tidak mendengar dan tidak melihat.',
    'Live paused: password field': 'Live dijeda: kolom kata sandi',
    'A password field is in focus. Here I neither listen nor look.':
      'Kolom kata sandi sedang aktif. Di sini saya tidak mendengar dan tidak melihat.',
    'Live paused: you interrupted': 'Live dijeda: Anda menyela',
    'I stopped speaking right away.': 'Saya langsung berhenti bicara.',
    'Live paused: microphone muted': 'Live dijeda: mikrofon dibisukan',
    'With the microphone muted and no screen, nothing is live.':
      'Dengan mikrofon dibisukan dan tanpa layar, tidak ada yang live.',
    'Live paused: I lost the window': 'Live dijeda: saya kehilangan jendela',
    'The window I was following closed or changed.':
      'Jendela yang saya ikuti ditutup atau berubah.',
    'Live paused: {provider} disconnected': 'Live dijeda: {provider} terputus',
    'The connection to {provider} dropped. I did not switch providers.':
      'Koneksi ke {provider} terputus. Saya tidak berganti penyedia.',
    'Live paused: permission withdrawn': 'Live dijeda: izin dicabut',
    'You withdrew the Live mode permission in Settings.':
      'Anda mencabut izin Mode Live di Pengaturan.',
    'I cannot read the state of Live mode': 'Saya tidak bisa membaca status Mode Live',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Saya tidak tahu apakah mikrofon dan layar sedang dikirim. Hentikan agar pasti.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Saya tidak berganti penyedia atau kunci: pilihan itu hanya milik Anda.',
    'Gemini Live has no key': 'Kunci Google belum ada',
    'OpenAI Realtime has no key': 'Kunci OpenAI belum ada',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Tambahkan kunci di Pengaturan, atau pilih Mexerica Cloud di sana.',
    'Google refused the Gemini Live key': 'Google menolak kunci Gemini Live',
    'OpenAI refused the Realtime key': 'OpenAI menolak kunci',
    'Gemini Live disconnected': 'Gemini Live terputus',
    'OpenAI Realtime disconnected': 'OpenAI terputus',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live berhenti. Mikrofon dan layar tidak dikirim.',
    'The screen is not available for Live': 'Layar tidak tersedia untuk Live',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Periksa izin Perekaman Layar untuk Mexerica di Pengaturan Sistem › Privasi & Keamanan.',
    'This app is protected|live': 'App ini dilindungi',
    'In this app I neither listen nor look. Nothing was sent.':
      'Di app ini saya tidak mendengar dan tidak melihat. Tidak ada yang dikirim.',
    'Password field in focus|live': 'Kolom kata sandi aktif',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Saat kolom kata sandi aktif, saya tidak mendengar dan tidak melihat. Keluar dari kolom itu dan coba lagi.',
    'That request is no longer valid|live': 'Permintaan itu tidak berlaku lagi',
    'The session changed while the request was on its way. Nothing was done.|live':
      'Sesi berubah saat permintaan sedang dikirim. Tidak ada yang dilakukan.',
    'Live mode is not allowed right now': 'Mode Live tidak diizinkan saat ini',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Aturan keamanan Skyberga menolak permintaan itu. Tidak ada yang dikirim.',
    'I lost the connection to the Mac|live': 'Saya kehilangan koneksi ke Mac',
  },
  hi: {
    'Turn Live mode on': 'Live मोड चालू करें',
    'Start a session to use Live mode': 'Live मोड इस्तेमाल करने के लिए सत्र शुरू करें',
    'Reading the Live settings…': 'Live की सेटिंग्स पढ़ी जा रही हैं…',
    'The microphone is with Live mode': 'माइक्रोफ़ोन Live मोड के पास है',
    'Live now': 'अभी लाइव',
    'Nothing is being sent yet.': 'अभी कुछ नहीं भेजा जा रहा।',
    'Microphone live': 'माइक्रोफ़ोन लाइव',
    'Microphone off air': 'माइक्रोफ़ोन लाइव नहीं है',
    'Microphone paused': 'माइक्रोफ़ोन रुका हुआ',
    'Screen live': 'स्क्रीन लाइव',
    'Screen off air': 'स्क्रीन लाइव नहीं है',
    'Screen paused': 'स्क्रीन रुकी हुई',
    'Live mode is not set up yet': 'Live मोड अभी सेट नहीं है',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'सेटिंग्स › Skyberga में प्रदाता और क्या लाइव जाए, चुनें।',
    'Live mode needs your permission': 'Live मोड को आपकी अनुमति चाहिए',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'सेटिंग्स › Skyberga में Live मोड की अनुमति दें।',
    'Microphone and screen are paused. Nothing is being sent.':
      'माइक्रोफ़ोन और स्क्रीन रुके हुए हैं। कुछ नहीं भेजा जा रहा।',
    'Live does not come back on its own.': 'Live अपने आप वापस नहीं आता।',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'सेटिंग्स में Live का चुनाव या उसकी अनुमति बदल गई। पहले वहाँ देख लें।',
    'Live paused: protected app': 'Live रुका: सुरक्षित ऐप',
    'You are in a protected app. Here I neither listen nor look.':
      'आप एक सुरक्षित ऐप में हैं। यहाँ मैं न सुनता हूँ, न देखता हूँ।',
    'Live paused: password field': 'Live रुका: पासवर्ड फ़ील्ड',
    'A password field is in focus. Here I neither listen nor look.':
      'पासवर्ड फ़ील्ड चुना हुआ है। यहाँ मैं न सुनता हूँ, न देखता हूँ।',
    'Live paused: you interrupted': 'Live रुका: आपने बीच में रोका',
    'I stopped speaking right away.': 'मैंने तुरंत बोलना बंद कर दिया।',
    'Live paused: microphone muted': 'Live रुका: माइक्रोफ़ोन म्यूट है',
    'With the microphone muted and no screen, nothing is live.':
      'माइक्रोफ़ोन म्यूट है और स्क्रीन नहीं है, इसलिए कुछ भी लाइव नहीं है।',
    'Live paused: I lost the window': 'Live रुका: विंडो नहीं मिली',
    'The window I was following closed or changed.':
      'जिस विंडो पर मैं नज़र रख रहा था, वह बंद हो गई या बदल गई।',
    'Live paused: {provider} disconnected': 'Live रुका: {provider} डिस्कनेक्ट हो गया',
    'The connection to {provider} dropped. I did not switch providers.':
      '{provider} से कनेक्शन टूट गया। मैंने प्रदाता नहीं बदला।',
    'Live paused: permission withdrawn': 'Live रुका: अनुमति वापस ली गई',
    'You withdrew the Live mode permission in Settings.':
      'आपने सेटिंग्स में Live मोड की अनुमति वापस ले ली।',
    'I cannot read the state of Live mode': 'मैं Live मोड की स्थिति नहीं पढ़ पा रहा',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'मुझे नहीं पता कि माइक्रोफ़ोन और स्क्रीन भेजे जा रहे हैं या नहीं। पक्का करने के लिए बंद करें।',
    'I did not switch providers or keys: that choice is yours alone.':
      'मैंने न प्रदाता बदला, न कुंजी: यह चुनाव सिर्फ़ आपका है।',
    'Gemini Live has no key': 'Google की कुंजी नहीं है',
    'OpenAI Realtime has no key': 'OpenAI की कुंजी नहीं है',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'सेटिंग्स में कुंजी जोड़ें, या वहाँ Mexerica Cloud चुनें।',
    'Google refused the Gemini Live key': 'Google ने Gemini Live की कुंजी अस्वीकार की',
    'OpenAI refused the Realtime key': 'OpenAI ने कुंजी अस्वीकार की',
    'Gemini Live disconnected': 'Gemini Live डिस्कनेक्ट हो गया',
    'OpenAI Realtime disconnected': 'OpenAI डिस्कनेक्ट हो गया',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live बंद हो गया। माइक्रोफ़ोन और स्क्रीन नहीं भेजे जा रहे।',
    'The screen is not available for Live': 'Live के लिए स्क्रीन उपलब्ध नहीं है',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'सिस्टम सेटिंग्स › गोपनीयता और सुरक्षा में Mexerica के लिए स्क्रीन रिकॉर्डिंग की अनुमति जाँचें।',
    'This app is protected|live': 'यह ऐप सुरक्षित है',
    'In this app I neither listen nor look. Nothing was sent.':
      'इस ऐप में मैं न सुनता हूँ, न देखता हूँ। कुछ नहीं भेजा गया।',
    'Password field in focus|live': 'पासवर्ड फ़ील्ड चुना हुआ है',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'पासवर्ड फ़ील्ड चुना होने पर मैं न सुनता हूँ, न देखता हूँ। फ़ील्ड से बाहर आकर फिर कोशिश करें।',
    'That request is no longer valid|live': 'वह अनुरोध अब मान्य नहीं है',
    'The session changed while the request was on its way. Nothing was done.|live':
      'अनुरोध पहुँचने के दौरान सत्र बदल गया। कुछ नहीं किया गया।',
    'Live mode is not allowed right now': 'अभी Live मोड की अनुमति नहीं है',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga के एक सुरक्षा नियम ने अनुरोध अस्वीकार किया। कुछ नहीं भेजा गया।',
    'I lost the connection to the Mac|live': 'Mac से कनेक्शन टूट गया',
  },
  bn: {
    'Turn Live mode on': 'Live মোড চালু করুন',
    'Start a session to use Live mode': 'Live মোড ব্যবহার করতে একটি সেশন শুরু করুন',
    'Reading the Live settings…': 'Live সেটিংস পড়া হচ্ছে…',
    'The microphone is with Live mode': 'মাইক্রোফোন Live মোডের কাছে আছে',
    'Live now': 'এখন লাইভ',
    'Nothing is being sent yet.': 'এখনও কিছু পাঠানো হচ্ছে না।',
    'Microphone live': 'মাইক্রোফোন লাইভ',
    'Microphone off air': 'মাইক্রোফোন লাইভ নয়',
    'Microphone paused': 'মাইক্রোফোন বিরতিতে',
    'Screen live': 'স্ক্রিন লাইভ',
    'Screen off air': 'স্ক্রিন লাইভ নয়',
    'Screen paused': 'স্ক্রিন বিরতিতে',
    'Live mode is not set up yet': 'Live মোড এখনও সেট করা হয়নি',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'সেটিংস › Skyberga-তে প্রদানকারী ও কী লাইভ যাবে তা বেছে নিন।',
    'Live mode needs your permission': 'Live মোডের জন্য আপনার অনুমতি দরকার',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'সেটিংস › Skyberga-তে Live মোডের অনুমতি দিন।',
    'Microphone and screen are paused. Nothing is being sent.':
      'মাইক্রোফোন ও স্ক্রিন বিরতিতে। কিছু পাঠানো হচ্ছে না।',
    'Live does not come back on its own.': 'Live নিজে থেকে ফিরে আসে না।',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'সেটিংসে Live-এর পছন্দ বা অনুমতি বদলে গেছে। আগে সেখানে দেখে নিন।',
    'Live paused: protected app': 'Live বিরতিতে: সুরক্ষিত অ্যাপ',
    'You are in a protected app. Here I neither listen nor look.':
      'আপনি একটি সুরক্ষিত অ্যাপে আছেন। এখানে আমি শুনি না, দেখিও না।',
    'Live paused: password field': 'Live বিরতিতে: পাসওয়ার্ড ক্ষেত্র',
    'A password field is in focus. Here I neither listen nor look.':
      'একটি পাসওয়ার্ড ক্ষেত্র সক্রিয়। এখানে আমি শুনি না, দেখিও না।',
    'Live paused: you interrupted': 'Live বিরতিতে: আপনি থামিয়েছেন',
    'I stopped speaking right away.': 'সঙ্গে সঙ্গে কথা বলা বন্ধ করেছি।',
    'Live paused: microphone muted': 'Live বিরতিতে: মাইক্রোফোন মিউট',
    'With the microphone muted and no screen, nothing is live.':
      'মাইক্রোফোন মিউট এবং স্ক্রিনও নেই, তাই কিছুই লাইভ নয়।',
    'Live paused: I lost the window': 'Live বিরতিতে: উইন্ডোটি পাচ্ছি না',
    'The window I was following closed or changed.':
      'যে উইন্ডোটি অনুসরণ করছিলাম তা বন্ধ হয়েছে বা বদলে গেছে।',
    'Live paused: {provider} disconnected': 'Live বিরতিতে: {provider} সংযোগ বিচ্ছিন্ন করেছে',
    'The connection to {provider} dropped. I did not switch providers.':
      '{provider}-এর সঙ্গে সংযোগ কেটে গেছে। আমি প্রদানকারী বদলাইনি।',
    'Live paused: permission withdrawn': 'Live বিরতিতে: অনুমতি তুলে নেওয়া হয়েছে',
    'You withdrew the Live mode permission in Settings.':
      'আপনি সেটিংসে Live মোডের অনুমতি তুলে নিয়েছেন।',
    'I cannot read the state of Live mode': 'Live মোডের অবস্থা পড়তে পারছি না',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'মাইক্রোফোন ও স্ক্রিন পাঠানো হচ্ছে কি না জানি না। নিশ্চিত হতে থামান।',
    'I did not switch providers or keys: that choice is yours alone.':
      'আমি প্রদানকারী বা কী বদলাইনি: এই সিদ্ধান্ত শুধু আপনার।',
    'Gemini Live has no key': 'Google কী নেই',
    'OpenAI Realtime has no key': 'OpenAI কী নেই',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'সেটিংসে কী যোগ করুন, অথবা সেখানে Mexerica Cloud বেছে নিন।',
    'Google refused the Gemini Live key': 'Google Gemini Live কী প্রত্যাখ্যান করেছে',
    'OpenAI refused the Realtime key': 'OpenAI কী প্রত্যাখ্যান করেছে',
    'Gemini Live disconnected': 'Gemini Live সংযোগ বিচ্ছিন্ন হয়েছে',
    'OpenAI Realtime disconnected': 'OpenAI সংযোগ বিচ্ছিন্ন হয়েছে',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live থেমে গেছে। মাইক্রোফোন ও স্ক্রিন পাঠানো হচ্ছে না।',
    'The screen is not available for Live': 'Live-এর জন্য স্ক্রিন পাওয়া যাচ্ছে না',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'সিস্টেম সেটিংস › গোপনীয়তা ও নিরাপত্তা-তে Mexerica-র স্ক্রিন রেকর্ডিংয়ের অনুমতি দেখে নিন।',
    'This app is protected|live': 'এই অ্যাপটি সুরক্ষিত',
    'In this app I neither listen nor look. Nothing was sent.':
      'এই অ্যাপে আমি শুনি না, দেখিও না। কিছু পাঠানো হয়নি।',
    'Password field in focus|live': 'পাসওয়ার্ড ক্ষেত্র সক্রিয়',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'পাসওয়ার্ড ক্ষেত্র সক্রিয় থাকলে আমি শুনি না, দেখিও না। ক্ষেত্র থেকে বেরিয়ে আবার চেষ্টা করুন।',
    'That request is no longer valid|live': 'সেই অনুরোধ আর বৈধ নয়',
    'The session changed while the request was on its way. Nothing was done.|live':
      'অনুরোধ পৌঁছানোর সময় সেশন বদলে গেছে। কিছু করা হয়নি।',
    'Live mode is not allowed right now': 'এই মুহূর্তে Live মোডের অনুমতি নেই',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga-র একটি নিরাপত্তা নিয়ম অনুরোধ প্রত্যাখ্যান করেছে। কিছু পাঠানো হয়নি।',
    'I lost the connection to the Mac|live': 'Mac-এর সঙ্গে সংযোগ বিচ্ছিন্ন হয়েছে',
  },
  ur: {
    'Turn Live mode on': 'Live موڈ آن کریں',
    'Start a session to use Live mode': 'Live موڈ استعمال کرنے کے لیے سیشن شروع کریں',
    'Reading the Live settings…': 'Live کی ترتیبات پڑھی جا رہی ہیں…',
    'The microphone is with Live mode': 'مائیکروفون Live موڈ کے پاس ہے',
    'Live now': 'ابھی براہ راست',
    'Nothing is being sent yet.': 'ابھی کچھ نہیں بھیجا جا رہا۔',
    'Microphone live': 'مائیکروفون براہ راست',
    'Microphone off air': 'مائیکروفون براہ راست نہیں',
    'Microphone paused': 'مائیکروفون وقفے پر',
    'Screen live': 'اسکرین براہ راست',
    'Screen off air': 'اسکرین براہ راست نہیں',
    'Screen paused': 'اسکرین وقفے پر',
    'Live mode is not set up yet': 'Live موڈ ابھی سیٹ نہیں ہوا',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'ترتیبات › Skyberga میں فراہم کنندہ اور جو کچھ براہ راست جائے وہ چنیں۔',
    'Live mode needs your permission': 'Live موڈ کو آپ کی اجازت چاہیے',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'ترتیبات › Skyberga میں Live موڈ کی اجازت دیں۔',
    'Microphone and screen are paused. Nothing is being sent.':
      'مائیکروفون اور اسکرین وقفے پر ہیں۔ کچھ نہیں بھیجا جا رہا۔',
    'Live does not come back on its own.': 'Live خود واپس نہیں آتا۔',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'ترتیبات میں Live کا انتخاب یا اس کی اجازت بدل گئی۔ پہلے وہاں دیکھ لیں۔',
    'Live paused: protected app': 'Live وقفے پر: محفوظ ایپ',
    'You are in a protected app. Here I neither listen nor look.':
      'آپ ایک محفوظ ایپ میں ہیں۔ یہاں میں نہ سنتا ہوں، نہ دیکھتا ہوں۔',
    'Live paused: password field': 'Live وقفے پر: پاس ورڈ فیلڈ',
    'A password field is in focus. Here I neither listen nor look.':
      'پاس ورڈ فیلڈ منتخب ہے۔ یہاں میں نہ سنتا ہوں، نہ دیکھتا ہوں۔',
    'Live paused: you interrupted': 'Live وقفے پر: آپ نے بیچ میں روکا',
    'I stopped speaking right away.': 'میں نے فوراً بولنا بند کر دیا۔',
    'Live paused: microphone muted': 'Live وقفے پر: مائیکروفون خاموش ہے',
    'With the microphone muted and no screen, nothing is live.':
      'مائیکروفون خاموش ہے اور اسکرین بھی نہیں، اس لیے کچھ براہ راست نہیں جا رہا۔',
    'Live paused: I lost the window': 'Live وقفے پر: ونڈو نہیں ملی',
    'The window I was following closed or changed.':
      'جس ونڈو پر میری نظر تھی وہ بند ہو گئی یا بدل گئی۔',
    'Live paused: {provider} disconnected': 'Live وقفے پر: {provider} کا رابطہ ٹوٹ گیا',
    'The connection to {provider} dropped. I did not switch providers.':
      '{provider} سے رابطہ ٹوٹ گیا۔ میں نے فراہم کنندہ نہیں بدلا۔',
    'Live paused: permission withdrawn': 'Live وقفے پر: اجازت واپس لے لی گئی',
    'You withdrew the Live mode permission in Settings.':
      'آپ نے ترتیبات میں Live موڈ کی اجازت واپس لے لی۔',
    'I cannot read the state of Live mode': 'میں Live موڈ کی حالت نہیں پڑھ پا رہا',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'مجھے معلوم نہیں کہ مائیکروفون اور اسکرین بھیجے جا رہے ہیں یا نہیں۔ یقین کے لیے روک دیں۔',
    'I did not switch providers or keys: that choice is yours alone.':
      'میں نے نہ فراہم کنندہ بدلا، نہ کلید: یہ انتخاب صرف آپ کا ہے۔',
    'Gemini Live has no key': 'Google کی کلید موجود نہیں',
    'OpenAI Realtime has no key': 'OpenAI کی کلید موجود نہیں',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'ترتیبات میں کلید شامل کریں، یا وہاں Mexerica Cloud چنیں۔',
    'Google refused the Gemini Live key': 'Google نے Gemini Live کی کلید مسترد کر دی',
    'OpenAI refused the Realtime key': 'OpenAI نے کلید مسترد کر دی',
    'Gemini Live disconnected': 'Gemini Live کا رابطہ ٹوٹ گیا',
    'OpenAI Realtime disconnected': 'OpenAI کا رابطہ ٹوٹ گیا',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live رک گیا۔ مائیکروفون اور اسکرین نہیں بھیجے جا رہے۔',
    'The screen is not available for Live': 'Live کے لیے اسکرین دستیاب نہیں',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'سسٹم کی ترتیبات › رازداری اور سیکیورٹی میں Mexerica کے لیے اسکرین ریکارڈنگ کی اجازت دیکھ لیں۔',
    'This app is protected|live': 'یہ ایپ محفوظ ہے',
    'In this app I neither listen nor look. Nothing was sent.':
      'اس ایپ میں میں نہ سنتا ہوں، نہ دیکھتا ہوں۔ کچھ نہیں بھیجا گیا۔',
    'Password field in focus|live': 'پاس ورڈ فیلڈ منتخب ہے',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'پاس ورڈ فیلڈ منتخب ہو تو میں نہ سنتا ہوں، نہ دیکھتا ہوں۔ فیلڈ سے باہر آ کر دوبارہ کوشش کریں۔',
    'That request is no longer valid|live': 'وہ درخواست اب درست نہیں رہی',
    'The session changed while the request was on its way. Nothing was done.|live':
      'درخواست پہنچنے کے دوران سیشن بدل گیا۔ کچھ نہیں کیا گیا۔',
    'Live mode is not allowed right now': 'ابھی Live موڈ کی اجازت نہیں ہے',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Skyberga کے ایک حفاظتی اصول نے درخواست مسترد کر دی۔ کچھ نہیں بھیجا گیا۔',
    'I lost the connection to the Mac|live': 'Mac سے رابطہ ٹوٹ گیا',
  },
  gn: {
    'Turn Live mode on': 'Emyandy Live módo',
    'Start a session to use Live mode': 'Eñepyrũ peteĩ sesión eipuru hag̃ua Live módo',
    'Reading the Live settings…': 'Omoñe’ẽ hína Live ñemboheko…',
    'The microphone is with Live mode': 'Micrófono oĩ Live módo ndive',
    'Live now': 'Ko’ág̃a en vivo',
    'Nothing is being sent yet.': 'Noñemondói gueteri mba’eve.',
    'Microphone live': 'Micrófono en vivo',
    'Microphone off air': 'Micrófono ndaha’éi en vivo',
    'Microphone paused': 'Micrófono opytu’u',
    'Screen live': 'Pantálla en vivo',
    'Screen off air': 'Pantálla ndaha’éi en vivo',
    'Screen paused': 'Pantálla opytu’u',
    'Live mode is not set up yet': 'Live módo noñembohekói gueteri',
    'Choose the provider and what goes live in Settings › Skyberga.':
      'Eiporavo ome’ẽva ha mba’épa ohóta en vivo Ñemboheko › Skyberga-pe.',
    'Live mode needs your permission': 'Live módo oikotevẽ ne ñemoneĩ',
    'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.':
      'Emoneĩ Live módo Ñemboheko › Skyberga-pe.',
    'Microphone and screen are paused. Nothing is being sent.':
      'Micrófono ha pantálla opytu’u. Noñemondói mba’eve.',
    'Live does not come back on its own.': 'Live ndoujeýi ijeheguiete.',
    'The Live choice or its permission changed in Settings. Check it there first.':
      'Live jeporavo térã iñemoneĩ iñambue Ñembohekópe. Ehecha upépe raẽ.',
    'Live paused: protected app': 'Live opytu’u: app oñangarekóva',
    'You are in a protected app. Here I neither listen nor look.':
      'Reime peteĩ app oñangarekóvape. Ápe nahendúi ha namañái.',
    'Live paused: password field': 'Live opytu’u: ñe’ẽñemi renda',
    'A password field is in focus. Here I neither listen nor look.':
      'Ñe’ẽñemi renda ojeporavo. Ápe nahendúi ha namañái.',
    'Live paused: you interrupted': 'Live opytu’u: nde remombyta',
    'I stopped speaking right away.': 'Apoi voi añe’ẽgui.',
    'Live paused: microphone muted': 'Live opytu’u: micrófono okirirĩ',
    'With the microphone muted and no screen, nothing is live.':
      'Micrófono okirirĩ ha ndaipóri pantálla, upévare ndaipóri mba’eve en vivo.',
    'Live paused: I lost the window': 'Live opytu’u: ndajuhúi pe ovetã',
    'The window I was following closed or changed.': 'Pe ovetã asegíva oñemboty térã iñambue.',
    'Live paused: {provider} disconnected': 'Live opytu’u: {provider} ojei',
    'The connection to {provider} dropped. I did not switch providers.':
      'Joaju {provider} ndive okytĩ. Namoambuéi ome’ẽva.',
    'Live paused: permission withdrawn': 'Live opytu’u: ñemoneĩ ojepe’a',
    'You withdrew the Live mode permission in Settings.':
      'Nde reipe’a Live módo ñemoneĩ Ñembohekópe.',
    'I cannot read the state of Live mode': 'Ndaikatúi amoñe’ẽ mba’éichapa oĩ Live módo',
    'I do not know whether the microphone and the screen are being sent. Stop to be sure.':
      'Ndaikuaái oñemondópa hína micrófono ha pantálla. Emombyta reikuaa porã hag̃ua.',
    'I did not switch providers or keys: that choice is yours alone.':
      'Namoambuéi ome’ẽva ni llave: upéva nde añoite reiporavo.',
    'Gemini Live has no key': 'Ndaipóri Google llave',
    'OpenAI Realtime has no key': 'Ndaipóri OpenAI llave',
    'Add the key in Settings, or choose Mexerica Cloud there.':
      'Embojoapy pe llave Ñembohekópe, térã eiporavo upépe Mexerica Cloud.',
    'Google refused the Gemini Live key': 'Google ombotove Gemini Live llave',
    'OpenAI refused the Realtime key': 'OpenAI ombotove pe llave',
    'Gemini Live disconnected': 'Gemini Live ojei',
    'OpenAI Realtime disconnected': 'OpenAI ojei',
    'Live stopped. The microphone and the screen are not being sent.':
      'Live opyta. Micrófono ha pantálla noñemondói hína.',
    'The screen is not available for Live': 'Pantálla ndaikatúi ojepuru Live-pe g̃uarã',
    'Check the Screen Recording permission for Mexerica in System Settings › Privacy & Security.':
      'Ehecha Mexerica ñemoneĩ ograva hag̃ua pantálla: Ajustes del Sistema › Privacidad y seguridad.',
    'This app is protected|live': 'Ko app oñeñangareko hese',
    'In this app I neither listen nor look. Nothing was sent.':
      'Ko app-pe nahendúi ha namañái. Noñemondói mba’eve.',
    'Password field in focus|live': 'Ñe’ẽñemi renda ojeporavo',
    'With a password field in focus I neither listen nor look. Leave the field and try again.':
      'Ñe’ẽñemi renda ojeporavo jave nahendúi ha namañái. Esẽ upégui ha eñeha’ã jey.',
    'That request is no longer valid|live': 'Upe mba’ejerure ndovalevéima',
    'The session changed while the request was on its way. Nothing was done.|live':
      'Sesión iñambue pe mba’ejerure og̃uahẽ aja. Ndojejapói mba’eve.',
    'Live mode is not allowed right now': 'Live módo noñemoneĩri ko’ág̃a',
    'A Skyberga safety rule refused the request. Nothing was sent.':
      'Peteĩ Skyberga regla de seguridad ombotove pe mba’ejerure. Noñemondói mba’eve.',
    'I lost the connection to the Mac|live': 'Oñehundi che joaju Mac ndive',
  },
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga Quick settings and error copy across all 10 app locales (English keys + 9 locale catalogs).
// Keeps Skyberga isolated from the app's global translate catalog while localizing every Quick string.
/* eslint-disable max-lines */
import type { Locale } from '../../i18n/languages.ts'

export const QUICK_PT_BR = {
  'I couldn’t read this screen.': 'Não consegui ler esta tela.',
  'Corner browser': 'Navegador no canto',
  'The corner browser is off in Skyberga settings.':
    'O Navegador no canto está desligado nos Ajustes da Skyberga.',
  'Skyberga Quick': 'Skyberga Rápido',
  'Enable Skyberga Quick': 'Ativar o Skyberga Rápido',
  'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
    'Libera os recursos rápidos abaixo. Cada opção obedece à chave principal, aos apps protegidos e à aprovação de uso único.',
  'Draw on screen': 'Anotar na tela',
  'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
    'Permite que o Skyberga desenhe setas, caixas, cartões e tinta sobre a janela alvo. Apenas visual: nunca clica, digita nem abre links, e apps protegidos ficam de fora.',
  'Instant commands': 'Comandos rápidos',
  'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
    'Limpe desenhos, pause, pare ou cancele sem chamar um modelo. No modo Agir, abra um endereço da web ou um app. Os outros comandos vão para o modelo de IA que você escolheu, então não ficam só neste computador.',
  'Navigation in Show me': 'Navegação no Mostre-me',
  'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
    'Permite comandos leves de navegação (rolar, abas, zoom, buscar, voltar, avançar e recarregar) mesmo no modo Mostre-me. Cliques, desfazer e abrir apps ou endereços continuam exigindo o modo Agir.',
  'Answer out loud': 'Responder em voz alta',
  'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
    'Quando você pede por voz, a Skyberga também fala a resposta, com uma voz deste Mac. Toque no microfone para interromper. A resposta sempre aparece por escrito também.',
  'Lower the sound while I talk': 'Baixar o som enquanto eu falo',
  'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
    'Músicas e vídeos ficam mais baixos enquanto o Skyberga ouve o seu pedido e voltam logo depois.',
  'Words you say often': 'Palavras que você usa muito',
  'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
    'Nomes de pessoas, lugares e projetos, separados por vírgula. Ajudam este Mac a escrever certo quando você fala e nunca saem dele.',
  'Block Live mode': 'Bloquear Modo Live',
  'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
    'Encerra qualquer sessão Live do Skyberga e impede que outra comece. A Voz neste Mac continua funcionando.',
  'Voice on this Mac': 'Voz neste Mac',
  'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
    'O microfone do painel entende você neste Mac, e o som nunca sai dele. Em português e inglês, comandos curtos, como abrir um site ou um app, rolar e trocar de aba, acontecem na hora. Desligado, ele usa a voz de Configurações › Voz.',
  'Answer when I say “Skyberga”': 'Responder quando eu disser “Skyberga”',
  'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
    'Deixa o microfone aberto enquanto o painel do Skyberga está aberto, e o que você diz depois de “Skyberga” ou “Ei Berga” é enviado na hora. Enquanto o Skyberga executa passos, com o app em português ou inglês, só “pare” ou “pausa” já o pausa. O resto é descartado neste Mac. Qualquer voz perto do Mac vale, até a de um vídeo.',
  'Say “Skyberga” and what you want.': 'Diga “Skyberga” e o que você quer.',
  'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
    'Seu pedido passou de 15 segundos, então o Skyberga não enviou. Confira o texto na caixa e envie você mesmo.',
  'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
    'O Skyberga pode não ter ouvido tudo, então não enviou. Confira o texto na caixa e envie você mesmo.',
  'To confirm, click the button or write “yes”.':
    'Para confirmar, clique no botão ou escreva “sim”.',
  'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
    'O Skyberga ouviu o nome, mas nenhum pedido. Diga “Skyberga” de novo e o que você quer.',
  'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
    'Permita que o Mexerica use o Microfone e o Reconhecimento de Fala em Ajustes do Sistema › Privacidade e Segurança e tente de novo.',
  'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
    'Este Mac ainda não entende o seu idioma sozinho. Adicione-o em Ajustes do Sistema › Teclado › Ditado, ou desligue Voz neste Mac para usar a voz de Configurações › Voz.',
  'Verify results': 'Verificar resultado',
  'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
    'Confere a tela e a árvore de acessibilidade após um passo aprovado antes de dizer pronto. Apenas leitura: a verificação nunca envia cliques nem teclas extras.',
  'Turning off Skyberga above disables all of them right away.':
    'Desligar o Skyberga acima desativa todas na hora.',
  'Clear drawings': 'Limpar desenhos',
  'Skyberga could not draw that on screen.': 'O Skyberga não conseguiu desenhar isso na tela.',
  'Screen annotations are paused in this session.':
    'As anotações na tela estão pausadas nesta sessão.',
  'Skyberga cannot ask for passwords or codes on screen.':
    'O Skyberga não pode pedir senhas nem códigos na tela.',
  'Too many annotations on screen: clear them and try again.':
    'Muitas anotações na tela: limpe e tente de novo.',
  'Skyberga cannot draw over a protected app or its own panel.':
    'O Skyberga não pode desenhar sobre um app protegido nem sobre o próprio painel.',
  'Instant command not recognized locally.': 'Comando rápido não reconhecido localmente.',
  'Skyberga did not repeat that. Say or type the whole command.':
    'O Skyberga não repetiu isso. Diga ou escreva o comando inteiro.',
  'I put the earlier text back. Clicks, sends and saved files stay as they are.':
    'Devolvi o texto de antes. Cliques, envios e arquivos salvos continuam como estão.',
  'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
    'Não tenho texto para devolver aqui. Clique, envio e arquivo salvo eu não desfaço. Se o app permitir, tecle ⌘Z.',
  'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
    'Esse texto não está mais como eu deixei, então não mexi em nada. Clique, envio e arquivo salvo eu não desfaço.',
  'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
    'Tentei devolver o texto de antes, mas não consegui confirmar. Confira a tela: ele pode estar em outro campo.',
  'I put the setting back as it was.': 'Devolvi o ajuste como estava.',
  'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
    'Feito por enquanto. Este Mac alterna sozinho entre claro e escuro, então pode mudar de novo mais tarde.',
  'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
    'O macOS está perguntando se o Mexerica pode controlar o System Events. Responda você e peça de novo.',
  'That setting has changed since, so I left it as it is.':
    'Esse ajuste mudou depois disso, então deixei como está.',
  'I tried to change it, but could not confirm it. Check it on your Mac.':
    'Tentei mudar, mas não consegui confirmar. Confira no seu Mac.',
  'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
    'O macOS não deixou o Mexerica mudar isso. Permita o System Events para o Mexerica em Ajustes do Sistema › Privacidade e Segurança › Automação e peça de novo.',
  'This instant command is not available on this device. Try asking Skyberga normally.':
    'Este comando rápido não está disponível neste dispositivo. Tente pedir normalmente ao Skyberga.',
  'Switch to Act mode to run this instant command.':
    'Mude para o modo Agir para executar este comando rápido.',
  'Instant commands cannot act on a protected app or the Skyberga panel.':
    'Comandos rápidos não atuam sobre um app protegido nem sobre o painel do Skyberga.',
  'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
    'O Skyberga não soube o que clicar. Ponha o mouse sobre o botão ou link e peça de novo.',
  'Which one do you mean?': 'Qual deles você quer?',
  'More than one matching label was found on screen. Be more specific.':
    'Mais de um rótulo igual apareceu na tela. Seja mais específico.',
  'That label or app was not found in the active window.':
    'Esse rótulo ou aplicativo não foi encontrado na janela ativa.',
  'The target changed before the click. Try the command again.':
    'O alvo mudou antes do clique. Peça o comando de novo.',
  'Label click cancelled.': 'Clique por rótulo cancelado.',
  'Find opened. Type the search term yourself; Skyberga did not write it.':
    'A busca foi aberta. Digite o termo você mesmo; o Skyberga não o escreveu.',
  'Skyberga is paused. Resume before running commands.':
    'O Skyberga está pausado. Retome antes de executar comandos.',
  'Only plain http or https addresses without login info can be opened.':
    'Só endereços http ou https simples, sem usuário ou senha, podem ser abertos.',
  'Continuous wake word': 'Escuta contínua por palavra-chave',
  'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
    'Escuta localmente a palavra-chave configurada (padrão "skyberga") antes de abrir um pedido. Frases antes da palavra-chave são descartadas, o mudo para a escuta e o áudio nunca é gravado em disco.',
  'Paused: you spoke.': 'Pausado: você falou.',
  'The previous action already happened; pending actions were cancelled.':
    'A ação anterior já aconteceu; as ações pendentes foram canceladas.',
  'Voice input is unavailable right now.': 'A entrada de voz não está disponível agora.',
  'On-device speech recognition is unavailable on this device.':
    'O reconhecimento de voz no dispositivo não está disponível aqui.',
  'Say the wake word before giving a voice command.':
    'Diga a palavra-chave antes de dar um comando por voz.',
  'Retry once when unconfirmed': 'Tentar de novo uma vez sem confirmação',
  'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
    'Permite no máximo uma repetição de um clique simples quando a verificação vem sem evidência. Nunca repete outras ações nem falhas confirmadas.',
  Done: 'Pronto',
  'Could not confirm it finished — check the screen.':
    'Não consegui confirmar se ficou pronto — olhe a tela.',
  'The expected change did not appear on the target window.':
    'A mudança esperada não apareceu na janela alvo.',
  'Stopped because an unexpected dialog or window change appeared.':
    'Parou porque apareceu um diálogo inesperado ou a janela mudou de tamanho.',
  'Stopped because a step did not produce the expected result.':
    'Parou porque um passo não gerou o efeito esperado.',
} as const

export type QuickKey = keyof typeof QUICK_PT_BR

export const QUICK_LOCALES: Record<Exclude<Locale, 'en'>, Record<QuickKey, string>> = {
  'pt-BR': QUICK_PT_BR,
  es: {
    'I couldn’t read this screen.': 'No pude leer esta pantalla.',
    'Corner browser': 'Navegador en la esquina',
    'The corner browser is off in Skyberga settings.':
      'El navegador en la esquina está desactivado en los ajustes de Skyberga.',
    'Skyberga Quick': 'Skyberga Rápido',
    'Enable Skyberga Quick': 'Activar Skyberga Rápido',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Habilita las funciones rápidas locales de abajo. Cada opción obedece al interruptor principal, las apps protegidas y la aprobación de un solo uso.',
    'Draw on screen': 'Anotar en pantalla',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permite que Skyberga dibuje flechas, cuadros, tarjetas y trazos sobre la ventana objetivo. Solo visual: nunca hace clic, escribe ni abre enlaces, y las apps protegidas quedan fuera.',
    'Instant commands': 'Comandos rápidos',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Borra dibujos, pausa, detén o cancela sin un modelo. En el modo Actuar, abre una dirección web o una app. Los demás comandos van al modelo de IA que elegiste, así que no se procesan solo en este equipo.',
    'Navigation in Show me': 'Navegación en Muéstrame',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Permite comandos ligeros de navegación (desplazar, pestañas, zoom, buscar, atrás, adelante y recargar) en modo Muéstrame. Clics, deshacer y abrir apps o direcciones siguen requiriendo modo Actuar.',
    'Answer out loud': 'Responder en voz alta',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Cuando pides algo por voz, Skyberga también dice la respuesta con una voz de este Mac. Pulsa el micrófono para interrumpirla. La respuesta siempre aparece también por escrito.',
    'Lower the sound while I talk': 'Bajar el sonido mientras hablo',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'La música y los videos se oyen más bajo mientras Skyberga escucha tu petición y vuelven justo después.',
    'Words you say often': 'Palabras que usas mucho',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Nombres de personas, lugares y proyectos, separados por comas. Ayudan a este Mac a escribirlos bien cuando hablas y nunca salen de él.',
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Finaliza cualquier sesión Live de Skyberga e impide iniciar otra. La Voz en este Mac sigue funcionando.',
    'Voice on this Mac': 'Voz en este Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'El micrófono del panel te entiende en este Mac y el sonido nunca sale de él. En inglés y portugués, los comandos cortos, como abrir un sitio o una app, desplazarse y cambiar de pestaña, ocurren al instante. Si está desactivado, usa la voz de Configuración › Voz.',
    'Answer when I say “Skyberga”': 'Responder cuando diga “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Mantiene el micrófono abierto mientras el panel de Skyberga está abierto, y lo que dices después de “Skyberga” o “Hey Berga” se envía al instante. Mientras Skyberga realiza pasos, con la app en inglés o portugués, basta con decir “stop” o “pause” para pausarlo. Todo lo demás se descarta en este Mac. Vale cualquier voz cerca del Mac, incluso la de un vídeo.',
    'Say “Skyberga” and what you want.': 'Di “Skyberga” y lo que quieres.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Tu petición pasó de 15 segundos, así que Skyberga no la envió. Revisa el texto del cuadro y envíalo tú.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Puede que Skyberga no lo haya oído todo, así que no lo envió. Revisa el texto del cuadro y envíalo tú.',
    'To confirm, click the button or write “yes”.':
      'Para confirmar, haz clic en el botón o escribe “sí”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga oyó su nombre, pero ninguna petición. Di “Skyberga” otra vez y lo que quieres.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Permite que Mexerica use el Micrófono y el Reconocimiento de voz en Ajustes del Sistema › Privacidad y seguridad e inténtalo de nuevo.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Este Mac todavía no entiende tu idioma por sí solo. Añádelo en Ajustes del Sistema › Teclado › Dictado, o desactiva Voz en este Mac para usar la voz de Configuración › Voz.',
    'Verify results': 'Verificar resultados',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Comprueba la pantalla y el árbol de accesibilidad tras un paso aprobado antes de confirmar. Solo lectura: la verificación nunca envía clics ni teclas adicionales.',
    'Turning off Skyberga above disables all of them right away.':
      'Apagar Skyberga arriba las desactiva todas de inmediato.',
    'Clear drawings': 'Borrar dibujos',
    'Skyberga could not draw that on screen.': 'Skyberga no pudo dibujar eso en pantalla.',
    'Screen annotations are paused in this session.':
      'Las anotaciones en pantalla están en pausa en esta sesión.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga no puede pedir contraseñas ni códigos en pantalla.',
    'Too many annotations on screen: clear them and try again.':
      'Demasiadas anotaciones en pantalla: bórralas e inténtalo de nuevo.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga no puede dibujar sobre una app protegida ni sobre su propio panel.',
    'Instant command not recognized locally.': 'Comando rápido no reconocido localmente.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga no lo repitió. Di o escribe el comando completo.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Devolví el texto anterior. Los clics, los envíos y los archivos guardados siguen igual.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'No tengo ningún texto anterior que devolver aquí. No deshago clics, envíos ni archivos guardados. Si la app lo permite, pulsa ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Ese texto ya no está como lo dejé, así que no cambié nada. No deshago clics, envíos ni archivos guardados.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Intenté devolver el texto anterior, pero no pude confirmarlo. Revisa la pantalla: puede estar en otro campo.',
    'I put the setting back as it was.': 'Dejé el ajuste como estaba.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Hecho por ahora. Este Mac alterna solo entre claro y oscuro, así que puede volver a cambiar más tarde.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS pregunta si Mexerica puede controlar System Events. Respóndelo tú y vuelve a pedírmelo.',
    'That setting has changed since, so I left it as it is.':
      'Ese ajuste cambió después, así que lo dejé como está.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Intenté cambiarlo, pero no pude confirmarlo. Revísalo en tu Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS no dejó que Mexerica cambiara esto. Permite System Events para Mexerica en Ajustes del Sistema › Privacidad y seguridad › Automatización y vuelve a pedirlo.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando rápido no está disponible en este dispositivo. Prueba a pedírselo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Cambia al modo Actuar para ejecutar este comando rápido.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Los comandos rápidos no actúan sobre una app protegida ni sobre el panel de Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga no supo qué pulsar. Pon el ratón sobre el botón o enlace y pídelo de nuevo.',
    'Which one do you mean?': '¿Cuál de ellos quieres?',
    'More than one matching label was found on screen. Be more specific.':
      'Se encontró más de una etiqueta coincidente en pantalla. Sé más específico.',
    'That label or app was not found in the active window.':
      'Esa etiqueta o app no se encontró en la ventana activa.',
    'The target changed before the click. Try the command again.':
      'El objetivo cambió antes del clic. Vuelve a intentar el comando.',
    'Label click cancelled.': 'Clic por etiqueta cancelado.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Se abrió la búsqueda. Escribe el término tú mismo; Skyberga no lo escribió.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga está en pausa. Reanuda antes de ejecutar comandos.',
    'Only plain http or https addresses without login info can be opened.':
      'Solo se pueden abrir direcciones http o https simples sin datos de acceso.',
    'Continuous wake word': 'Escucha continua por palabra clave',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Escucha localmente la palabra clave configurada (por defecto "skyberga") antes de abrir una solicitud. Las frases previas se descartan, silenciar detiene la escucha y el audio nunca se guarda en disco.',
    'Paused: you spoke.': 'En pausa: hablaste.',
    'The previous action already happened; pending actions were cancelled.':
      'La acción anterior ya ocurrió; se cancelaron las acciones pendientes.',
    'Voice input is unavailable right now.': 'La entrada de voz no está disponible ahora.',
    'On-device speech recognition is unavailable on this device.':
      'El reconocimiento de voz en el dispositivo no está disponible aquí.',
    'Say the wake word before giving a voice command.':
      'Di la palabra clave antes de dar un comando de voz.',
    'Retry once when unconfirmed': 'Reintentar una vez si no se confirma',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Permite como máximo un reintento de un clic simple cuando la verificación recibe evidencia vacía. Nunca repite otras acciones ni fallos confirmados.',
    Done: 'Listo',
    'Could not confirm it finished — check the screen.':
      'No pude confirmar que terminó — revisa la pantalla.',
    'The expected change did not appear on the target window.':
      'El cambio esperado no apareció en la ventana objetivo.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Se detuvo porque apareció un diálogo inesperado o cambió el tamaño de la ventana.',
    'Stopped because a step did not produce the expected result.':
      'Se detuvo porque un paso no produjo el resultado esperado.',
  },
  fr: {
    'I couldn’t read this screen.': 'Je n’ai pas pu lire cet écran.',
    'Corner browser': 'Navigateur dans le coin',
    'The corner browser is off in Skyberga settings.':
      'Le navigateur dans le coin est désactivé dans les réglages de Skyberga.',
    'Skyberga Quick': 'Skyberga Rapide',
    'Enable Skyberga Quick': 'Activer Skyberga Rapide',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Active les fonctions locales rapides ci-dessous. Chaque option respecte l’interrupteur principal, les apps protégées et l’approbation à usage unique.',
    'Draw on screen': 'Annoter à l’écran',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permet à Skyberga de dessiner des flèches, cadres, cartes et traits sur la fenêtre cible. Uniquement visuel : aucun clic, saisie ni ouverture de lien, et les apps protégées restent exclues.',
    'Instant commands': 'Commandes instantanées',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Effacez les dessins, mettez en pause, arrêtez ou annulez sans modèle. En mode Agir, ouvrez une adresse web ou une app. Les autres commandes vont au modèle d’IA choisi : elles ne restent pas uniquement sur cet ordinateur.',
    'Navigation in Show me': 'Navigation en mode Montrer',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Autorise la navigation légère (défilement, onglets, zoom, recherche, retour, suivant et actualiser) en mode Montrer. Les clics, l’annulation et l’ouverture d’apps ou d’adresses exigent toujours le mode Agir.',
    'Answer out loud': 'Répondre à voix haute',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Quand vous demandez par la voix, Skyberga dit aussi la réponse, avec une voix de ce Mac. Appuyez sur le micro pour l’interrompre. La réponse s’affiche toujours aussi par écrit.',
    'Lower the sound while I talk': 'Baisser le son pendant que je parle',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'La musique et les vidéos baissent pendant que Skyberga écoute votre demande, puis reviennent juste après.',
    'Words you say often': 'Mots que vous dites souvent',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Noms de personnes, de lieux et de projets, séparés par des virgules. Ils aident ce Mac à bien les écrire quand vous parlez et ne le quittent jamais.',
    'Block Live mode': 'Bloquer le mode Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Met fin à toute session Skyberga Live et empêche le démarrage d’une autre. La Voix sur ce Mac continue de fonctionner.',
    'Voice on this Mac': 'Voix sur ce Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Le micro du panneau vous comprend sur ce Mac, et le son n’en sort jamais. En anglais et en portugais, les commandes courtes, comme ouvrir un site ou une app, faire défiler et changer d’onglet, s’exécutent aussitôt. Désactivé, il utilise la voix de Paramètres › Voix.',
    'Answer when I say “Skyberga”': 'Répondre quand je dis « Skyberga »',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Garde le micro ouvert tant que le panneau Skyberga est ouvert, et ce que vous dites après « Skyberga » ou « Hey Berga » est envoyé aussitôt. Pendant que Skyberga effectue des étapes, avec l’app en anglais ou en portugais, dire seulement « stop » ou « pause » suffit à le mettre en pause. Tout le reste est supprimé sur ce Mac. Toute voix proche du Mac compte, même celle d’une vidéo.',
    'Say “Skyberga” and what you want.': 'Dites « Skyberga » et ce que vous voulez.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Votre demande a dépassé 15 secondes, Skyberga ne l’a donc pas envoyée. Vérifiez le texte dans la zone de saisie et envoyez-le vous-même.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga n’a peut-être pas tout entendu, il n’a donc rien envoyé. Vérifiez le texte dans la zone de saisie et envoyez-le vous-même.',
    'To confirm, click the button or write “yes”.':
      'Pour confirmer, cliquez sur le bouton ou écrivez « oui ».',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga a entendu son nom, mais aucune demande. Dites à nouveau « Skyberga » et ce que vous voulez.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Autorisez Mexerica à utiliser le Microphone et la Reconnaissance vocale dans Réglages Système › Confidentialité et sécurité, puis réessayez.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Ce Mac ne comprend pas encore votre langue à lui seul. Ajoutez-la dans Réglages Système › Clavier › Dictée, ou désactivez Voix sur ce Mac pour utiliser la voix de Paramètres › Voix.',
    'Verify results': 'Vérifier les résultats',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Vérifie l’écran et l’arbre d’accessibilité après une étape approuvée avant de confirmer. Lecture seule : la vérification n’envoie jamais de clics ni de touches supplémentaires.',
    'Turning off Skyberga above disables all of them right away.':
      'Désactiver Skyberga ci-dessus les coupe toutes immédiatement.',
    'Clear drawings': 'Effacer les dessins',
    'Skyberga could not draw that on screen.': 'Skyberga n’a pas pu dessiner cela à l’écran.',
    'Screen annotations are paused in this session.':
      'Les annotations à l’écran sont en pause dans cette session.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga ne peut pas demander de mots de passe ni de codes à l’écran.',
    'Too many annotations on screen: clear them and try again.':
      'Trop d’annotations à l’écran : effacez-les et réessayez.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga ne peut pas dessiner sur une app protégée ni sur son propre panneau.',
    'Instant command not recognized locally.': 'Commande instantanée non reconnue localement.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga n’a pas répété cela. Dites ou écrivez la commande entière.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'J’ai remis le texte d’avant. Les clics, les envois et les fichiers enregistrés restent tels quels.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Je n’ai aucun texte à remettre ici. Je n’annule pas les clics, les envois ni les fichiers enregistrés. Si l’app le permet, appuyez sur ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Ce texte n’est plus tel que je l’ai laissé, je n’ai donc rien changé. Je n’annule pas les clics, les envois ni les fichiers enregistrés.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'J’ai essayé de remettre le texte d’avant, sans pouvoir le confirmer. Vérifiez l’écran : il est peut-être dans un autre champ.',
    'I put the setting back as it was.': 'J’ai remis le réglage comme il était.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'C’est fait pour l’instant. Ce Mac passe seul du clair au sombre, il peut donc changer à nouveau plus tard.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS demande si Mexerica peut contrôler System Events. Répondez vous-même, puis redemandez-moi.',
    'That setting has changed since, so I left it as it is.':
      'Ce réglage a changé depuis, je l’ai donc laissé tel quel.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'J’ai essayé de le changer, sans pouvoir le confirmer. Vérifiez sur votre Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS n’a pas laissé Mexerica changer cela. Autorisez System Events pour Mexerica dans Réglages Système › Confidentialité et sécurité › Automatisation, puis redemandez.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Cette commande instantanée n’est pas disponible sur cet appareil. Demandez normalement à Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Passez en mode Agir pour exécuter cette commande instantanée.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Les commandes instantanées ne peuvent pas agir sur une app protégée ni sur le panneau Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga n’a pas su où cliquer. Placez la souris sur le bouton ou le lien et redemandez.',
    'Which one do you mean?': 'Lequel voulez-vous ?',
    'More than one matching label was found on screen. Be more specific.':
      'Plusieurs libellés identiques apparaissent à l’écran. Soyez plus précis.',
    'That label or app was not found in the active window.':
      'Ce libellé ou cette app est introuvable dans la fenêtre active.',
    'The target changed before the click. Try the command again.':
      'La cible a changé avant le clic. Réessayez la commande.',
    'Label click cancelled.': 'Clic par libellé annulé.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'La recherche est ouverte. Saisissez le terme vous-même ; Skyberga ne l’a pas écrit.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga est en pause. Reprenez avant d’exécuter des commandes.',
    'Only plain http or https addresses without login info can be opened.':
      'Seules les adresses http ou https simples sans identifiants peuvent être ouvertes.',
    'Continuous wake word': 'Écoute continue par mot-clé',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Écoute localement le mot-clé configuré (« skyberga » par défaut) avant d’ouvrir une demande. Les phrases avant le mot-clé sont ignorées, le mode muet coupe l’écoute et l’audio n’est jamais enregistré sur disque.',
    'Paused: you spoke.': 'En pause : vous avez parlé.',
    'The previous action already happened; pending actions were cancelled.':
      'L’action précédente a déjà eu lieu ; les actions en attente ont été annulées.',
    'Voice input is unavailable right now.': 'L’entrée vocale n’est pas disponible pour le moment.',
    'On-device speech recognition is unavailable on this device.':
      'La reconnaissance vocale sur l’appareil n’est pas disponible ici.',
    'Say the wake word before giving a voice command.':
      'Prononcez le mot-clé avant de donner une commande vocale.',
    'Retry once when unconfirmed': 'Réessayer une fois sans confirmation',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Autorise au plus une nouvelle tentative d’un clic simple lorsque la vérification reçoit une preuve vide. Ne répète jamais d’autres actions ni les échecs confirmés.',
    Done: 'Terminé',
    'Could not confirm it finished — check the screen.':
      'Impossible de confirmer que c’est terminé — vérifiez l’écran.',
    'The expected change did not appear on the target window.':
      'Le changement attendu n’est pas apparu dans la fenêtre cible.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Arrêté car une boîte de dialogue inattendue ou un changement de fenêtre est apparu.',
    'Stopped because a step did not produce the expected result.':
      'Arrêté car une étape n’a pas produit le résultat attendu.',
  },
  id: {
    'I couldn’t read this screen.': 'Saya tidak dapat membaca layar ini.',
    'Corner browser': 'Peramban di sudut',
    'The corner browser is off in Skyberga settings.':
      'Peramban di sudut dinonaktifkan di pengaturan Skyberga.',
    'Skyberga Quick': 'Skyberga Cepat',
    'Enable Skyberga Quick': 'Aktifkan Skyberga Cepat',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Membuka fitur cepat lokal di bawah ini. Setiap opsi mengikuti sakelar utama, aplikasi terlindungi, serta persetujuan sekali pakai.',
    'Draw on screen': 'Anotasi di layar',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Mengizinkan Skyberga menggambar panah, kotak, kartu, dan coretan di atas jendela target. Hanya visual: tidak pernah mengeklik, mengetik, atau membuka tautan, dan aplikasi terlindungi tetap dikecualikan.',
    'Instant commands': 'Perintah instan',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Hapus gambar, jeda, hentikan, atau batalkan tanpa model. Dalam mode Bertindak, buka alamat web atau aplikasi. Perintah lain dikirim ke model AI pilihan Anda, jadi tidak hanya diproses di komputer ini.',
    'Navigation in Show me': 'Navigasi di mode Tunjukkan',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Mengizinkan navigasi ringan (gulir, tab, zoom, cari, kembali, maju, muat ulang) saat mode Tunjukkan. Klik, urungkan, dan membuka aplikasi atau alamat tetap memerlukan mode Bertindak.',
    'Answer out loud': 'Jawab dengan suara',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Saat Anda meminta dengan suara, Skyberga juga mengucapkan jawabannya dengan suara dari Mac ini. Tekan mikrofon untuk menghentikannya. Jawaban selalu muncul secara tertulis juga.',
    'Lower the sound while I talk': 'Kecilkan suara saat saya bicara',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Musik dan video menjadi lebih pelan saat Skyberga mendengarkan permintaan Anda, lalu kembali seperti semula.',
    'Words you say often': 'Kata yang sering Anda ucapkan',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Nama orang, tempat, dan proyek, dipisahkan dengan koma. Kata-kata ini membantu Mac ini menuliskannya dengan benar saat Anda bicara dan tidak pernah keluar dari Mac ini.',
    'Block Live mode': 'Blokir mode Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Akhiri sesi Skyberga Live yang aktif dan cegah sesi baru. Suara di Mac ini tetap berfungsi.',
    'Voice on this Mac': 'Suara di Mac ini',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Mikrofon di panel memahami Anda di Mac ini, dan suaranya tidak pernah keluar dari Mac. Dalam bahasa Inggris dan Portugis, perintah singkat seperti membuka situs atau app, menggulir, dan berpindah tab langsung dijalankan. Jika dimatikan, mikrofon memakai suara dari Pengaturan › Suara.',
    'Answer when I say “Skyberga”': 'Jawab saat saya mengucapkan “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Mikrofon tetap terbuka selama panel Skyberga terbuka, dan yang Anda ucapkan setelah “Skyberga” atau “Hey Berga” langsung dikirim. Saat Skyberga menjalankan langkah-langkah, dengan app dalam bahasa Inggris atau Portugis, “stop” atau “pause” saja sudah menjedanya. Selain itu dibuang di Mac ini. Suara siapa pun di dekat Mac berlaku, termasuk dari video.',
    'Say “Skyberga” and what you want.': 'Ucapkan “Skyberga” dan apa yang Anda inginkan.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Permintaan Anda lebih dari 15 detik, jadi Skyberga tidak mengirimnya. Periksa teks di kotak, lalu kirim sendiri.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga mungkin tidak mendengar semuanya, jadi tidak mengirimnya. Periksa teks di kotak, lalu kirim sendiri.',
    'To confirm, click the button or write “yes”.':
      'Untuk mengonfirmasi, klik tombolnya atau tulis “ya”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga mendengar namanya, tetapi tidak ada permintaan. Ucapkan “Skyberga” lagi dan apa yang Anda inginkan.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Izinkan Mexerica memakai Mikrofon dan Pengenalan Ucapan di Pengaturan Sistem › Privasi & Keamanan, lalu coba lagi.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Mac ini belum memahami bahasa Anda sendiri. Tambahkan di Pengaturan Sistem › Papan Ketik › Dikte, atau matikan Suara di Mac ini untuk memakai suara dari Pengaturan › Suara.',
    'Verify results': 'Verifikasi hasil',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Memeriksa layar dan pohon aksesibilitas setelah langkah yang disetujui sebelum menyatakan selesai. Hanya baca: verifikasi tidak pernah mengirim klik atau tombol tambahan.',
    'Turning off Skyberga above disables all of them right away.':
      'Mematikan Skyberga di atas langsung menonaktifkan semuanya.',
    'Clear drawings': 'Hapus coretan',
    'Skyberga could not draw that on screen.': 'Skyberga tidak dapat menggambar itu di layar.',
    'Screen annotations are paused in this session.': 'Anotasi layar dijeda pada sesi ini.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga tidak boleh meminta kata sandi atau kode di layar.',
    'Too many annotations on screen: clear them and try again.':
      'Terlalu banyak anotasi di layar: hapus lalu coba lagi.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga tidak dapat menggambar di atas aplikasi terlindungi atau panelnya sendiri.',
    'Instant command not recognized locally.': 'Perintah instan tidak dikenali secara lokal.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga tidak mengulanginya. Ucapkan atau ketik perintah lengkapnya.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Teks sebelumnya sudah saya kembalikan. Klik, kiriman, dan file yang tersimpan tetap seperti adanya.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Tidak ada teks sebelumnya yang bisa saya kembalikan di sini. Saya tidak membatalkan klik, kiriman, atau file yang tersimpan. Jika aplikasinya bisa, tekan ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Teks itu sudah tidak seperti saat saya tinggalkan, jadi saya tidak mengubah apa pun. Saya tidak membatalkan klik, kiriman, atau file yang tersimpan.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Saya mencoba mengembalikan teks sebelumnya, tetapi tidak bisa memastikannya. Periksa layar: teksnya mungkin ada di kolom lain.',
    'I put the setting back as it was.': 'Saya mengembalikan pengaturan itu seperti semula.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Selesai untuk saat ini. Mac ini berganti sendiri antara terang dan gelap, jadi bisa berubah lagi nanti.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS bertanya apakah Mexerica boleh mengontrol System Events. Jawab sendiri, lalu minta lagi.',
    'That setting has changed since, so I left it as it is.':
      'Pengaturan itu sudah berubah setelahnya, jadi saya biarkan apa adanya.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Saya mencoba mengubahnya, tetapi tidak bisa memastikannya. Periksa di Mac Anda.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS tidak mengizinkan Mexerica mengubah ini. Izinkan System Events untuk Mexerica di Pengaturan Sistem › Privasi & Keamanan › Otomatisasi, lalu minta lagi.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Perintah instan ini tidak tersedia di perangkat ini. Coba minta Skyberga seperti biasa.',
    'Switch to Act mode to run this instant command.':
      'Beralihlah ke mode Bertindak untuk menjalankan perintah instan ini.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Perintah instan tidak dapat bekerja pada aplikasi terlindungi atau panel Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga tidak tahu apa yang harus diklik. Arahkan mouse ke tombol atau tautan, lalu minta lagi.',
    'Which one do you mean?': 'Yang mana yang Anda maksud?',
    'More than one matching label was found on screen. Be more specific.':
      'Ditemukan lebih dari satu label yang cocok di layar. Mohon lebih spesifik.',
    'That label or app was not found in the active window.':
      'Label atau aplikasi itu tidak ditemukan di jendela aktif.',
    'The target changed before the click. Try the command again.':
      'Target berubah sebelum klik. Coba perintah lagi.',
    'Label click cancelled.': 'Klik label dibatalkan.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Pencarian dibuka. Ketik sendiri kata kuncinya; Skyberga tidak menuliskannya.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga sedang dijeda. Lanjutkan sebelum menjalankan perintah.',
    'Only plain http or https addresses without login info can be opened.':
      'Hanya alamat http atau https biasa tanpa info masuk yang dapat dibuka.',
    'Continuous wake word': 'Kata pemicu berkelanjutan',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Mendengarkan kata pemicu lokal yang diatur (default "skyberga") sebelum membuka permintaan. Kalimat sebelumnya dibuang, bisu menghentikan pendengaran, dan audio tidak pernah disimpan ke disk.',
    'Paused: you spoke.': 'Dijeda: Anda berbicara.',
    'The previous action already happened; pending actions were cancelled.':
      'Tindakan sebelumnya sudah terjadi; tindakan yang tertunda dibatalkan.',
    'Voice input is unavailable right now.': 'Input suara tidak tersedia saat ini.',
    'On-device speech recognition is unavailable on this device.':
      'Pengenalan suara di perangkat tidak tersedia di perangkat ini.',
    'Say the wake word before giving a voice command.':
      'Ucapkan kata pemicu sebelum memberi perintah suara.',
    'Retry once when unconfirmed': 'Coba lagi sekali jika belum terkonfirmasi',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Mengizinkan maksimal satu kali ulang untuk klik tunggal sederhana saat verifikasi mendapat bukti kosong. Tidak pernah mengulang tindakan lain atau kegagalan yang sudah pasti.',
    Done: 'Selesai',
    'Could not confirm it finished — check the screen.':
      'Tidak dapat memastikan sudah selesai — periksa layar.',
    'The expected change did not appear on the target window.':
      'Perubahan yang diharapkan tidak muncul di jendela target.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Dihentikan karena muncul dialog tak terduga atau jendela berubah ukuran.',
    'Stopped because a step did not produce the expected result.':
      'Dihentikan karena suatu langkah tidak menghasilkan efek yang diharapkan.',
  },
  ja: {
    'I couldn’t read this screen.': 'この画面を読み取れませんでした。',
    'Corner browser': '画面の隅のブラウザ',
    'The corner browser is off in Skyberga settings.':
      '画面の隅のブラウザは Skyberga の設定でオフになっています。',
    'Skyberga Quick': 'Skyberga クイック',
    'Enable Skyberga Quick': 'Skyberga クイックを有効にする',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '下のローカル高速機能を有効化します。各項目はメインスイッチ、保護対象アプリ、1回限りの承認に従います。',
    'Draw on screen': '画面に注釈を描く',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '対象ウィンドウ上に矢印・枠・カード・手描き注釈を表示します。表示専用でクリック・入力・リンク開封は行わず、保護対象アプリは除外されます。',
    'Instant commands': 'ローカル即時コマンド',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'モデルを使わずに描画の消去、一時停止、停止、キャンセルができます。実行モードではウェブアドレスやアプリを開けます。その他のコマンドは選んだAIモデルに送られるため、このコンピューター内だけでは処理されません。',
    'Navigation in Show me': 'ガイド中のナビゲーション',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'ガイドモード中でも軽いナビゲーション（スクロール、タブ、拡大縮小、検索、戻る、進む、再読み込み）を使えるようにします。クリック・元に戻す・アプリやURLを開く操作は引き続き実行モードが必要です。',
    'Answer out loud': '声で答える',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      '声で頼むと、Skyberga がこの Mac の音声で答えも読み上げます。マイクを押すと止まります。答えはいつも文字でも表示されます。',
    'Lower the sound while I talk': '話している間は音量を下げる',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Skyberga が依頼を聞いている間は音楽や動画の音量が下がり、終わるとすぐ元に戻ります。',
    'Words you say often': 'よく使う言葉',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      '人名、地名、プロジェクト名をコンマで区切って入力します。話したときにこの Mac が正しく書き取る助けになり、この Mac の外に出ることはありません。',
    'Block Live mode': 'Live モードをブロック',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Skyberga Live の実行中のセッションを終了し、新しいセッションを開始できないようにします。「この Mac での音声」は引き続き使えます。',
    'Voice on this Mac': 'この Mac での音声',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'パネルのマイクはこの Mac の中で音声を理解し、音が外に出ることはありません。英語とポルトガル語では、サイトやアプリを開く、スクロールする、タブを切り替えるなどの短いコマンドがすぐに実行されます。オフにすると、設定 › 音声 の音声を使います。',
    'Answer when I say “Skyberga”': '「Skyberga」と言ったら応答する',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Skyberga のパネルが開いている間はマイクを開いたままにし、「Skyberga」または「Hey Berga」の後に話した内容をすぐに送信します。Skyberga が手順を実行している間は、アプリの言語が英語かポルトガル語なら、「stop」または「pause」と言うだけで一時停止します。それ以外はこの Mac の中で破棄されます。Mac の近くの声なら、動画の音声でも反応します。',
    'Say “Skyberga” and what you want.': '「Skyberga」に続けて、してほしいことを話してください。',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'お願いが15秒を超えたため、Skybergaは送信しませんでした。入力欄の文章を確認して、ご自分で送信してください。',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      '最後まで聞き取れなかった可能性があるため、Skybergaは送信しませんでした。入力欄の文章を確認して、ご自分で送信してください。',
    'To confirm, click the button or write “yes”.':
      '確認するには、ボタンをクリックするか「はい」と入力してください。',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      '名前は聞こえましたが、お願いは聞こえませんでした。もう一度「Skyberga」に続けて、してほしいことを話してください。',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'システム設定 › プライバシーとセキュリティで、Mexerica にマイクと音声認識の使用を許可してから、もう一度試してください。',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'この Mac はまだ単独ではお使いの言語を理解できません。システム設定 › キーボード › 音声入力で追加するか、「この Mac での音声」をオフにして 設定 › 音声 の音声を使ってください。',
    'Verify results': '結果を検証する',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '承認された操作の後に画面とアクセシビリティツリーを確認してから完了を報告します。読み取り専用で、追加のクリックやキー入力は行いません。',
    'Turning off Skyberga above disables all of them right away.':
      '上の Skyberga をオフにするとすべて即座に無効になります。',
    'Clear drawings': '注釈を消す',
    'Skyberga could not draw that on screen.': 'Skyberga は画面に注釈を描けませんでした。',
    'Screen annotations are paused in this session.':
      'このセッションでは画面の注釈が一時停止中です。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga は画面上でパスワードや確認コードを求めることはできません。',
    'Too many annotations on screen: clear them and try again.':
      '画面の注釈が多すぎます。消去してからもう一度お試しください。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga は保護対象アプリや自身のパネル上には描画できません。',
    'Instant command not recognized locally.': 'ローカル即時コマンドとして認識されませんでした。',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga は繰り返しませんでした。コマンド全体を話すか入力してください。',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      '前のテキストに戻しました。クリック、送信、保存したファイルは元に戻りません。',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'ここで戻せる前のテキストはありません。クリック、送信、保存したファイルは取り消せません。アプリが対応していれば、⌘Z を押してください。',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'テキストが私が書いたときから変わっているため、何も変更しませんでした。クリック、送信、保存したファイルは取り消せません。',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      '前のテキストに戻そうとしましたが、確認できませんでした。画面を確認してください。別の入力欄に入っているかもしれません。',
    'I put the setting back as it was.': '設定を元に戻しました。',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'いったん変更しました。この Mac はライトとダークを自動で切り替えるため、あとでまた変わることがあります。',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS が、Mexerica に System Events の制御を許可するか確認しています。ご自身で答えてから、もう一度頼んでください。',
    'That setting has changed since, so I left it as it is.':
      'その設定はあとで変わっていたため、そのままにしました。',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      '変更しようとしましたが、確認できませんでした。Mac で確認してください。',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS が Mexerica による変更を許可しませんでした。システム設定 › プライバシーとセキュリティ › オートメーションで、Mexerica に System Events を許可してから、もう一度頼んでください。',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'この即時コマンドはこのデバイスでは利用できません。通常どおり Skyberga に依頼してください。',
    'Switch to Act mode to run this instant command.':
      'この即時コマンドを実行するには実行モードに切り替えてください。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '保護対象アプリや Skyberga のパネル上では即時コマンドを実行できません。',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga はどれをクリックするか分かりませんでした。ボタンやリンクにマウスを重ねて、もう一度頼んでください。',
    'Which one do you mean?': 'どれのことですか？',
    'More than one matching label was found on screen. Be more specific.':
      '一致するラベルが画面上に複数見つかりました。より具体的に指定してください。',
    'That label or app was not found in the active window.':
      'アクティブなウィンドウでそのラベルまたはアプリが見つかりませんでした。',
    'The target changed before the click. Try the command again.':
      'クリック前に対象が変化しました。コマンドをもう一度試してください。',
    'Label click cancelled.': 'ラベルクリックをキャンセルしました。',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '検索を開きました。検索語はご自身で入力してください。Skyberga は入力していません。',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga は一時停止中です。再開してからコマンドを実行してください。',
    'Only plain http or https addresses without login info can be opened.':
      '認証情報を含まない通常の http または https アドレスのみ開けます。',
    'Continuous wake word': 'ウェイクワード常時待機',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '設定したウェイクワード（既定「skyberga」）をローカルで検出してから要求を開きます。それ以前の発話は破棄され、ミュートで待機を停止し、音声はディスクに保存されません。',
    'Paused: you spoke.': '一時停止しました：発話を検出しました。',
    'The previous action already happened; pending actions were cancelled.':
      '前の操作はすでに実行されました。保留中の操作をキャンセルしました。',
    'Voice input is unavailable right now.': '現在、音声入力を利用できません。',
    'On-device speech recognition is unavailable on this device.':
      'このデバイスではオンデバイス音声認識を利用できません。',
    'Say the wake word before giving a voice command.':
      '音声コマンドの前にウェイクワードを話してください。',
    'Retry once when unconfirmed': '未確認時に1回だけ再試行',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '検証で証拠が空だった場合に限り、単純な単一クリックを最大1回だけ再試行します。他の操作や確定した失敗は再試行しません。',
    Done: '完了',
    'Could not confirm it finished — check the screen.':
      '完了を確認できませんでした — 画面を確認してください。',
    'The expected change did not appear on the target window.':
      '対象ウィンドウに期待された変化が現れませんでした。',
    'Stopped because an unexpected dialog or window change appeared.':
      '予期しないダイアログまたはウィンドウの変化を検出したため停止しました。',
    'Stopped because a step did not produce the expected result.':
      '手順で期待された結果が得られなかったため停止しました。',
  },
  ko: {
    'I couldn’t read this screen.': '이 화면을 읽을 수 없었어요.',
    'Corner browser': '화면 모서리 브라우저',
    'The corner browser is off in Skyberga settings.':
      'Skyberga 설정에서 화면 모서리 브라우저가 꺼져 있습니다.',
    'Skyberga Quick': 'Skyberga 빠른 모드',
    'Enable Skyberga Quick': 'Skyberga 빠른 모드 켜기',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '아래의 로컬 빠른 기능을 켭니다. 모든 옵션은 메인 스위치, 보호된 앱, 1회성 승인을 따릅니다.',
    'Draw on screen': '화면에 주석 그리기',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '대상 창 위에 화살표, 상자, 카드, 잉크를 그립니다. 시각 전용이며 클릭·입력·링크 열기를 하지 않고 보호된 앱은 제외됩니다.',
    'Instant commands': '즉시 로컬 명령',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '모델 없이 그림을 지우거나 일시 정지, 중지, 취소할 수 있습니다. 실행 모드에서는 웹 주소나 앱을 열 수 있습니다. 그 밖의 명령은 선택한 AI 모델로 전송되므로 이 컴퓨터 안에서만 처리되지 않습니다.',
    'Navigation in Show me': '안내 모드에서 탐색 허용',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '안내 모드에서도 가벼운 탐색 명령(스크롤, 탭, 확대/축소, 찾기, 뒤로, 앞으로, 새로고침)을 실행할 수 있습니다. 클릭, 실행 취소, 앱·주소 열기는 여전히 실행 모드가 필요합니다.',
    'Answer out loud': '소리 내어 답하기',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      '음성으로 요청하면 Skyberga가 이 Mac의 음성으로 답을 말해 줍니다. 마이크를 누르면 멈춥니다. 답은 항상 글로도 표시됩니다.',
    'Lower the sound while I talk': '내가 말하는 동안 소리 줄이기',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Skyberga가 요청을 듣는 동안 음악과 동영상 소리가 작아지고, 끝나면 바로 돌아옵니다.',
    'Words you say often': '자주 말하는 단어',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      '사람, 장소, 프로젝트 이름을 쉼표로 구분해 입력하세요. 말할 때 이 Mac이 올바르게 받아쓰도록 돕고, 이 Mac 밖으로 나가지 않습니다.',
    'Block Live mode': 'Live 모드 차단',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      '진행 중인 Skyberga Live 세션을 종료하고 새 세션을 차단합니다. 이 Mac에서 음성 사용은 계속 작동합니다.',
    'Voice on this Mac': '이 Mac에서 음성 사용',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      '패널의 마이크가 이 Mac 안에서 말을 알아듣고, 소리는 밖으로 나가지 않습니다. 영어와 포르투갈어로는 사이트나 앱 열기, 스크롤, 탭 전환 같은 짧은 명령이 바로 실행됩니다. 끄면 설정 › 음성의 음성을 사용합니다.',
    'Answer when I say “Skyberga”': '“Skyberga”라고 말하면 응답',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Skyberga 패널이 열려 있는 동안 마이크를 켜 두고, “Skyberga” 또는 “Hey Berga” 다음에 한 말을 바로 보냅니다. Skyberga가 단계를 실행하는 동안 앱 언어가 영어나 포르투갈어이면 “stop” 또는 “pause”라고만 말해도 일시중지됩니다. 나머지는 이 Mac에서 버려집니다. Mac 근처의 목소리라면 동영상 소리에도 반응합니다.',
    'Say “Skyberga” and what you want.': '“Skyberga”라고 말한 다음 원하는 것을 말하세요.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      '요청이 15초를 넘어서 Skyberga가 보내지 않았습니다. 입력란의 글을 확인하고 직접 보내세요.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga가 끝까지 듣지 못했을 수 있어 보내지 않았습니다. 입력란의 글을 확인하고 직접 보내세요.',
    'To confirm, click the button or write “yes”.':
      '확인하려면 버튼을 클릭하거나 “네”라고 입력하세요.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga가 이름은 들었지만 요청은 듣지 못했습니다. “Skyberga”라고 다시 말한 다음 원하는 것을 말하세요.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      '시스템 설정 › 개인정보 보호 및 보안에서 Mexerica의 마이크와 음성 인식 사용을 허용한 다음 다시 시도하세요.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      '이 Mac은 아직 자체적으로 사용자의 언어를 알아듣지 못합니다. 시스템 설정 › 키보드 › 받아쓰기에서 추가하거나, 이 Mac에서 음성 사용을 끄고 설정 › 음성의 음성을 사용하세요.',
    'Verify results': '결과 확인',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '승인된 단계 후 화면과 손쉬운 사용 트리를 확인한 뒤 완료를 알립니다. 읽기 전용이며 추가 클릭이나 키 입력을 보내지 않습니다.',
    'Turning off Skyberga above disables all of them right away.':
      '위에서 Skyberga를 끄면 모두 즉시 비활성화됩니다.',
    'Clear drawings': '주석 지우기',
    'Skyberga could not draw that on screen.': 'Skyberga가 화면에 주석을 그리지 못했습니다.',
    'Screen annotations are paused in this session.':
      '이 세션에서 화면 주석이 일시 중지되었습니다.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga는 화면에서 비밀번호나 인증 코드를 요청할 수 없습니다.',
    'Too many annotations on screen: clear them and try again.':
      '화면에 주석이 너무 많습니다. 지운 뒤 다시 시도하세요.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga는 보호된 앱이나 자체 패널 위에는 그릴 수 없습니다.',
    'Instant command not recognized locally.': '로컬 즉시 명령으로 인식되지 않았습니다.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga가 반복하지 않았습니다. 명령 전체를 말하거나 입력하세요.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      '이전 텍스트로 되돌렸습니다. 클릭, 전송, 저장된 파일은 그대로입니다.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      '여기에는 되돌릴 이전 텍스트가 없습니다. 클릭, 전송, 저장된 파일은 취소하지 않습니다. 앱에서 지원하면 ⌘Z를 누르세요.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      '텍스트가 제가 남겨 둔 상태와 달라서 아무것도 바꾸지 않았습니다. 클릭, 전송, 저장된 파일은 취소하지 않습니다.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      '이전 텍스트로 되돌리려 했지만 확인하지 못했습니다. 화면을 확인하세요. 다른 입력란에 들어갔을 수 있습니다.',
    'I put the setting back as it was.': '설정을 원래대로 되돌렸습니다.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      '지금은 바꿨습니다. 이 Mac은 라이트와 다크를 자동으로 오가므로 나중에 다시 바뀔 수 있습니다.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS가 Mexerica의 System Events 제어를 허용할지 묻고 있습니다. 직접 답한 다음 다시 요청하세요.',
    'That setting has changed since, so I left it as it is.':
      '그 뒤에 설정이 바뀌어서 그대로 두었습니다.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      '바꾸려고 했지만 확인하지 못했습니다. Mac에서 확인하세요.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS가 Mexerica의 변경을 허용하지 않았습니다. 시스템 설정 › 개인정보 보호 및 보안 › 자동화에서 Mexerica의 System Events를 허용한 다음 다시 요청하세요.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '이 즉시 명령은 이 기기에서 사용할 수 없습니다. 평소처럼 Skyberga에게 요청하세요.',
    'Switch to Act mode to run this instant command.':
      '이 즉시 명령을 실행하려면 실행 모드로 전환하세요.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '보호된 앱이나 Skyberga 패널에서는 즉시 명령을 실행할 수 없습니다.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga가 무엇을 클릭할지 알 수 없었습니다. 버튼이나 링크 위에 마우스를 올리고 다시 요청하세요.',
    'Which one do you mean?': '어느 것을 말씀하시나요?',
    'More than one matching label was found on screen. Be more specific.':
      '화면에서 일치하는 라벨이 두 개 이상 발견되었습니다. 더 구체적으로 말해 주세요.',
    'That label or app was not found in the active window.':
      '활성 창에서 해당 라벨 또는 앱을 찾을 수 없습니다.',
    'The target changed before the click. Try the command again.':
      '클릭 전에 대상이 바뀌었습니다. 명령을 다시 시도하세요.',
    'Label click cancelled.': '라벨 클릭이 취소되었습니다.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '찾기를 열었습니다. 검색어는 직접 입력하세요. Skyberga가 입력하지 않았습니다.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga가 일시 중지되었습니다. 재개한 뒤 명령을 실행하세요.',
    'Only plain http or https addresses without login info can be opened.':
      '로그인 정보가 없는 일반 http 또는 https 주소만 열 수 있습니다.',
    'Continuous wake word': '호출어 상시 대기',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '요청을 열기 전에 설정된 호출어(기본값 "skyberga")를 로컬에서 대기합니다. 호출어 이전 발화는 폐기되며, 음소거 시 대기가 중지되고 오디오는 디스크에 저장되지 않습니다.',
    'Paused: you spoke.': '일시 중지됨: 사용자가 말했습니다.',
    'The previous action already happened; pending actions were cancelled.':
      '이전 동작은 이미 실행되었습니다. 대기 중인 동작을 취소했습니다.',
    'Voice input is unavailable right now.': '지금은 음성 입력을 사용할 수 없습니다.',
    'On-device speech recognition is unavailable on this device.':
      '이 기기에서는 온디바이스 음성 인식을 사용할 수 없습니다.',
    'Say the wake word before giving a voice command.': '음성 명령 전에 호출어를 말해 주세요.',
    'Retry once when unconfirmed': '미확인 시 1회 재시도',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '검증에서 증거가 비어 있을 때만 단순 단일 클릭을 최대 1회 재시도합니다. 다른 작업이나 확인된 실패는 재시도하지 않습니다.',
    Done: '완료',
    'Could not confirm it finished — check the screen.':
      '완료 여부를 확인할 수 없습니다 — 화면을 확인해 주세요.',
    'The expected change did not appear on the target window.':
      '대상 창에 예상한 변화가 나타나지 않았습니다.',
    'Stopped because an unexpected dialog or window change appeared.':
      '예기치 않은 대화 상자나 창 변경이 감지되어 중지했습니다.',
    'Stopped because a step did not produce the expected result.':
      '단계에서 예상한 결과가 나타나지 않아 중지했습니다.',
  },
  th: {
    'I couldn’t read this screen.': 'ฉันอ่านหน้าจอนี้ไม่ได้',
    'Corner browser': 'เบราว์เซอร์ที่มุมจอ',
    'The corner browser is off in Skyberga settings.':
      'เบราว์เซอร์ที่มุมจอปิดอยู่ในการตั้งค่าของ Skyberga',
    'Skyberga Quick': 'Skyberga แบบเร็ว',
    'Enable Skyberga Quick': 'เปิดใช้งาน Skyberga แบบเร็ว',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'เปิดใช้ฟีเจอร์ความเร็วในเครื่องด้านล่าง ทุกตัวเลือกปฏิบัติตามสวิตช์หลัก แอปที่ปกป้อง และการอนุมัติแบบใช้ครั้งเดียว',
    'Draw on screen': 'วาดคำอธิบายบนหน้าจอ',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'ให้ Skyberga วาดลูกศร กล่อง การ์ด และเส้นหมึกบนหน้าต่างเป้าหมาย แสดงผลเท่านั้น ไม่คลิก ไม่พิมพ์ ไม่เปิดลิงก์ และไม่แตะแอปที่ปกป้อง',
    'Instant commands': 'คำสั่งทันทีในเครื่อง',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'ล้างภาพวาด พัก หยุด หรือยกเลิกได้โดยไม่ใช้โมเดล ในโหมดลงมือทำ เปิดที่อยู่เว็บหรือแอปได้ คำสั่งอื่นจะส่งไปยังโมเดล AI ที่คุณเลือก จึงไม่ได้ประมวลผลเฉพาะในคอมพิวเตอร์เครื่องนี้',
    'Navigation in Show me': 'นำทางในโหมดแสดงให้ดู',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'อนุญาตคำสั่งนำทางเบาๆ (เลื่อน แท็บ ซูม ค้นหา ย้อนกลับ ไปข้างหน้า โหลดใหม่) ในโหมดแสดงให้ดู การคลิก ย้อนกลับการแก้ไข และเปิดแอปหรือที่อยู่ยังต้องใช้โหมดลงมือทำ',
    'Answer out loud': 'ตอบด้วยเสียง',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'เมื่อคุณขอด้วยเสียง Skyberga จะพูดคำตอบด้วยเสียงของ Mac เครื่องนี้ด้วย กดไมโครโฟนเพื่อหยุด คำตอบจะแสดงเป็นข้อความเสมอด้วย',
    'Lower the sound while I talk': 'ลดเสียงขณะที่ฉันพูด',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'เพลงและวิดีโอจะเบาลงขณะที่ Skyberga ฟังคำขอของคุณ แล้วกลับมาดังเท่าเดิมทันทีหลังจากนั้น',
    'Words you say often': 'คำที่คุณพูดบ่อย',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'ชื่อคน สถานที่ และโปรเจกต์ คั่นด้วยเครื่องหมายจุลภาค ช่วยให้ Mac เครื่องนี้เขียนได้ถูกต้องเมื่อคุณพูด และจะไม่ออกจากเครื่องนี้',
    'Block Live mode': 'บล็อกโหมด Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'จบเซสชัน Skyberga Live ที่กำลังทำงานและป้องกันการเริ่มเซสชันใหม่ เสียงบน Mac เครื่องนี้ยังใช้งานได้',
    'Voice on this Mac': 'เสียงบน Mac เครื่องนี้',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'ไมโครโฟนในแผงเข้าใจคำพูดของคุณบน Mac เครื่องนี้ และเสียงไม่ออกจากเครื่อง ในภาษาอังกฤษและโปรตุเกส คำสั่งสั้นๆ เช่น เปิดเว็บไซต์หรือแอป เลื่อนหน้า และสลับแท็บ จะทำงานทันที เมื่อปิด จะใช้เสียงจากการตั้งค่า › เสียง',
    'Answer when I say “Skyberga”': 'ตอบเมื่อฉันพูดว่า “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'เปิดไมโครโฟนไว้ตลอดเวลาที่แผง Skyberga เปิดอยู่ และส่งสิ่งที่คุณพูดหลังคำว่า “Skyberga” หรือ “Hey Berga” ทันที ขณะที่ Skyberga กำลังทำตามขั้นตอน และแอปเป็นภาษาอังกฤษหรือโปรตุเกส แค่พูดว่า “stop” หรือ “pause” ก็หยุดชั่วคราวได้ ส่วนที่เหลือจะถูกทิ้งบน Mac เครื่องนี้ เสียงใดก็ตามที่อยู่ใกล้ Mac ใช้ได้ แม้แต่เสียงจากวิดีโอ',
    'Say “Skyberga” and what you want.': 'พูดว่า “Skyberga” แล้วบอกสิ่งที่คุณต้องการ',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'คำขอของคุณยาวเกิน 15 วินาที Skyberga จึงไม่ได้ส่ง ตรวจข้อความในช่องแล้วส่งด้วยตัวเอง',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga อาจได้ยินไม่ครบ จึงไม่ได้ส่ง ตรวจข้อความในช่องแล้วส่งด้วยตัวเอง',
    'To confirm, click the button or write “yes”.': 'หากต้องการยืนยัน ให้คลิกปุ่มหรือพิมพ์ “ใช่”',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga ได้ยินชื่อ แต่ไม่ได้ยินคำขอ พูดว่า “Skyberga” อีกครั้งแล้วบอกสิ่งที่คุณต้องการ',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'อนุญาตให้ Mexerica ใช้ไมโครโฟนและการจำคำพูดในการตั้งค่าระบบ › ความเป็นส่วนตัวและความปลอดภัย แล้วลองอีกครั้ง',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Mac เครื่องนี้ยังไม่เข้าใจภาษาของคุณด้วยตัวเอง เพิ่มภาษาในการตั้งค่าระบบ › แป้นพิมพ์ › การป้อนตามคำบอก หรือปิดเสียงบน Mac เครื่องนี้เพื่อใช้เสียงจากการตั้งค่า › เสียง',
    'Verify results': 'ตรวจสอบผลลัพธ์',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'ตรวจสอบหน้าจอและโครงสร้างการช่วยการเข้าถึงหลังขั้นตอนที่อนุมัติก่อนแจ้งว่าเสร็จสิ้น อ่านอย่างเดียว ไม่ส่งการคลิกหรือการกดปุ่มเพิ่ม',
    'Turning off Skyberga above disables all of them right away.':
      'การปิด Skyberga ด้านบนจะปิดทั้งหมดทันที',
    'Clear drawings': 'ล้างคำอธิบาย',
    'Skyberga could not draw that on screen.': 'Skyberga ไม่สามารถวาดบนหน้าจอได้',
    'Screen annotations are paused in this session.': 'คำอธิบายบนหน้าจอถูกหยุดชั่วคราวในเซสชันนี้',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga ไม่สามารถขอรหัสผ่านหรือรหัสยืนยันบนหน้าจอได้',
    'Too many annotations on screen: clear them and try again.':
      'คำอธิบายบนหน้าจอมากเกินไป โปรดล้างแล้วลองใหม่',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga ไม่สามารถวาดทับแอปที่ปกป้องหรือแผงของตัวเองได้',
    'Instant command not recognized locally.': 'ไม่รู้จักคำสั่งทันทีนี้ในเครื่อง',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga ไม่ได้ทำซ้ำ พูดหรือพิมพ์คำสั่งทั้งหมด',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'คืนข้อความเดิมให้แล้ว การคลิก การส่ง และไฟล์ที่บันทึกแล้วยังคงเหมือนเดิม',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'ไม่มีข้อความเดิมให้คืนที่นี่ การคลิก การส่ง และไฟล์ที่บันทึกแล้วเลิกทำไม่ได้ หากแอปรองรับ ให้กด ⌘Z',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'ข้อความนี้ไม่เหมือนตอนที่เขียนไว้แล้ว จึงไม่ได้เปลี่ยนอะไร การคลิก การส่ง และไฟล์ที่บันทึกแล้วเลิกทำไม่ได้',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'พยายามคืนข้อความเดิมแล้ว แต่ยืนยันไม่ได้ โปรดดูที่หน้าจอ ข้อความอาจอยู่ในช่องอื่น',
    'I put the setting back as it was.': 'คืนการตั้งค่ากลับเป็นเหมือนเดิมแล้ว',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'เปลี่ยนให้แล้วในตอนนี้ Mac เครื่องนี้สลับสว่างกับมืดเอง จึงอาจเปลี่ยนอีกในภายหลัง',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS กำลังถามว่าจะให้ Mexerica ควบคุม System Events ได้หรือไม่ โปรดตอบเอง แล้วขออีกครั้ง',
    'That setting has changed since, so I left it as it is.':
      'การตั้งค่านี้เปลี่ยนไปหลังจากนั้น จึงปล่อยไว้ตามเดิม',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'พยายามเปลี่ยนแล้ว แต่ยืนยันไม่ได้ โปรดตรวจสอบบน Mac ของคุณ',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS ไม่อนุญาตให้ Mexerica เปลี่ยนสิ่งนี้ อนุญาต System Events ให้ Mexerica ในการตั้งค่าระบบ › ความเป็นส่วนตัวและความปลอดภัย › การทำงานอัตโนมัติ แล้วขออีกครั้ง',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'คำสั่งทันทีนี้ไม่พร้อมใช้งานบนอุปกรณ์นี้ ลองสั่ง Skyberga ตามปกติ',
    'Switch to Act mode to run this instant command.': 'สลับไปที่โหมดลงมือทำเพื่อใช้คำสั่งทันทีนี้',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'คำสั่งทันทีไม่สามารถทำงานบนแอปที่ปกป้องหรือแผงของ Skyberga ได้',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga ไม่รู้ว่าต้องคลิกอะไร วางเมาส์บนปุ่มหรือลิงก์แล้วขออีกครั้ง',
    'Which one do you mean?': 'คุณหมายถึงอันไหน',
    'More than one matching label was found on screen. Be more specific.':
      'พบป้ายชื่อที่ตรงกันมากกว่าหนึ่งแห่งบนหน้าจอ โปรดระบุให้ชัดเจนขึ้น',
    'That label or app was not found in the active window.':
      'ไม่พบป้ายชื่อหรือแอปนั้นในหน้าต่างที่ใช้งานอยู่',
    'The target changed before the click. Try the command again.':
      'เป้าหมายเปลี่ยนไปก่อนคลิก ลองสั่งใหม่อีกครั้ง',
    'Label click cancelled.': 'ยกเลิกการคลิกตามป้ายชื่อแล้ว',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'เปิดการค้นหาแล้ว โปรดพิมพ์คำค้นเอง Skyberga ไม่ได้พิมพ์ให้',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga ถูกหยุดชั่วคราว โปรดทำต่อก่อนรันคำสั่ง',
    'Only plain http or https addresses without login info can be opened.':
      'เปิดได้เฉพาะที่อยู่ http หรือ https ธรรมดาที่ไม่มีข้อมูลล็อกอินเท่านั้น',
    'Continuous wake word': 'ฟังคำปลุกต่อเนื่อง',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'ฟังคำปลุกที่ตั้งค่าไว้ในเครื่อง (ค่าเริ่มต้น "skyberga") ก่อนเปิดคำขอ ข้อความก่อนคำปลุกจะถูกทิ้ง ปิดเสียงจะหยุดฟัง และไม่บันทึกเสียงลงดิสก์',
    'Paused: you spoke.': 'หยุดชั่วคราว: คุณพูดแทรก',
    'The previous action already happened; pending actions were cancelled.':
      'การทำงานก่อนหน้าเกิดขึ้นแล้ว ยกเลิกรายการที่รอดำเนินการทั้งหมดแล้ว',
    'Voice input is unavailable right now.': 'ไม่พร้อมรับเสียงในขณะนี้',
    'On-device speech recognition is unavailable on this device.':
      'การรู้จำเสียงบนอุปกรณ์ไม่พร้อมใช้งานบนเครื่องนี้',
    'Say the wake word before giving a voice command.': 'พูดคำปลุกก่อนสั่งงานด้วยเสียง',
    'Retry once when unconfirmed': 'ลองอีกครั้งหนึ่งครั้งเมื่อยังไม่ยืนยัน',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'อนุญาตให้ลองคลิกเดี่ยวแบบง่ายซ้ำได้สูงสุดหนึ่งครั้งเมื่อการตรวจสอบไม่ได้รับหลักฐาน จะไม่ลองซ้ำกับการกระทำอื่นหรือความล้มเหลวที่ยืนยันแล้ว',
    Done: 'เสร็จสิ้น',
    'Could not confirm it finished — check the screen.':
      'ไม่สามารถยืนยันได้ว่าเสร็จสิ้น — โปรดตรวจสอบหน้าจอ',
    'The expected change did not appear on the target window.':
      'การเปลี่ยนแปลงที่คาดไว้ไม่ปรากฏบนหน้าต่างเป้าหมาย',
    'Stopped because an unexpected dialog or window change appeared.':
      'หยุดการทำงานเนื่องจากมีหน้าต่างโต้ตอบที่ไม่คาดคิดหรือขนาดหน้าต่างเปลี่ยนไป',
    'Stopped because a step did not produce the expected result.':
      'หยุดการทำงานเนื่องจากขั้นตอนหนึ่งไม่เกิดผลลัพธ์ตามที่คาดไว้',
  },
  'zh-CN': {
    'I couldn’t read this screen.': '我无法读取此屏幕。',
    'Corner browser': '角落浏览器',
    'The corner browser is off in Skyberga settings.': '角落浏览器已在 Skyberga 设置中关闭。',
    'Skyberga Quick': 'Skyberga 快捷模式',
    'Enable Skyberga Quick': '启用 Skyberga 快捷模式',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '开启下方的本地快捷功能。每项始终遵循总开关、受保护应用和单次批准规则。',
    'Draw on screen': '屏幕标注',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允许 Skyberga 在目标窗口上绘制箭头、方框、卡片和笔迹。仅用于视觉展示，绝不点击、输入或打开链接，受保护应用保持排除。',
    'Instant commands': '本地即时指令',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '无需模型即可清除绘图、暂停、停止或取消。在执行模式下可打开网页地址或应用。其他指令会发送到你选择的 AI 模型，因此不只在这台电脑上处理。',
    'Navigation in Show me': '指引模式下允许导航',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '允许在指引模式下执行轻量导航指令（滚动、标签页、缩放、查找、后退、前进和刷新）。点击、撤销以及打开应用或网址仍需执行模式。',
    'Answer out loud': '语音回答',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      '当你用语音提出请求时，Skyberga 也会用这台 Mac 的语音说出回答。按麦克风即可打断。回答始终也会以文字显示。',
    'Lower the sound while I talk': '我说话时调低声音',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Skyberga 听你的请求时，音乐和视频的声音会变小，听完马上恢复。',
    'Words you say often': '你常说的词',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      '人名、地名和项目名，用逗号分隔。它们能帮助这台 Mac 在你说话时写对这些词，而且绝不会离开这台 Mac。',
    'Block Live mode': '阻止 Live 模式',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      '结束正在运行的 Skyberga Live 会话并阻止新会话。“在这台 Mac 上使用语音”仍可使用。',
    'Voice on this Mac': '在这台 Mac 上使用语音',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      '面板里的麦克风在这台 Mac 上听懂你说的话，声音不会离开它。使用英语和葡萄牙语时，打开网站或应用、滚动、切换标签页等简短命令会立即执行。关闭后，使用“设置 › 语音”中的语音。',
    'Answer when I say “Skyberga”': '我说“Skyberga”时回应',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Skyberga 面板打开时麦克风保持开启，你在“Skyberga”或“Hey Berga”之后说的话会立即发送。Skyberga 正在执行步骤时，如果应用语言为英语或葡萄牙语，只说“stop”或“pause”就能让它暂停。其他内容会在这台 Mac 上丢弃。Mac 附近的任何声音都算，包括视频里的声音。',
    'Say “Skyberga” and what you want.': '说“Skyberga”，再说你想做什么。',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      '你的请求超过了 15 秒，所以 Skyberga 没有发送。请检查输入框中的文字，然后自己发送。',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga 可能没有听全，所以没有发送。请检查输入框中的文字，然后自己发送。',
    'To confirm, click the button or write “yes”.': '要确认，请点击按钮或输入“是”。',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga 听到了名字，但没有听到请求。请再说一次“Skyberga”，再说你想做什么。',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      '请在“系统设置”›“隐私与安全性”中允许 Mexerica 使用麦克风和语音识别，然后重试。',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      '这台 Mac 还不能独立听懂你的语言。请在“系统设置”›“键盘”›“听写”中添加，或关闭“在这台 Mac 上使用语音”，改用“设置 › 语音”中的语音。',
    'Verify results': '结果校验',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '在批准的步骤执行后检查屏幕和辅助功能树再报告完成。只读检查，绝不会发送额外点击或按键。',
    'Turning off Skyberga above disables all of them right away.':
      '关闭上方的 Skyberga 会立即停用全部选项。',
    'Clear drawings': '清除标注',
    'Skyberga could not draw that on screen.': 'Skyberga 无法在屏幕上绘制该标注。',
    'Screen annotations are paused in this session.': '此会话中的屏幕标注已暂停。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga 不能在屏幕上要求输入密码或验证码。',
    'Too many annotations on screen: clear them and try again.':
      '屏幕上的标注过多：请先清除再重试。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga 不能在受保护的应用或其自身面板上绘制。',
    'Instant command not recognized locally.': '本地未识别该即时指令。',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga 没有重复该操作。请说出或输入完整的指令。',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      '已恢复之前的文字。点击、发送和已保存的文件保持不变。',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      '这里没有可以恢复的文字。我不会撤销点击、发送或已保存的文件。如果应用支持，请按 ⌘Z。',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      '这段文字已经和我写完时不一样了，所以我没有做任何更改。我不会撤销点击、发送或已保存的文件。',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      '我尝试恢复之前的文字，但无法确认。请查看屏幕，它可能在另一个输入框中。',
    'I put the setting back as it was.': '已将设置恢复原样。',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      '目前已更改。这台 Mac 会自动切换浅色和深色，之后可能会再次变化。',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS 正在询问是否允许 Mexerica 控制 System Events。请您自己回答，然后再说一次。',
    'That setting has changed since, so I left it as it is.':
      '该设置之后又有变化，所以我没有动它。',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      '我尝试更改，但无法确认。请在 Mac 上查看。',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS 不允许 Mexerica 更改此项。请在“系统设置”›“隐私与安全性”›“自动化”中允许 Mexerica 使用 System Events，然后再说一次。',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '此设备暂不支持该即时指令。请像平时一样向 Skyberga 提问。',
    'Switch to Act mode to run this instant command.': '请切换到执行模式后再运行该即时指令。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '即时指令无法作用于受保护的应用或 Skyberga 自身面板。',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga 不确定要点击什么。请把鼠标放在按钮或链接上，然后再说一次。',
    'Which one do you mean?': '你指的是哪一个？',
    'More than one matching label was found on screen. Be more specific.':
      '屏幕上找到多个匹配的标签，请说得更具体一些。',
    'That label or app was not found in the active window.': '在当前窗口未找到该标签或应用。',
    'The target changed before the click. Try the command again.':
      '点击前目标已发生变化，请重新发出指令。',
    'Label click cancelled.': '已取消标签点击。',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '已打开查找。请自行输入搜索词，Skyberga 没有替你输入。',
    'Skyberga is paused. Resume before running commands.': 'Skyberga 已暂停，请先恢复再运行指令。',
    'Only plain http or https addresses without login info can be opened.':
      '仅支持打开不含账号密码的普通 http 或 https 网址。',
    'Continuous wake word': '唤醒词持续监听',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '在发起请求前于本地监听已配置的唤醒词（默认“skyberga”）。唤醒词之前的话语会被丢弃，静音即停止监听，且音频绝不写入磁盘。',
    'Paused: you spoke.': '已暂停：检测到您正在说话。',
    'The previous action already happened; pending actions were cancelled.':
      '上一步操作已经执行；已取消尚未执行的待办操作。',
    'Voice input is unavailable right now.': '当前无法使用语音输入。',
    'On-device speech recognition is unavailable on this device.':
      '此设备暂不支持本地端侧语音识别。',
    'Say the wake word before giving a voice command.': '发出语音指令前请先说出唤醒词。',
    'Retry once when unconfirmed': '未确认时重试一次',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '仅在校验未获取到任何证据时，允许对简单单击最多重试一次。绝不重试其他操作或已确认的失败。',
    Done: '已完成',
    'Could not confirm it finished — check the screen.': '无法确认是否已完成 — 请查看屏幕。',
    'The expected change did not appear on the target window.': '目标窗口未出现预期的变化。',
    'Stopped because an unexpected dialog or window change appeared.':
      '检测到意外弹窗或窗口变化，已停止。',
    'Stopped because a step did not produce the expected result.':
      '某一步骤未产生预期结果，已停止。',
  },
  'zh-TW': {
    'I couldn’t read this screen.': '我無法讀取此螢幕。',
    'Corner browser': '角落瀏覽器',
    'The corner browser is off in Skyberga settings.': '角落瀏覽器已在 Skyberga 設定中關閉。',
    'Skyberga Quick': 'Skyberga 快速模式',
    'Enable Skyberga Quick': '啟用 Skyberga 快速模式',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '開啟下方的本機快速功能。每項一律遵守總開關、受保護應用程式與單次核准規則。',
    'Draw on screen': '螢幕標註',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允許 Skyberga 在目標視窗上繪製箭頭、方框、卡片與筆跡。僅供視覺顯示，絕不點擊、輸入或開啟連結，受保護應用程式維持排除。',
    'Instant commands': '本機即時指令',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '無需模型即可清除繪圖、暫停、停止或取消。在執行模式下可開啟網頁地址或應用程式。其他指令會傳送到你選擇的 AI 模型，因此不只在這台電腦上處理。',
    'Navigation in Show me': '引導模式下允許導覽',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '允許在引導模式下執行輕量導覽指令（捲動、分頁、縮放、尋找、上一頁、下一頁與重新整理）。點擊、復原及開啟應用程式或網址仍需執行模式。',
    'Answer out loud': '語音回答',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      '當你用語音提出請求時，Skyberga 也會用這台 Mac 的語音說出回答。按麥克風即可中斷。回答一律也會以文字顯示。',
    'Lower the sound while I talk': '我說話時調低聲音',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Skyberga 聽你的要求時，音樂和影片的聲音會變小，聽完馬上恢復。',
    'Words you say often': '你常說的詞',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      '人名、地名和專案名稱，以逗號分隔。這些詞能幫助這台 Mac 在你說話時正確寫出，而且絕不會離開這台 Mac。',
    'Block Live mode': '封鎖 Live 模式',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      '結束執行中的 Skyberga Live 工作階段並阻止新工作階段。「在這台 Mac 上使用語音」仍可使用。',
    'Voice on this Mac': '在這台 Mac 上使用語音',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      '面板裡的麥克風在這台 Mac 上聽懂你說的話，聲音不會離開它。使用英文和葡萄牙文時，打開網站或 App、捲動、切換分頁等簡短指令會立即執行。關閉後，使用「設定 › 語音」中的語音。',
    'Answer when I say “Skyberga”': '我說「Skyberga」時回應',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Skyberga 面板打開時麥克風保持開啟，你在「Skyberga」或「Hey Berga」之後說的話會立即傳送。Skyberga 正在執行步驟時，如果 App 語言為英文或葡萄牙文，只說「stop」或「pause」就能讓它暫停。其他內容會在這台 Mac 上捨棄。Mac 附近的任何聲音都算，包括影片裡的聲音。',
    'Say “Skyberga” and what you want.': '說「Skyberga」，再說你想做什麼。',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      '你的請求超過了 15 秒，所以 Skyberga 沒有傳送。請檢查輸入框中的文字，然後自己傳送。',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga 可能沒有聽完整，所以沒有傳送。請檢查輸入框中的文字，然後自己傳送。',
    'To confirm, click the button or write “yes”.': '要確認，請按一下按鈕或輸入「是」。',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga 聽到了名字，但沒有聽到請求。請再說一次「Skyberga」，再說你想做什麼。',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      '請在「系統設定」›「隱私權與安全性」中允許 Mexerica 使用麥克風和語音辨識，然後再試一次。',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      '這台 Mac 還無法獨立聽懂你的語言。請在「系統設定」›「鍵盤」›「聽寫」中加入，或關閉「在這台 Mac 上使用語音」，改用「設定 › 語音」中的語音。',
    'Verify results': '結果驗證',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '在核准的步驟執行後檢查螢幕與輔助使用樹再回報完成。唯讀檢查，絕不會送出額外點擊或按鍵。',
    'Turning off Skyberga above disables all of them right away.':
      '關閉上方的 Skyberga 會立即停用全部選項。',
    'Clear drawings': '清除標註',
    'Skyberga could not draw that on screen.': 'Skyberga 無法在螢幕上繪製該標註。',
    'Screen annotations are paused in this session.': '此工作階段的螢幕標註已暫停。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga 不能在螢幕上要求輸入密碼或驗證碼。',
    'Too many annotations on screen: clear them and try again.':
      '螢幕上的標註過多：請先清除再重試。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga 不能在受保護的應用程式或其自身面板上繪製。',
    'Instant command not recognized locally.': '本機無法辨識該即時指令。',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga 沒有重複該操作。請說出或輸入完整的指令。',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      '已恢復先前的文字。點按、傳送和已儲存的檔案維持不變。',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      '這裡沒有可以恢復的文字。我不會復原點按、傳送或已儲存的檔案。如果 App 支援，請按 ⌘Z。',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      '這段文字已經和我寫完時不同，所以我沒有做任何更動。我不會復原點按、傳送或已儲存的檔案。',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      '我嘗試恢復先前的文字，但無法確認。請查看螢幕，它可能在另一個欄位中。',
    'I put the setting back as it was.': '已將設定恢復原狀。',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      '目前已更改。這台 Mac 會自動切換淺色和深色，之後可能會再次變動。',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS 正在詢問是否允許 Mexerica 控制 System Events。請您自己回答，然後再說一次。',
    'That setting has changed since, so I left it as it is.':
      '該設定之後又有變動，所以我沒有動它。',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      '我嘗試更改，但無法確認。請在 Mac 上查看。',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS 不允許 Mexerica 更改此項。請在「系統設定」›「隱私權與安全性」›「自動化」中允許 Mexerica 使用 System Events，然後再說一次。',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '此裝置尚未支援該即時指令，請像平常一樣向 Skyberga 提問。',
    'Switch to Act mode to run this instant command.': '請切換至執行模式後再執行該即時指令。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '即時指令無法作用於受保護的應用程式或 Skyberga 自身面板。',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga 不確定要點按什麼。請把滑鼠放在按鈕或連結上，然後再說一次。',
    'Which one do you mean?': '你指的是哪一個？',
    'More than one matching label was found on screen. Be more specific.':
      '螢幕上找到多個相符標籤，請說得更具體一些。',
    'That label or app was not found in the active window.': '在目前視窗找不到該標籤或應用程式。',
    'The target changed before the click. Try the command again.':
      '點擊前目標已變更，請重新下達指令。',
    'Label click cancelled.': '已取消標籤點擊。',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '已開啟尋找。請自行輸入搜尋字詞，Skyberga 沒有替你輸入。',
    'Skyberga is paused. Resume before running commands.': 'Skyberga 已暫停，請先繼續再執行指令。',
    'Only plain http or https addresses without login info can be opened.':
      '僅能開啟不含帳號密碼的一般 http 或 https 網址。',
    'Continuous wake word': '喚醒詞持續監聽',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '在開啟請求前於本機監聽設定的喚醒詞（預設「skyberga」）。喚醒詞前的語句會被丟棄，靜音即停止監聽，且音訊絕不寫入磁碟。',
    'Paused: you spoke.': '已暫停：偵測到您正在說話。',
    'The previous action already happened; pending actions were cancelled.':
      '上一步動作已經執行；已取消尚未執行的待辦動作。',
    'Voice input is unavailable right now.': '目前無法使用語音輸入。',
    'On-device speech recognition is unavailable on this device.':
      '此裝置目前不支援本機端語音辨識。',
    'Say the wake word before giving a voice command.': '說出語音指令前請先說出喚醒詞。',
    'Retry once when unconfirmed': '未確認時重試一次',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '僅在驗證未取得任何證據時，允許對簡單單擊最多重試一次。絕不重試其他操作或已確認的失敗。',
    Done: '已完成',
    'Could not confirm it finished — check the screen.': '無法確認是否已完成 — 請查看螢幕。',
    'The expected change did not appear on the target window.': '目標視窗未出現預期的變更。',
    'Stopped because an unexpected dialog or window change appeared.':
      '偵測到意外對話框或視窗變更，已停止。',
    'Stopped because a step did not produce the expected result.':
      '某一步驟未產生預期結果，已停止。',
  },
  'es-AR': {
    'I couldn’t read this screen.': 'No pude leer esta pantalla.',
    'Corner browser': 'Navegador en la esquina',
    'The corner browser is off in Skyberga settings.':
      'El navegador en la esquina está desactivado en los ajustes de Skyberga.',
    'Skyberga Quick': 'Skyberga Rápido',
    'Enable Skyberga Quick': 'Activar Skyberga Rápido',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Habilita las funciones rápidas locales de abajo. Cada opción respeta el interruptor principal, las apps protegidas y la aprobación de un solo uso.',
    'Draw on screen': 'Anotar en pantalla',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permite que Skyberga dibuje flechas, cuadros, tarjetas y trazos sobre la ventana objetivo. Solo visual: nunca hace clic, escribe ni abre enlaces, y las apps protegidas quedan afuera.',
    'Instant commands': 'Comandos rápidos',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Borrá dibujos, pausá, frená o cancelá sin un modelo. En el modo Actuar, abrí una dirección web o una app. Los demás comandos van al modelo de IA que elegiste, así que no se procesan solo en este equipo.',
    'Navigation in Show me': 'Navegación en Mostrame',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Permite comandos livianos de navegación (desplazar, pestañas, zoom, buscar, atrás, adelante y recargar) en modo Mostrame. Clics, deshacer y abrir apps o direcciones siguen necesitando el modo Actuar.',
    'Answer out loud': 'Responder en voz alta',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Cuando pedís algo por voz, Skyberga también dice la respuesta con una voz de esta Mac. Tocá el micrófono para interrumpirla. La respuesta siempre aparece también por escrito.',
    'Lower the sound while I talk': 'Bajar el sonido mientras hablo',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'La música y los videos se escuchan más bajo mientras Skyberga escucha tu pedido y vuelven enseguida.',
    'Words you say often': 'Palabras que usás mucho',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Nombres de personas, lugares y proyectos, separados por comas. Ayudan a esta Mac a escribirlos bien cuando hablás y nunca salen de ella.',
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Termina cualquier sesión Live de Skyberga e impide iniciar otra. La Voz en esta Mac sigue funcionando.',
    'Voice on this Mac': 'Voz en esta Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'El micrófono del panel te entiende en esta Mac y el sonido nunca sale de ella. En inglés y portugués, los comandos cortos, como abrir un sitio o una app, desplazarse y cambiar de pestaña, pasan al instante. Si está desactivado, usa la voz de Configuración › Voz.',
    'Answer when I say “Skyberga”': 'Responder cuando diga “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Mantiene el micrófono abierto mientras el panel de Skyberga está abierto, y lo que decís después de “Skyberga” o “Hey Berga” se envía al instante. Mientras Skyberga realiza pasos, con la app en inglés o portugués, alcanza con decir “stop” o “pause” para pausarlo. Todo lo demás se descarta en esta Mac. Vale cualquier voz cerca de la Mac, incluso la de un video.',
    'Say “Skyberga” and what you want.': 'Decí “Skyberga” y lo que querés.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Tu pedido pasó los 15 segundos, así que Skyberga no lo envió. Revisá el texto del cuadro y envialo vos.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Puede que Skyberga no haya oído todo, así que no lo envió. Revisá el texto del cuadro y envialo vos.',
    'To confirm, click the button or write “yes”.':
      'Para confirmar, hacé clic en el botón o escribí “sí”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga oyó su nombre, pero ningún pedido. Decí “Skyberga” otra vez y lo que querés.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Permití que Mexerica use el Micrófono y el Reconocimiento de voz en Ajustes del Sistema › Privacidad y seguridad y volvé a intentarlo.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Esta Mac todavía no entiende tu idioma por sí sola. Agregalo en Ajustes del Sistema › Teclado › Dictado, o desactivá Voz en esta Mac para usar la voz de Configuración › Voz.',
    'Verify results': 'Verificar resultados',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Revisa la pantalla y el árbol de accesibilidad tras un paso aprobado antes de confirmar. Solo lectura: la verificación nunca envía clics ni teclas extra.',
    'Turning off Skyberga above disables all of them right away.':
      'Apagar Skyberga arriba las desactiva todas enseguida.',
    'Clear drawings': 'Borrar dibujos',
    'Skyberga could not draw that on screen.': 'Skyberga no pudo dibujar eso en pantalla.',
    'Screen annotations are paused in this session.':
      'Las anotaciones en pantalla están en pausa en esta sesión.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga no puede pedir contraseñas ni códigos en pantalla.',
    'Too many annotations on screen: clear them and try again.':
      'Demasiadas anotaciones en pantalla: borralas e intentá de nuevo.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga no puede dibujar sobre una app protegida ni sobre su propio panel.',
    'Instant command not recognized locally.': 'Comando rápido no reconocido localmente.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga no lo repitió. Decí o escribí el comando completo.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Devolví el texto anterior. Los clics, los envíos y los archivos guardados quedan como están.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'No tengo ningún texto anterior para devolver acá. No deshago clics, envíos ni archivos guardados. Si la app lo permite, apretá ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Ese texto ya no está como lo dejé, así que no cambié nada. No deshago clics, envíos ni archivos guardados.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Intenté devolver el texto anterior, pero no pude confirmarlo. Revisá la pantalla: puede estar en otro campo.',
    'I put the setting back as it was.': 'Dejé el ajuste como estaba.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Listo por ahora. Esta Mac alterna sola entre claro y oscuro, así que puede volver a cambiar más tarde.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS pregunta si Mexerica puede controlar System Events. Respondelo vos y volvé a pedírmelo.',
    'That setting has changed since, so I left it as it is.':
      'Ese ajuste cambió después, así que lo dejé como está.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Intenté cambiarlo, pero no pude confirmarlo. Revisalo en tu Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS no dejó que Mexerica cambiara esto. Permití System Events para Mexerica en Ajustes del Sistema › Privacidad y seguridad › Automatización y volvé a pedirlo.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando rápido no está disponible en este dispositivo. Probá pedírselo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Cambiá al modo Actuar para ejecutar este comando rápido.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Los comandos rápidos no actúan sobre una app protegida ni sobre el panel de Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga no supo dónde hacer clic. Poné el mouse sobre el botón o enlace y pedilo de nuevo.',
    'Which one do you mean?': '¿Cuál de ellos querés?',
    'More than one matching label was found on screen. Be more specific.':
      'Se encontró más de una etiqueta coincidente en pantalla. Sé más específico.',
    'That label or app was not found in the active window.':
      'Esa etiqueta o app no se encontró en la ventana activa.',
    'The target changed before the click. Try the command again.':
      'El objetivo cambió antes del clic. Intentá el comando de nuevo.',
    'Label click cancelled.': 'Clic por etiqueta cancelado.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Se abrió la búsqueda. Escribí el término vos mismo; Skyberga no lo escribió.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga está en pausa. Reanudá antes de ejecutar comandos.',
    'Only plain http or https addresses without login info can be opened.':
      'Solo se pueden abrir direcciones http o https simples sin datos de acceso.',
    'Continuous wake word': 'Escucha continua por palabra clave',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Escucha localmente la palabra clave configurada (por defecto "skyberga") antes de abrir un pedido. Las frases previas se descartan, silenciar detiene la escucha y el audio nunca se guarda en disco.',
    'Paused: you spoke.': 'En pausa: hablaste.',
    'The previous action already happened; pending actions were cancelled.':
      'La acción anterior ya pasó; se cancelaron las acciones pendientes.',
    'Voice input is unavailable right now.': 'La entrada de voz no está disponible ahora.',
    'On-device speech recognition is unavailable on this device.':
      'El reconocimiento de voz en el dispositivo no está disponible acá.',
    'Say the wake word before giving a voice command.':
      'Decí la palabra clave antes de dar un comando de voz.',
    'Retry once when unconfirmed': 'Reintentar una vez si no se confirma',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Permite como máximo un reintento de un clic simple cuando la verificación no obtiene datos. Nunca repite otras acciones ni fallos confirmados.',
    Done: 'Listo',
    'Could not confirm it finished — check the screen.':
      'No pude confirmar que terminó — revisá la pantalla.',
    'The expected change did not appear on the target window.':
      'El cambio esperado no apareció en la ventana objetivo.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Se frenó porque apareció un diálogo inesperado o cambió el tamaño de la ventana.',
    'Stopped because a step did not produce the expected result.':
      'Se frenó porque un paso no produjo el resultado esperado.',
  },
  'pt-PT': {
    'I couldn’t read this screen.': 'Não consegui ler este ecrã.',
    'Corner browser': 'Navegador no canto',
    'The corner browser is off in Skyberga settings.':
      'O Navegador no canto está desativado nas definições da Skyberga.',
    'Skyberga Quick': 'Skyberga Rápido',
    'Enable Skyberga Quick': 'Ativar Skyberga Rápido',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Ativa as funções rápidas locais abaixo. Cada opção obedece ao interruptor principal, às apps protegidas e à aprovação de utilização única.',
    'Draw on screen': 'Anotar no ecrã',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permite que o Skyberga desenhe setas, caixas, cartões e traços sobre a janela de destino. Apenas visual: nunca clica, escreve nem abre ligações, e as apps protegidas ficam excluídas.',
    'Instant commands': 'Comandos instantâneos',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Limpe desenhos, pause, pare ou cancele sem um modelo. No modo Agir, abra um endereço web ou uma app. Os outros comandos vão para o modelo de IA escolhido, por isso não são tratados apenas neste computador.',
    'Navigation in Show me': 'Navegação em Mostrar-me',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Permite comandos leves de navegação (deslocar, separadores, zoom, procurar, retroceder, avançar e recarregar) no modo Mostrar-me. Cliques, anular e abrir apps ou endereços continuam a exigir o modo Agir.',
    'Answer out loud': 'Responder em voz alta',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Quando pede por voz, a Skyberga também diz a resposta, com uma voz deste Mac. Toque no microfone para interromper. A resposta aparece sempre por escrito também.',
    'Lower the sound while I talk': 'Baixar o som enquanto falo',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'A música e os vídeos ficam mais baixos enquanto o Skyberga ouve o seu pedido e voltam logo a seguir.',
    'Words you say often': 'Palavras que usa muito',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Nomes de pessoas, lugares e projetos, separados por vírgulas. Ajudam este Mac a escrevê-los bem quando fala e nunca saem dele.',
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Termina qualquer sessão Live ativa do Skyberga e impede o início de outra. A Voz neste Mac continua a funcionar.',
    'Voice on this Mac': 'Voz neste Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'O microfone do painel percebe o que diz neste Mac, e o som nunca sai dele. Em português e inglês, comandos curtos, como abrir um site ou uma app, deslocar e mudar de separador, acontecem de imediato. Desligado, usa a voz de Definições › Voz.',
    'Answer when I say “Skyberga”': 'Responder quando eu disser “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Mantém o microfone aberto enquanto o painel do Skyberga está aberto, e o que diz depois de “Skyberga” ou “Ei Berga” é enviado de imediato. Enquanto o Skyberga executa passos, com a app em português ou inglês, basta dizer “pare” ou “pausa” para o pôr em pausa. O resto é eliminado neste Mac. Qualquer voz perto do Mac conta, até a de um vídeo.',
    'Say “Skyberga” and what you want.': 'Diga “Skyberga” e o que quer.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'O seu pedido passou de 15 segundos, por isso o Skyberga não o enviou. Verifique o texto na caixa e envie-o.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'O Skyberga pode não ter ouvido tudo, por isso não enviou. Verifique o texto na caixa e envie-o.',
    'To confirm, click the button or write “yes”.':
      'Para confirmar, clique no botão ou escreva “sim”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'O Skyberga ouviu o nome, mas nenhum pedido. Diga “Skyberga” outra vez e o que quer.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Permita que o Mexerica use o Microfone e o Reconhecimento de Fala em Definições do Sistema › Privacidade e Segurança e tente de novo.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Este Mac ainda não percebe o seu idioma sozinho. Adicione-o em Definições do Sistema › Teclado › Ditado, ou desligue Voz neste Mac para usar a voz de Definições › Voz.',
    'Verify results': 'Verificar resultados',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Verifica o ecrã e a árvore de acessibilidade após um passo aprovado antes de confirmar. Só de leitura: a verificação nunca envia cliques nem teclas extra.',
    'Turning off Skyberga above disables all of them right away.':
      'Desativar o Skyberga acima desliga todas de imediato.',
    'Clear drawings': 'Limpar desenhos',
    'Skyberga could not draw that on screen.': 'O Skyberga não conseguiu desenhar isso no ecrã.',
    'Screen annotations are paused in this session.':
      'As anotações no ecrã estão em pausa nesta sessão.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'O Skyberga não pode pedir palavras-passe nem códigos no ecrã.',
    'Too many annotations on screen: clear them and try again.':
      'Demasiadas anotações no ecrã: limpe-as e tente novamente.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'O Skyberga não pode desenhar sobre uma app protegida nem sobre o seu próprio painel.',
    'Instant command not recognized locally.': 'Comando instantâneo não reconhecido localmente.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'O Skyberga não repetiu isso. Diga ou escreva o comando completo.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Repus o texto anterior. Os cliques, os envios e os ficheiros guardados ficam como estão.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Não tenho texto para repor aqui. Não anulo cliques, envios nem ficheiros guardados. Se a app o permitir, prima ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Esse texto já não está como o deixei, por isso não alterei nada. Não anulo cliques, envios nem ficheiros guardados.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Tentei repor o texto anterior, mas não consegui confirmar. Verifique o ecrã: pode estar noutro campo.',
    'I put the setting back as it was.': 'Repus a definição como estava.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Feito por agora. Este Mac alterna sozinho entre claro e escuro, por isso pode voltar a mudar mais tarde.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'O macOS está a perguntar se o Mexerica pode controlar o System Events. Responda você e peça de novo.',
    'That setting has changed since, so I left it as it is.':
      'Essa definição mudou entretanto, por isso deixei-a como está.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Tentei mudar, mas não consegui confirmar. Verifique no seu Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'O macOS não deixou o Mexerica mudar isto. Permita o System Events para o Mexerica em Definições do Sistema › Privacidade e Segurança › Automatização e peça de novo.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando instantâneo não está disponível neste dispositivo. Tente pedir normalmente ao Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Mude para o modo Agir para executar este comando instantâneo.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Os comandos instantâneos não podem agir numa app protegida nem no painel do Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'O Skyberga não soube onde clicar. Ponha o rato sobre o botão ou a ligação e peça de novo.',
    'Which one do you mean?': 'Qual deles pretende?',
    'More than one matching label was found on screen. Be more specific.':
      'Foi encontrada mais do que uma etiqueta correspondente no ecrã. Seja mais específico.',
    'That label or app was not found in the active window.':
      'Essa etiqueta ou app não foi encontrada na janela ativa.',
    'The target changed before the click. Try the command again.':
      'O destino mudou antes do clique. Tente o comando novamente.',
    'Label click cancelled.': 'Clique por etiqueta cancelado.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'A pesquisa foi aberta. Escreva o termo por si; o Skyberga não o escreveu.',
    'Skyberga is paused. Resume before running commands.':
      'O Skyberga está em pausa. Retome antes de executar comandos.',
    'Only plain http or https addresses without login info can be opened.':
      'Apenas endereços http ou https simples sem dados de acesso podem ser abertos.',
    'Continuous wake word': 'Palavra de ativação contínua',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Ouve localmente a palavra de ativação configurada (por omissão "skyberga") antes de abrir um pedido. As frases anteriores são descartadas, silenciar para a escuta e o áudio nunca é guardado no disco.',
    'Paused: you spoke.': 'Em pausa: você falou.',
    'The previous action already happened; pending actions were cancelled.':
      'A ação anterior já aconteceu; as ações pendentes foram canceladas.',
    'Voice input is unavailable right now.': 'A entrada de voz está indisponível neste momento.',
    'On-device speech recognition is unavailable on this device.':
      'O reconhecimento de voz no dispositivo não está disponível aqui.',
    'Say the wake word before giving a voice command.':
      'Diga a palavra de ativação antes de dar um comando de voz.',
    'Retry once when unconfirmed': 'Tentar novamente uma vez se não confirmado',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Permite no máximo uma nova tentativa de um clique simples quando a verificação recebe prova vazia. Nunca repete outras ações nem falhas confirmadas.',
    Done: 'Concluído',
    'Could not confirm it finished — check the screen.':
      'Não foi possível confirmar que terminou — verifique o ecrã.',
    'The expected change did not appear on the target window.':
      'A alteração esperada não apareceu na janela de destino.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Parou porque apareceu uma caixa de diálogo inesperada ou uma mudança de janela.',
    'Stopped because a step did not produce the expected result.':
      'Parou porque um passo não produziu o resultado esperado.',
  },
  hi: {
    'I couldn’t read this screen.': 'मैं यह स्क्रीन पढ़ नहीं सका।',
    'Corner browser': 'कोने का ब्राउज़र',
    'The corner browser is off in Skyberga settings.':
      'कोने का ब्राउज़र Skyberga की सेटिंग में बंद है।',
    'Skyberga Quick': 'Skyberga क्विक',
    'Enable Skyberga Quick': 'Skyberga क्विक चालू करें',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'नीचे दी गई तेज़ स्थानीय सुविधाएँ चालू करता है। हर विकल्प मुख्य स्विच, सुरक्षित ऐप और एक बार की मंज़ूरी का पालन करता है।',
    'Draw on screen': 'स्क्रीन पर निशान बनाएँ',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Skyberga को लक्ष्य विंडो पर तीर, बॉक्स, कार्ड और निशान बनाने देता है। केवल दृश्य: यह कभी क्लिक, टाइप या लिंक नहीं खोलता, और सुरक्षित ऐप बाहर रहते हैं।',
    'Instant commands': 'तुरंत कमांड',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'बिना मॉडल के चित्र हटाएँ, रोकें या रद्द करें। काम करें मोड में वेब पता या ऐप खोलें। अन्य कमांड आपके चुने हुए AI मॉडल पर जाते हैं, इसलिए केवल इस कंप्यूटर पर नहीं संभाले जाते।',
    'Navigation in Show me': 'दिखाएँ मोड में नेविगेशन',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'दिखाएँ मोड में हल्के नेविगेशन कमांड (स्क्रॉल, टैब, ज़ूम, खोजें, पीछे, आगे और रीलोड) चलने देता है। क्लिक, पूर्ववत और ऐप या पते खोलने के लिए अभी भी काम करें मोड चाहिए।',
    'Answer out loud': 'बोलकर जवाब दें',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'जब आप बोलकर कुछ माँगते हैं, तो Skyberga इसी Mac की आवाज़ में जवाब भी बोलता है। रोकने के लिए माइक्रोफ़ोन दबाएँ। जवाब हमेशा लिखा हुआ भी दिखता है।',
    'Lower the sound while I talk': 'मेरे बोलते समय आवाज़ कम करें',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'जब Skyberga आपका अनुरोध सुनता है, तब संगीत और वीडियो की आवाज़ कम हो जाती है और तुरंत बाद वापस आ जाती है।',
    'Words you say often': 'वे शब्द जो आप अक्सर बोलते हैं',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'लोगों, जगहों और प्रोजेक्ट के नाम, कॉमा से अलग करके। ये आपके बोलने पर इस Mac को सही लिखने में मदद करते हैं और कभी इससे बाहर नहीं जाते।',
    'Block Live mode': 'Live मोड ब्लॉक करें',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'किसी भी सक्रिय Skyberga Live सत्र को समाप्त करता है और नया शुरू होने से रोकता है। “इस Mac पर आवाज” काम करती रहती है।',
    'Voice on this Mac': 'इस Mac पर आवाज',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'पैनल का माइक्रोफ़ोन आपकी बात इसी Mac पर समझता है, और आवाज इससे बाहर नहीं जाती। अंग्रेज़ी और पुर्तगाली में साइट या ऐप खोलने, स्क्रॉल करने और टैब बदलने जैसे छोटे कमांड तुरंत चलते हैं। बंद होने पर यह सेटिंग्स › आवाज वाली आवाज इस्तेमाल करता है।',
    'Answer when I say “Skyberga”': '“Skyberga” कहने पर जवाब दें',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Skyberga पैनल खुला रहने तक माइक्रोफ़ोन चालू रखता है, और “Skyberga” या “Hey Berga” के बाद आप जो कहते हैं वह तुरंत भेजा जाता है। जब Skyberga चरण पूरे कर रहा हो और ऐप अंग्रेज़ी या पुर्तगाली में हो, तब सिर्फ़ “stop” या “pause” कहने से वह रुक जाता है। बाकी सब इसी Mac पर हटा दिया जाता है। Mac के पास की कोई भी आवाज़ मानी जाती है, वीडियो की भी।',
    'Say “Skyberga” and what you want.': '“Skyberga” कहें और बताएं कि आप क्या चाहते हैं।',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'आपका अनुरोध 15 सेकंड से लंबा था, इसलिए Skyberga ने उसे नहीं भेजा। बॉक्स में लिखा टेक्स्ट देखें और खुद भेजें।',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'हो सकता है कि Skyberga ने पूरी बात न सुनी हो, इसलिए उसने उसे नहीं भेजा। बॉक्स में लिखा टेक्स्ट देखें और खुद भेजें।',
    'To confirm, click the button or write “yes”.':
      'पुष्टि करने के लिए बटन पर क्लिक करें या “हाँ” लिखें।',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga ने अपना नाम सुना, लेकिन कोई अनुरोध नहीं सुना। फिर से “Skyberga” कहें और बताएं कि आप क्या चाहते हैं।',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'सिस्टम सेटिंग्स › गोपनीयता और सुरक्षा में Mexerica को माइक्रोफ़ोन और वाक् पहचान इस्तेमाल करने की अनुमति दें, फिर दोबारा कोशिश करें।',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'यह Mac अभी आपकी भाषा अपने आप नहीं समझता। इसे सिस्टम सेटिंग्स › कीबोर्ड › डिक्टेशन में जोड़ें, या सेटिंग्स › आवाज वाली आवाज इस्तेमाल करने के लिए “इस Mac पर आवाज” बंद करें।',
    'Verify results': 'परिणाम जाँचें',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'पूरा बताने से पहले मंज़ूर चरण के बाद स्क्रीन और एक्सेसिबिलिटी ट्री की जाँच करता है। केवल पढ़ने के लिए: कभी अतिरिक्त क्लिक या कुंजियाँ नहीं भेजता।',
    'Turning off Skyberga above disables all of them right away.':
      'ऊपर Skyberga बंद करने से ये सभी तुरंत बंद हो जाते हैं।',
    'Clear drawings': 'चित्र हटाएँ',
    'Skyberga could not draw that on screen.': 'Skyberga स्क्रीन पर वह नहीं बना सका।',
    'Screen annotations are paused in this session.': 'इस सत्र में स्क्रीन एनोटेशन रुके हुए हैं।',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga स्क्रीन पर पासवर्ड या कोड नहीं माँग सकता।',
    'Too many annotations on screen: clear them and try again.':
      'स्क्रीन पर बहुत ज़्यादा एनोटेशन हैं: उन्हें साफ़ करके फिर कोशिश करें।',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga सुरक्षित ऐप या अपने खुद के पैनल पर नहीं बना सकता।',
    'Instant command not recognized locally.': 'तुरंत कमांड स्थानीय रूप से नहीं पहचाना गया।',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga ने इसे दोहराया नहीं। पूरा कमांड बोलें या लिखें।',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'मैंने पहले वाला टेक्स्ट वापस रख दिया। क्लिक, भेजी गई चीज़ें और सेव की गई फ़ाइलें वैसी ही रहेंगी।',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'यहाँ वापस रखने के लिए पहले का कोई टेक्स्ट नहीं है। मैं क्लिक, भेजी गई चीज़ें या सेव की गई फ़ाइलें वापस नहीं करता। अगर ऐप में सुविधा हो, तो ⌘Z दबाएँ।',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'वह टेक्स्ट अब वैसा नहीं है जैसा मैंने छोड़ा था, इसलिए मैंने कुछ नहीं बदला। मैं क्लिक, भेजी गई चीज़ें या सेव की गई फ़ाइलें वापस नहीं करता।',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'मैंने पहले वाला टेक्स्ट वापस रखने की कोशिश की, लेकिन पुष्टि नहीं हो सकी। स्क्रीन देख लें: वह किसी दूसरे फ़ील्ड में हो सकता है।',
    'I put the setting back as it was.': 'मैंने सेटिंग पहले जैसी कर दी।',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'अभी के लिए हो गया। यह Mac लाइट और डार्क के बीच अपने आप बदलता है, इसलिए बाद में फिर बदल सकता है।',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS पूछ रहा है कि क्या Mexerica, System Events को नियंत्रित कर सकता है। इसका जवाब आप दें, फिर मुझसे दोबारा कहें।',
    'That setting has changed since, so I left it as it is.':
      'वह सेटिंग बाद में बदल गई थी, इसलिए मैंने उसे वैसे ही रहने दिया।',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'मैंने बदलने की कोशिश की, लेकिन पुष्टि नहीं हो सकी। अपने Mac पर देख लें।',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS ने Mexerica को यह बदलने नहीं दिया। सिस्टम सेटिंग्स › गोपनीयता और सुरक्षा › ऑटोमेशन में Mexerica के लिए System Events की अनुमति दें, फिर दोबारा कहें।',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'यह तुरंत कमांड इस डिवाइस पर उपलब्ध नहीं है। सामान्य रूप से Skyberga से पूछें।',
    'Switch to Act mode to run this instant command.':
      'इस तुरंत कमांड को चलाने के लिए काम करें मोड पर जाएँ।',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'तुरंत कमांड सुरक्षित ऐप या Skyberga पैनल पर काम नहीं कर सकते।',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga समझ नहीं पाया कि किस पर क्लिक करना है। माउस को बटन या लिंक पर रखें और फिर से कहें।',
    'Which one do you mean?': 'आपका मतलब किससे है?',
    'More than one matching label was found on screen. Be more specific.':
      'स्क्रीन पर एक से ज़्यादा मिलते-जुलते लेबल मिले। थोड़ा और स्पष्ट बताएँ।',
    'That label or app was not found in the active window.':
      'वह लेबल या ऐप सक्रिय विंडो में नहीं मिला।',
    'The target changed before the click. Try the command again.':
      'क्लिक से पहले लक्ष्य बदल गया। कमांड फिर से आज़माएँ।',
    'Label click cancelled.': 'लेबल क्लिक रद्द किया गया।',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'खोज खुल गई है। खोज शब्द खुद टाइप करें; Skyberga ने इसे नहीं लिखा।',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga रुका हुआ है। कमांड चलाने से पहले फिर से शुरू करें।',
    'Only plain http or https addresses without login info can be opened.':
      'केवल बिना लॉगिन जानकारी वाले सामान्य http या https पते खोले जा सकते हैं।',
    'Continuous wake word': 'लगातार वेक वर्ड सुनना',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'अनुरोध खोलने से पहले सेट किए गए वेक वर्ड (डिफ़ॉल्ट "skyberga") को स्थानीय रूप से सुनता है। वेक वर्ड से पहले के शब्द छोड़ दिए जाते हैं, म्यूट करने पर सुनना रुकता है और ऑडियो डिस्क पर कभी सेव नहीं होता।',
    'Paused: you spoke.': 'रुका हुआ: आप बोले।',
    'The previous action already happened; pending actions were cancelled.':
      'पिछली कार्रवाई पहले ही हो चुकी है; बाकी कार्रवाइयाँ रद्द कर दी गईं।',
    'Voice input is unavailable right now.': 'वॉइस इनपुट अभी उपलब्ध नहीं है।',
    'On-device speech recognition is unavailable on this device.':
      'इस डिवाइस पर ऑन-डिवाइस स्पीच पहचान उपलब्ध नहीं है।',
    'Say the wake word before giving a voice command.': 'वॉइस कमांड देने से पहले वेक वर्ड बोलें।',
    'Retry once when unconfirmed': 'पुष्टि न होने पर एक बार फिर कोशिश करें',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'जाँच में कोई प्रमाण न मिलने पर एक साधारण सिंगल क्लिक को अधिकतम एक बार फिर से करने की अनुमति देता है। अन्य कार्रवाइयों या पक्की विफलताओं को कभी दोहराता नहीं।',
    Done: 'हो गया',
    'Could not confirm it finished — check the screen.':
      'पूरा होने की पुष्टि नहीं हो सकी — स्क्रीन जाँचें।',
    'The expected change did not appear on the target window.':
      'लक्ष्य विंडो में अपेक्षित बदलाव दिखाई नहीं दिया।',
    'Stopped because an unexpected dialog or window change appeared.':
      'अनपेक्षित संवाद या विंडो बदलाव दिखने के कारण रुक गया।',
    'Stopped because a step did not produce the expected result.':
      'क्योंकि एक चरण ने अपेक्षित परिणाम नहीं दिया, इसलिए रुक गया।',
  },
  it: {
    'I couldn’t read this screen.': 'Non ho potuto leggere questa schermata.',
    'Corner browser': 'Browser nell’angolo',
    'The corner browser is off in Skyberga settings.':
      'Il browser nell’angolo è disattivato nelle impostazioni di Skyberga.',
    'Skyberga Quick': 'Skyberga Rapido',
    'Enable Skyberga Quick': 'Attiva Skyberga Rapido',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Abilita le funzioni rapide locali qui sotto. Ogni opzione rispetta l’interruttore principale, le app protette e l’approvazione monouso.',
    'Draw on screen': 'Disegna sullo schermo',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Consente a Skyberga di disegnare frecce, riquadri, schede e tratti sulla finestra di destinazione. Solo visivo: non clicca, non digita e non apre link; le app protette restano escluse.',
    'Instant commands': 'Comandi istantanei',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Cancella disegni, metti in pausa, ferma o annulla senza un modello. In modalità Agisci, apri un indirizzo web o un’app. Gli altri comandi vanno al modello IA che hai scelto, quindi non restano solo su questo computer.',
    'Navigation in Show me': 'Navigazione in Mostrami',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Consente comandi leggeri di navigazione (scorrimento, schede, zoom, trova, indietro, avanti e ricarica) in modalità Mostrami. Clic, annulla e apertura di app o indirizzi richiedono ancora la modalità Agisci.',
    'Answer out loud': 'Rispondi a voce alta',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Quando chiedi a voce, Skyberga dice anche la risposta con una voce di questo Mac. Premi il microfono per interromperla. La risposta appare sempre anche per iscritto.',
    'Lower the sound while I talk': 'Abbassa l’audio mentre parlo',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Musica e video si abbassano mentre Skyberga ascolta la tua richiesta e tornano come prima subito dopo.',
    'Words you say often': 'Parole che dici spesso',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Nomi di persone, luoghi e progetti, separati da virgole. Aiutano questo Mac a scriverli bene quando parli e non lo lasciano mai.',
    'Block Live mode': 'Blocca modalità Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Termina qualsiasi sessione Live attiva di Skyberga e impedisce di avviarne un’altra. La Voce su questo Mac continua a funzionare.',
    'Voice on this Mac': 'Voce su questo Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Il microfono del pannello ti capisce su questo Mac e il suono non ne esce mai. In inglese e portoghese, i comandi brevi, come aprire un sito o un’app, scorrere e cambiare scheda, vengono eseguiti subito. Se disattivata, usa la voce di Impostazioni › Voce.',
    'Answer when I say “Skyberga”': 'Rispondi quando dico “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Tiene aperto il microfono finché il pannello di Skyberga è aperto, e ciò che dici dopo “Skyberga” o “Hey Berga” viene inviato subito. Mentre Skyberga esegue dei passaggi, con l’app in inglese o portoghese, basta dire “stop” o “pause” per metterlo in pausa. Tutto il resto viene eliminato su questo Mac. Vale qualsiasi voce vicino al Mac, anche quella di un video.',
    'Say “Skyberga” and what you want.': 'Di’ “Skyberga” e cosa vuoi.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'La tua richiesta ha superato i 15 secondi, quindi Skyberga non l’ha inviata. Controlla il testo nella casella e invialo tu.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga potrebbe non aver sentito tutto, quindi non l’ha inviato. Controlla il testo nella casella e invialo tu.',
    'To confirm, click the button or write “yes”.':
      'Per confermare, fai clic sul pulsante o scrivi “sì”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga ha sentito il suo nome, ma nessuna richiesta. Di’ di nuovo “Skyberga” e cosa vuoi.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Consenti a Mexerica di usare il Microfono e il Riconoscimento vocale in Impostazioni di Sistema › Privacy e sicurezza, poi riprova.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Questo Mac non capisce ancora la tua lingua da solo. Aggiungila in Impostazioni di Sistema › Tastiera › Dettatura, oppure disattiva Voce su questo Mac per usare la voce di Impostazioni › Voce.',
    'Verify results': 'Verifica risultati',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Controlla lo schermo e l’albero di accessibilità dopo un passaggio approvato prima di confermare. Solo lettura: la verifica non invia clic o tasti extra.',
    'Turning off Skyberga above disables all of them right away.':
      'Disattivare Skyberga sopra le disattiva tutte subito.',
    'Clear drawings': 'Cancella disegni',
    'Skyberga could not draw that on screen.':
      'Skyberga non è riuscito a disegnarlo sullo schermo.',
    'Screen annotations are paused in this session.':
      'Le annotazioni sullo schermo sono in pausa in questa sessione.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga non può chiedere password o codici sullo schermo.',
    'Too many annotations on screen: clear them and try again.':
      'Troppe annotazioni sullo schermo: cancellale e riprova.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga non può disegnare sopra un’app protetta o sul proprio pannello.',
    'Instant command not recognized locally.': 'Comando istantaneo non riconosciuto localmente.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga non lo ha ripetuto. Di’ o scrivi il comando completo.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Ho rimesso il testo di prima. Clic, invii e file salvati restano come sono.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Qui non ho un testo da rimettere. Non annullo clic, invii o file salvati. Se l’app lo consente, premi ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Quel testo non è più come l’ho lasciato, quindi non ho cambiato nulla. Non annullo clic, invii o file salvati.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Ho provato a rimettere il testo di prima, ma non ho potuto confermarlo. Controlla lo schermo: potrebbe essere in un altro campo.',
    'I put the setting back as it was.': 'Ho rimesso l’impostazione com’era.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Fatto, per ora. Questo Mac passa da solo da chiaro a scuro, quindi può cambiare di nuovo più tardi.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS chiede se Mexerica può controllare System Events. Rispondi tu, poi chiedimelo di nuovo.',
    'That setting has changed since, so I left it as it is.':
      'Quell’impostazione è cambiata dopo, quindi l’ho lasciata così.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Ho provato a cambiarla, ma non ho potuto confermarlo. Controlla sul tuo Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS non ha permesso a Mexerica di cambiarla. Consenti System Events per Mexerica in Impostazioni di Sistema › Privacy e sicurezza › Automazione, poi chiedi di nuovo.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Questo comando istantaneo non è disponibile su questo dispositivo. Prova a chiederlo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Passa alla modalità Agisci per eseguire questo comando istantaneo.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'I comandi istantanei non possono agire su un’app protetta o sul pannello di Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga non ha capito dove fare clic. Metti il mouse sul pulsante o sul link e chiedi di nuovo.',
    'Which one do you mean?': 'Quale intendi?',
    'More than one matching label was found on screen. Be more specific.':
      'Trovate più etichette corrispondenti sullo schermo. Sii più specifico.',
    'That label or app was not found in the active window.':
      'Etichetta o app non trovata nella finestra attiva.',
    'The target changed before the click. Try the command again.':
      'L’obiettivo è cambiato prima del clic. Riprova il comando.',
    'Label click cancelled.': 'Clic sull’etichetta annullato.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Ricerca aperta. Digita tu il termine da cercare; Skyberga non lo ha scritto.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga è in pausa. Riprendi prima di eseguire comandi.',
    'Only plain http or https addresses without login info can be opened.':
      'Si possono aprire solo indirizzi http o https semplici senza dati di accesso.',
    'Continuous wake word': 'Ascolto continuo della parola di attivazione',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Ascolta localmente la parola di attivazione configurata (predefinita "skyberga") prima di aprire una richiesta. Le frasi precedenti vengono scartate, il muto ferma l’ascolto e l’audio non viene mai salvato su disco.',
    'Paused: you spoke.': 'In pausa: hai parlato.',
    'The previous action already happened; pending actions were cancelled.':
      'L’azione precedente è già avvenuta; le azioni in sospeso sono state annullate.',
    'Voice input is unavailable right now.': 'L’input vocale non è disponibile al momento.',
    'On-device speech recognition is unavailable on this device.':
      'Il riconoscimento vocale sul dispositivo non è disponibile qui.',
    'Say the wake word before giving a voice command.':
      'Pronuncia la parola di attivazione prima di dare un comando vocale.',
    'Retry once when unconfirmed': 'Riprova una volta se non confermato',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Consente al massimo un nuovo tentativo di un clic singolo semplice quando la verifica non trova prove. Non ripete mai altre azioni o errori confermati.',
    Done: 'Fatto',
    'Could not confirm it finished — check the screen.':
      'Impossibile confermare che sia finito — controlla lo schermo.',
    'The expected change did not appear on the target window.':
      'Il cambiamento previsto non è apparso nella finestra di destinazione.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Fermato perché è apparsa una finestra di dialogo inattesa o un cambio di finestra.',
    'Stopped because a step did not produce the expected result.':
      'Fermato perché un passaggio non ha prodotto il risultato previsto.',
  },
  bn: {
    'I couldn’t read this screen.': 'আমি এই স্ক্রিনটি পড়তে পারিনি।',
    'Corner browser': 'কোণের ব্রাউজার',
    'The corner browser is off in Skyberga settings.': 'Skyberga সেটিংসে কোণের ব্রাউজার বন্ধ আছে।',
    'Skyberga Quick': 'Skyberga কুইক',
    'Enable Skyberga Quick': 'Skyberga কুইক চালু করুন',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'নিচের দ্রুত লোকাল সুবিধাগুলো চালু করে। প্রতিটি বিকল্প মূল সুইচ, সুরক্ষিত অ্যাপ এবং একবার ব্যবহারের অনুমোদন মেনে চলে।',
    'Draw on screen': 'স্ক্রিনে আঁকুন',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Skyberga-কে লক্ষ্য উইন্ডোর উপর তীর, বক্স, কার্ড ও দাগ আঁকতে দেয়। শুধু দেখার জন্য: কখনো ক্লিক, টাইপ বা লিংক খোলে না, এবং সুরক্ষিত অ্যাপ বাদ থাকে।',
    'Instant commands': 'তাৎক্ষণিক কমান্ড',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'মডেল ছাড়াই আঁকা মুছুন, বিরতি দিন, থামান বা বাতিল করুন। কাজ করুন মোডে ওয়েব ঠিকানা বা অ্যাপ খুলুন। অন্য কমান্ড আপনার বেছে নেওয়া AI মডেলে যায়, তাই শুধু এই কম্পিউটারে প্রক্রিয়া করা হয় না।',
    'Navigation in Show me': 'আমাকে দেখান মোডে নেভিগেশন',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'আমাকে দেখান মোডে হালকা নেভিগেশন কমান্ড (স্ক্রল, ট্যাব, জুম, খোঁজা, পিছনে, সামনে ও রিলোড) চালাতে দেয়। ক্লিক, আনডু এবং অ্যাপ বা ঠিকানা খুলতে এখনো কাজ করুন মোড লাগে।',
    'Answer out loud': 'মুখে উত্তর দিন',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'আপনি মুখে কিছু চাইলে Skyberga এই Mac-এর কণ্ঠে উত্তরটিও বলে। থামাতে মাইক্রোফোন চাপুন। উত্তর সব সময় লেখাতেও দেখা যায়।',
    'Lower the sound while I talk': 'আমি কথা বলার সময় শব্দ কমাও',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Skyberga আপনার অনুরোধ শোনার সময় গান ও ভিডিওর শব্দ কমে যায় এবং ঠিক পরেই আগের মতো হয়।',
    'Words you say often': 'যে শব্দগুলো আপনি প্রায়ই বলেন',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'মানুষ, জায়গা ও প্রকল্পের নাম, কমা দিয়ে আলাদা করে। আপনি কথা বললে এগুলো এই Mac-কে ঠিকভাবে লিখতে সাহায্য করে এবং কখনও এর বাইরে যায় না।',
    'Block Live mode': 'Live মোড ব্লক করুন',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'চলমান যেকোনো Skyberga Live সেশন শেষ করে এবং নতুনটি শুরু হতে দেয় না। “এই Mac-এ ভয়েস” কাজ করতে থাকে।',
    'Voice on this Mac': 'এই Mac-এ ভয়েস',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'প্যানেলের মাইক্রোফোন এই Mac-এই আপনার কথা বোঝে, আর শব্দ কখনো এর বাইরে যায় না। ইংরেজি ও পর্তুগিজে সাইট বা অ্যাপ খোলা, স্ক্রল করা ও ট্যাব বদলানোর মতো ছোট কমান্ড সঙ্গে সঙ্গে চলে। বন্ধ থাকলে এটি সেটিংস › ভয়েস-এর ভয়েস ব্যবহার করে।',
    'Answer when I say “Skyberga”': 'আমি “Skyberga” বললে সাড়া দাও',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Skyberga প্যানেল খোলা থাকা পর্যন্ত মাইক্রোফোন চালু রাখে, আর “Skyberga” বা “Hey Berga”-র পরে আপনি যা বলেন তা সঙ্গে সঙ্গে পাঠানো হয়। Skyberga যখন ধাপগুলো করছে এবং অ্যাপ ইংরেজি বা পর্তুগিজ ভাষায় আছে, তখন শুধু “stop” বা “pause” বললেই তা থেমে থাকে। বাকি সব এই Mac-এই ফেলে দেওয়া হয়। Mac-এর কাছের যেকোনো কণ্ঠস্বর ধরা হয়, ভিডিওর শব্দও।',
    'Say “Skyberga” and what you want.': '“Skyberga” বলুন, তারপর কী চান বলুন।',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'আপনার অনুরোধ ১৫ সেকেন্ডের বেশি হয়েছে, তাই Skyberga তা পাঠায়নি। বক্সের লেখাটি দেখে নিজেই পাঠান।',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga হয়তো সবটা শোনেনি, তাই তা পাঠায়নি। বক্সের লেখাটি দেখে নিজেই পাঠান।',
    'To confirm, click the button or write “yes”.':
      'নিশ্চিত করতে বোতামে ক্লিক করুন অথবা “হ্যাঁ” লিখুন।',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga নিজের নাম শুনেছে, কিন্তু কোনো অনুরোধ শোনেনি। আবার “Skyberga” বলুন, তারপর কী চান বলুন।',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'সিস্টেম সেটিংস › গোপনীয়তা এবং নিরাপত্তা-এ Mexerica-কে মাইক্রোফোন ও স্পিচ রিকগনিশন ব্যবহারের অনুমতি দিন, তারপর আবার চেষ্টা করুন।',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'এই Mac এখনো নিজে থেকে আপনার ভাষা বোঝে না। সিস্টেম সেটিংস › কীবোর্ড › ডিকটেশন-এ ভাষাটি যোগ করুন, অথবা সেটিংস › ভয়েস-এর ভয়েস ব্যবহার করতে “এই Mac-এ ভয়েস” বন্ধ করুন।',
    'Verify results': 'ফলাফল যাচাই করুন',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'সম্পন্ন বলার আগে অনুমোদিত ধাপের পর স্ক্রিন ও অ্যাক্সেসিবিলিটি ট্রি যাচাই করে। শুধু পড়া: যাচাইকরণ কখনো বাড়তি ক্লিক বা কী পাঠায় না।',
    'Turning off Skyberga above disables all of them right away.':
      'উপরে Skyberga বন্ধ করলে এগুলো সবই সাথে সাথে বন্ধ হয়ে যায়।',
    'Clear drawings': 'আঁকা মুছুন',
    'Skyberga could not draw that on screen.': 'Skyberga স্ক্রিনে সেটি আঁকতে পারেনি।',
    'Screen annotations are paused in this session.': 'এই সেশনে স্ক্রিন অ্যানোটেশন স্থগিত আছে।',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga স্ক্রিনে পাসওয়ার্ড বা কোড চাইতে পারে না।',
    'Too many annotations on screen: clear them and try again.':
      'স্ক্রিনে অনেক বেশি অ্যানোটেশন: মুছে আবার চেষ্টা করুন।',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga সুরক্ষিত অ্যাপ বা নিজের প্যানেলের উপর আঁকতে পারে না।',
    'Instant command not recognized locally.': 'তাৎক্ষণিক কমান্ড লোকালি চেনা যায়নি।',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga এটি আবার করেনি। পুরো কমান্ডটি বলুন বা লিখুন।',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'আগের লেখাটি ফিরিয়ে দিয়েছি। ক্লিক, পাঠানো জিনিস ও সেভ করা ফাইল যেমন ছিল তেমনই থাকবে।',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'এখানে ফিরিয়ে দেওয়ার মতো আগের কোনো লেখা নেই। ক্লিক, পাঠানো জিনিস বা সেভ করা ফাইল আমি ফেরাই না। অ্যাপে সুযোগ থাকলে ⌘Z চাপুন।',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'লেখাটি আর আমার রেখে যাওয়া অবস্থায় নেই, তাই কিছু বদলাইনি। ক্লিক, পাঠানো জিনিস বা সেভ করা ফাইল আমি ফেরাই না।',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'আগের লেখাটি ফেরানোর চেষ্টা করেছি, কিন্তু নিশ্চিত হতে পারিনি। স্ক্রিন দেখে নিন: লেখাটি অন্য ঘরে থাকতে পারে।',
    'I put the setting back as it was.': 'সেটিংটি আগের মতো করে দিয়েছি।',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'আপাতত হয়ে গেছে। এই Mac নিজে থেকেই লাইট আর ডার্কের মধ্যে বদলায়, তাই পরে আবার বদলাতে পারে।',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS জানতে চাইছে Mexerica System Events নিয়ন্ত্রণ করতে পারবে কি না। উত্তরটা আপনি দিন, তারপর আমাকে আবার বলুন।',
    'That setting has changed since, so I left it as it is.':
      'সেটিংটি পরে বদলে গেছে, তাই যেমন আছে তেমনই রেখেছি।',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'বদলানোর চেষ্টা করেছি, কিন্তু নিশ্চিত হতে পারিনি। আপনার Mac-এ দেখে নিন।',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS Mexerica-কে এটি বদলাতে দেয়নি। সিস্টেম সেটিংস › গোপনীয়তা এবং নিরাপত্তা › অটোমেশন-এ Mexerica-র জন্য System Events-এর অনুমতি দিন, তারপর আবার বলুন।',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'এই তাৎক্ষণিক কমান্ডটি এই ডিভাইসে নেই। স্বাভাবিকভাবে Skyberga-কে বলুন।',
    'Switch to Act mode to run this instant command.':
      'এই তাৎক্ষণিক কমান্ড চালাতে কাজ করুন মোডে যান।',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'তাৎক্ষণিক কমান্ড সুরক্ষিত অ্যাপ বা Skyberga প্যানেলে কাজ করতে পারে না।',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga বুঝতে পারেনি কোথায় ক্লিক করতে হবে। বোতাম বা লিঙ্কের ওপর মাউস রেখে আবার বলুন।',
    'Which one do you mean?': 'আপনি কোনটি বোঝাচ্ছেন?',
    'More than one matching label was found on screen. Be more specific.':
      'স্ক্রিনে একাধিক মিল থাকা লেবেল পাওয়া গেছে। আরেকটু নির্দিষ্ট করে বলুন।',
    'That label or app was not found in the active window.':
      'সক্রিয় উইন্ডোতে ওই লেবেল বা অ্যাপ পাওয়া যায়নি।',
    'The target changed before the click. Try the command again.':
      'ক্লিকের আগেই লক্ষ্য বদলে গেছে। কমান্ডটি আবার চেষ্টা করুন।',
    'Label click cancelled.': 'লেবেল ক্লিক বাতিল হয়েছে।',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'খোঁজার বক্স খুলেছে। খোঁজার শব্দ নিজে লিখুন; Skyberga লেখেনি।',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga স্থগিত আছে। কমান্ড চালানোর আগে আবার শুরু করুন।',
    'Only plain http or https addresses without login info can be opened.':
      'শুধু লগইন তথ্য ছাড়া সাধারণ http বা https ঠিকানা খোলা যায়।',
    'Continuous wake word': 'নিরবচ্ছিন্ন ওয়েক ওয়ার্ড শোনা',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'অনুরোধ খোলার আগে সেট করা ওয়েক ওয়ার্ড (ডিফল্ট "skyberga") লোকালি শোনে। ওয়েক ওয়ার্ডের আগের কথা বাদ যায়, মিউট করলে শোনা বন্ধ হয় এবং অডিও কখনো ডিস্কে সেভ হয় না।',
    'Paused: you spoke.': 'স্থগিত: আপনি কথা বলেছেন।',
    'The previous action already happened; pending actions were cancelled.':
      'আগের কাজটি আগেই হয়ে গেছে; বাকি কাজগুলো বাতিল করা হয়েছে।',
    'Voice input is unavailable right now.': 'ভয়েস ইনপুট এখন অনুপলব্ধ।',
    'On-device speech recognition is unavailable on this device.':
      'এই ডিভাইসে অন-ডিভাইস স্পিচ রিকগনিশন নেই।',
    'Say the wake word before giving a voice command.':
      'ভয়েস কমান্ড দেওয়ার আগে ওয়েক ওয়ার্ড বলুন।',
    'Retry once when unconfirmed': 'নিশ্চিত না হলে একবার আবার চেষ্টা করুন',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'যাচাইয়ে কোনো প্রমাণ না পেলে একটি সাধারণ সিঙ্গেল ক্লিক সর্বোচ্চ একবার আবার চেষ্টা করতে দেয়। অন্য কাজ বা নিশ্চিত ব্যর্থতা কখনো পুনরায় করে না।',
    Done: 'সম্পন্ন',
    'Could not confirm it finished — check the screen.':
      'শেষ হয়েছে কি না নিশ্চিত হওয়া যায়নি — স্ক্রিন দেখুন।',
    'The expected change did not appear on the target window.':
      'লক্ষ্য উইন্ডোতে প্রত্যাশিত পরিবর্তন দেখা যায়নি।',
    'Stopped because an unexpected dialog or window change appeared.':
      'অপ্রত্যাশিত ডায়ালগ বা উইন্ডো পরিবর্তন দেখা যাওয়ায় থেমে গেছে।',
    'Stopped because a step did not produce the expected result.':
      'একটি ধাপ প্রত্যাশিত ফল না দেওয়ায় থেমে গেছে।',
  },
  ru: {
    'I couldn’t read this screen.': 'Не удалось прочитать этот экран.',
    'Corner browser': 'Браузер в углу',
    'The corner browser is off in Skyberga settings.':
      'Браузер в углу отключён в настройках Skyberga.',
    'Skyberga Quick': 'Skyberga Быстро',
    'Enable Skyberga Quick': 'Включить Skyberga Быстро',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Открывает локальные быстрые функции ниже. Каждая настройка подчиняется главному переключателю, защищённым приложениям и одноразовому подтверждению.',
    'Draw on screen': 'Рисовать на экране',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Позволяет Skyberga рисовать стрелки, рамки, карточки и линии поверх целевого окна. Только визуально: не кликает, не печатает и не открывает ссылки; защищённые приложения исключены.',
    'Instant commands': 'Быстрые команды',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Убирайте рисунки, ставьте на паузу, останавливайте или отменяйте без модели. В режиме «Действовать» открывайте веб-адрес или приложение. Остальные команды уходят выбранной вами ИИ-модели.',
    'Navigation in Show me': 'Навигация в режиме «Покажи мне»',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Разрешает лёгкие команды навигации (прокрутка, вкладки, масштаб, поиск, назад, вперёд и обновление) в режиме «Покажи мне». Клики, отмена и открытие приложений или адресов по-прежнему требуют режим «Действовать».',
    'Answer out loud': 'Отвечать вслух',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Когда вы спрашиваете голосом, Skyberga также произносит ответ голосом этого Mac. Нажмите на микрофон, чтобы прервать. Ответ всегда появляется и в письменном виде.',
    'Lower the sound while I talk': 'Убавлять звук, пока я говорю',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Музыка и видео становятся тише, пока Skyberga слушает вашу просьбу, а сразу после громкость возвращается.',
    'Words you say often': 'Слова, которые вы часто говорите',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Имена людей, названия мест и проектов через запятую. Они помогают этому Mac правильно записывать их, когда вы говорите, и никогда его не покидают.',
    'Block Live mode': 'Заблокировать режим Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Завершает любую активную сессию Skyberga Live и запрещает запускать новую. «Голос на этом Mac» продолжает работать.',
    'Voice on this Mac': 'Голос на этом Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Микрофон на панели понимает вас прямо на этом Mac, и звук никогда его не покидает. На английском и португальском короткие команды, например открыть сайт или приложение, прокрутить страницу или сменить вкладку, выполняются сразу. Если выключить, используется голос из раздела «Настройки › Голос».',
    'Answer when I say “Skyberga”': 'Отвечать, когда я говорю «Skyberga»',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Держит микрофон включённым, пока открыта панель Skyberga, и сразу отправляет то, что вы говорите после «Skyberga» или «Hey Berga». Пока Skyberga выполняет шаги, а язык приложения — английский или португальский, достаточно сказать «stop» или «pause», чтобы поставить его на паузу. Всё остальное удаляется на этом Mac. Подойдёт любой голос рядом с Mac, даже из видео.',
    'Say “Skyberga” and what you want.': 'Скажите «Skyberga» и что вам нужно.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Ваш запрос длился больше 15 секунд, поэтому Skyberga его не отправил. Проверьте текст в поле и отправьте его сами.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Возможно, Skyberga услышал не всё, поэтому ничего не отправил. Проверьте текст в поле и отправьте его сами.',
    'To confirm, click the button or write “yes”.':
      'Чтобы подтвердить, нажмите кнопку или напишите «да».',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga услышал своё имя, но не услышал запроса. Ещё раз скажите «Skyberga» и что вам нужно.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Разрешите Mexerica использовать микрофон и распознавание речи в разделе «Системные настройки › Конфиденциальность и безопасность» и повторите попытку.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Этот Mac пока не понимает ваш язык самостоятельно. Добавьте его в разделе «Системные настройки › Клавиатура › Диктовка» или выключите «Голос на этом Mac», чтобы использовать голос из раздела «Настройки › Голос».',
    'Verify results': 'Проверять результаты',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Проверяет экран и дерево доступности после одобренного шага перед тем, как сообщить о готовности. Только чтение: никаких лишних кликов или клавиш.',
    'Turning off Skyberga above disables all of them right away.':
      'Выключение Skyberga выше сразу отключает их все.',
    'Clear drawings': 'Очистить рисунки',
    'Skyberga could not draw that on screen.': 'Skyberga не смог нарисовать это на экране.',
    'Screen annotations are paused in this session.':
      'Пометки на экране приостановлены в этой сессии.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga не может запрашивать пароли или коды на экране.',
    'Too many annotations on screen: clear them and try again.':
      'Слишком много пометок на экране: очистите их и попробуйте снова.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga не может рисовать поверх защищённого приложения или своей панели.',
    'Instant command not recognized locally.': 'Быстрая команда не распознана локально.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga не повторил это. Скажите или введите команду целиком.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Прежний текст возвращён. Нажатия, отправленное и сохранённые файлы остаются как есть.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Здесь нет прежнего текста, который можно вернуть. Нажатия, отправку и сохранённые файлы отменить нельзя. Если приложение позволяет, нажмите ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Этот текст уже изменился, поэтому ничего не тронуто. Нажатия, отправку и сохранённые файлы отменить нельзя.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Не удалось подтвердить, что прежний текст вернулся. Проверьте экран: он может быть в другом поле.',
    'I put the setting back as it was.': 'Настройка снова такая, как была.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Пока готово. Этот Mac сам переключается между светлым и тёмным, поэтому позже всё может снова измениться.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS спрашивает, может ли Mexerica управлять System Events. Ответьте сами и попросите меня снова.',
    'That setting has changed since, so I left it as it is.':
      'Эта настройка с тех пор изменилась, поэтому я её не трогаю.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Не удалось подтвердить изменение. Проверьте на своём Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS не разрешила Mexerica это изменить. Разрешите Mexerica доступ к System Events в разделе «Системные настройки › Конфиденциальность и безопасность › Автоматизация» и попросите снова.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Эта быстрая команда недоступна на этом устройстве. Попробуйте попросить Skyberga как обычно.',
    'Switch to Act mode to run this instant command.':
      'Переключитесь в режим «Действовать», чтобы выполнить эту быструю команду.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Быстрые команды не работают в защищённых приложениях и панели Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga не понял, что нажать. Наведите мышь на кнопку или ссылку и попросите ещё раз.',
    'Which one do you mean?': 'Какой из них нужен?',
    'More than one matching label was found on screen. Be more specific.':
      'На экране найдено несколько подходящих подписей. Уточните запрос.',
    'That label or app was not found in the active window.':
      'Эта подпись или приложение не найдены в активном окне.',
    'The target changed before the click. Try the command again.':
      'Цель изменилась до клика. Повторите команду.',
    'Label click cancelled.': 'Клик по подписи отменён.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Поиск открыт. Введите запрос сами; Skyberga его не вводил.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga на паузе. Возобновите работу перед запуском команд.',
    'Only plain http or https addresses without login info can be opened.':
      'Можно открывать только обычные адреса http или https без данных для входа.',
    'Continuous wake word': 'Постоянное ожидание слова активации',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Локально слушает заданное слово активации (по умолчанию "skyberga") перед открытием запроса. Фразы до него отбрасываются, выключение звука останавливает прослушивание, а аудио никогда не сохраняется на диск.',
    'Paused: you spoke.': 'Пауза: вы заговорили.',
    'The previous action already happened; pending actions were cancelled.':
      'Предыдущее действие уже произошло; ожидающие действия отменены.',
    'Voice input is unavailable right now.': 'Голосовой ввод сейчас недоступен.',
    'On-device speech recognition is unavailable on this device.':
      'Локальное распознавание речи недоступно на этом устройстве.',
    'Say the wake word before giving a voice command.':
      'Произнесите слово активации перед голосовой командой.',
    'Retry once when unconfirmed': 'Повторить один раз без подтверждения',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Разрешает максимум одну повторную попытку простого одиночного клика, если проверка не получила данных. Никогда не повторяет другие действия или подтверждённые сбои.',
    Done: 'Готово',
    'Could not confirm it finished — check the screen.':
      'Не удалось подтвердить завершение — проверьте экран.',
    'The expected change did not appear on the target window.':
      'Ожидаемое изменение не появилось в целевом окне.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Остановлено, так как появился неожиданный диалог или окно изменилось.',
    'Stopped because a step did not produce the expected result.':
      'Остановлено, так как шаг не дал ожидаемого результата.',
  },
  ur: {
    'I couldn’t read this screen.': 'میں یہ اسکرین نہیں پڑھ سکا۔',
    'Corner browser': 'کونے کا براؤزر',
    'The corner browser is off in Skyberga settings.':
      'کونے کا براؤزر Skyberga کی ترتیبات میں بند ہے۔',
    'Skyberga Quick': 'Skyberga کوئیک',
    'Enable Skyberga Quick': 'Skyberga کوئیک آن کریں',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'نیچے دی گئی مقامی تیز خصوصیات کھولتا ہے۔ ہر اختیار مین سوئچ، محفوظ ایپس اور ایک بار کی منظوری کے تابع ہے۔',
    'Draw on screen': 'اسکرین پر نشان لگائیں',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Skyberga کو ہدف ونڈو پر تیر، باکس، کارڈ اور لکیریں بنانے دیتا ہے۔ صرف بصری: کبھی کلک، ٹائپ یا لنک نہیں کھولتا، اور محفوظ ایپس باہر رہتی ہیں۔',
    'Instant commands': 'فوری کمانڈز',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'بغیر ماڈل کے نشانات صاف کریں، روکیں یا منسوخ کریں۔ عمل کریں موڈ میں ویب پتہ یا ایپ کھولیں۔ باقی کمانڈز آپ کے منتخب کردہ AI ماڈل کو جاتی ہیں۔',
    'Navigation in Show me': 'دکھائیں موڈ میں نیویگیشن',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'دکھائیں موڈ میں ہلکی نیویگیشن کمانڈز (اسکرول، ٹیب، زوم، تلاش، پیچھے، آگے اور ریلوڈ) چلنے دیتا ہے۔ کلکس، انڈو اور ایپس یا پتے کھولنے کے لیے عمل کریں موڈ درکار ہے۔',
    'Answer out loud': 'بول کر جواب دیں',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'جب آپ بول کر کچھ مانگتے ہیں تو Skyberga اسی Mac کی آواز میں جواب بھی بولتا ہے۔ روکنے کے لیے مائیکروفون دبائیں۔ جواب ہمیشہ تحریر میں بھی آتا ہے۔',
    'Lower the sound while I talk': 'جب میں بولوں تو آواز کم کریں',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'جب Skyberga آپ کی درخواست سنتا ہے تو موسیقی اور ویڈیو کی آواز کم ہو جاتی ہے، اور فوراً بعد واپس آ جاتی ہے۔',
    'Words you say often': 'وہ الفاظ جو آپ اکثر بولتے ہیں',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'لوگوں، جگہوں اور پروجیکٹس کے نام، کوما سے الگ کر کے۔ یہ آپ کے بولنے پر اس Mac کو درست لکھنے میں مدد دیتے ہیں اور کبھی اس سے باہر نہیں جاتے۔',
    'Block Live mode': 'Live موڈ بلاک کریں',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'کسی بھی فعال Skyberga Live سیشن کو ختم کرتا ہے اور نیا شروع ہونے سے روکتا ہے۔ “اس Mac پر آواز” کام کرتی رہتی ہے۔',
    'Voice on this Mac': 'اس Mac پر آواز',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'پینل کا مائیکروفون آپ کی بات اسی Mac پر سمجھتا ہے، اور آواز کبھی اس سے باہر نہیں جاتی۔ انگریزی اور پرتگالی میں سائٹ یا ایپ کھولنے، اسکرول کرنے اور ٹیب بدلنے جیسی مختصر کمانڈز فوراً چلتی ہیں۔ بند ہونے پر یہ ترتیبات › آواز والی آواز استعمال کرتا ہے۔',
    'Answer when I say “Skyberga”': 'جب میں “Skyberga” کہوں تو جواب دیں',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'جب تک Skyberga کا پینل کھلا ہے مائیکروفون کھلا رکھتا ہے، اور “Skyberga” یا “Hey Berga” کے بعد آپ جو کہتے ہیں وہ فوراً بھیج دیا جاتا ہے۔ جب Skyberga مراحل انجام دے رہا ہو اور ایپ انگریزی یا پرتگالی میں ہو، تو صرف “stop” یا “pause” کہنے سے وہ رک جاتا ہے۔ باقی سب اسی Mac پر ضائع کر دیا جاتا ہے۔ Mac کے قریب کوئی بھی آواز مانی جاتی ہے، ویڈیو کی بھی۔',
    'Say “Skyberga” and what you want.': '“Skyberga” کہیں اور بتائیں کہ آپ کیا چاہتے ہیں۔',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'آپ کی درخواست 15 سیکنڈ سے لمبی تھی، اس لیے Skyberga نے اسے نہیں بھیجا۔ باکس میں لکھا متن دیکھیں اور خود بھیجیں۔',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'ہو سکتا ہے Skyberga نے پوری بات نہ سنی ہو، اس لیے اس نے اسے نہیں بھیجا۔ باکس میں لکھا متن دیکھیں اور خود بھیجیں۔',
    'To confirm, click the button or write “yes”.': 'تصدیق کے لیے بٹن پر کلک کریں یا “ہاں” لکھیں۔',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga نے اپنا نام سنا، لیکن کوئی درخواست نہیں سنی۔ دوبارہ “Skyberga” کہیں اور بتائیں کہ آپ کیا چاہتے ہیں۔',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'سسٹم سیٹنگز › رازداری اور سیکیورٹی میں Mexerica کو مائیکروفون اور تقریر کی شناخت استعمال کرنے کی اجازت دیں، پھر دوبارہ کوشش کریں۔',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'یہ Mac ابھی آپ کی زبان خود نہیں سمجھتا۔ اسے سسٹم سیٹنگز › کی بورڈ › ڈکٹیشن میں شامل کریں، یا ترتیبات › آواز والی آواز استعمال کرنے کے لیے “اس Mac پر آواز” بند کریں۔',
    'Verify results': 'نتائج کی تصدیق کریں',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'مکمل کہنے سے پہلے منظور شدہ قدم کے بعد اسکرین اور ایکسیسبلٹی ٹری چیک کرتا ہے۔ صرف پڑھنے کے لیے: اضافی کلکس یا کیز نہیں بھیجتا۔',
    'Turning off Skyberga above disables all of them right away.':
      'اوپر Skyberga بند کرنے سے یہ سب فوراً بند ہو جاتے ہیں۔',
    'Clear drawings': 'نشانات صاف کریں',
    'Skyberga could not draw that on screen.': 'Skyberga اسکرین پر وہ نہیں بنا سکا۔',
    'Screen annotations are paused in this session.': 'اس سیشن میں اسکرین نشانات رکے ہوئے ہیں۔',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga اسکرین پر پاس ورڈ یا کوڈ نہیں مانگ سکتا۔',
    'Too many annotations on screen: clear them and try again.':
      'اسکرین پر بہت زیادہ نشانات ہیں: انہیں صاف کر کے دوبارہ کوشش کریں۔',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga محفوظ ایپ یا اپنے پینل پر نہیں بنا سکتا۔',
    'Instant command not recognized locally.': 'فوری کمانڈ مقامی طور پر نہیں پہچانی گئی۔',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga نے اسے نہیں دہرایا۔ پوری کمانڈ بولیں یا لکھیں۔',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'میں نے پہلے والا متن واپس رکھ دیا۔ کلک، بھیجی گئی چیزیں اور محفوظ فائلیں ویسی ہی رہیں گی۔',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'یہاں واپس رکھنے کے لیے پہلے کا کوئی متن نہیں ہے۔ میں کلک، بھیجی گئی چیزیں یا محفوظ فائلیں واپس نہیں کرتا۔ اگر ایپ میں سہولت ہو تو ⌘Z دبائیں۔',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'وہ متن اب ویسا نہیں ہے جیسا میں نے چھوڑا تھا، اس لیے میں نے کچھ نہیں بدلا۔ میں کلک، بھیجی گئی چیزیں یا محفوظ فائلیں واپس نہیں کرتا۔',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'میں نے پہلے والا متن واپس رکھنے کی کوشش کی، لیکن تصدیق نہیں ہو سکی۔ اسکرین دیکھ لیں: وہ کسی دوسرے خانے میں ہو سکتا ہے۔',
    'I put the setting back as it was.': 'میں نے سیٹنگ پہلے جیسی کر دی۔',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'فی الحال ہو گیا۔ یہ Mac خود ہی لائٹ اور ڈارک کے درمیان بدلتا ہے، اس لیے بعد میں پھر بدل سکتا ہے۔',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS پوچھ رہا ہے کہ کیا Mexerica، System Events کو کنٹرول کر سکتا ہے۔ اس کا جواب آپ دیں، پھر مجھ سے دوبارہ کہیں۔',
    'That setting has changed since, so I left it as it is.':
      'وہ سیٹنگ بعد میں بدل گئی تھی، اس لیے میں نے اسے ویسے ہی رہنے دیا۔',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'میں نے بدلنے کی کوشش کی، لیکن تصدیق نہیں ہو سکی۔ اپنے Mac پر دیکھ لیں۔',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS نے Mexerica کو یہ بدلنے نہیں دیا۔ سسٹم سیٹنگز › رازداری اور سیکیورٹی › آٹومیشن میں Mexerica کے لیے System Events کی اجازت دیں، پھر دوبارہ کہیں۔',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'یہ فوری کمانڈ اس ڈیوائس پر دستیاب نہیں ہے۔ عام طریقے سے Skyberga سے کہیں۔',
    'Switch to Act mode to run this instant command.':
      'یہ فوری کمانڈ چلانے کے لیے عمل کریں موڈ پر جائیں۔',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'فوری کمانڈز محفوظ ایپ یا Skyberga پینل پر کام نہیں کر سکتیں۔',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga سمجھ نہیں سکا کہ کس پر کلک کرنا ہے۔ ماؤس کو بٹن یا لنک پر رکھیں اور دوبارہ کہیں۔',
    'Which one do you mean?': 'آپ کی مراد کون سا ہے؟',
    'More than one matching label was found on screen. Be more specific.':
      'اسکرین پر ایک سے زیادہ ملتے جلتے لیبل ملے۔ زیادہ واضح بتائیں۔',
    'That label or app was not found in the active window.':
      'وہ لیبل یا ایپ فعال ونڈو میں نہیں ملی۔',
    'The target changed before the click. Try the command again.':
      'کلک سے پہلے ہدف بدل گیا۔ کمانڈ دوبارہ آزمائیں۔',
    'Label click cancelled.': 'لیبل کلک منسوخ کر دیا گیا۔',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'تلاش کھل گئی۔ تلاش کا لفظ خود ٹائپ کریں؛ Skyberga نے نہیں لکھا۔',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga رکا ہوا ہے۔ کمانڈز چلانے سے پہلے دوبارہ شروع کریں۔',
    'Only plain http or https addresses without login info can be opened.':
      'صرف لاگ ان معلومات کے بغیر سادہ http یا https پتے کھولے جا سکتے ہیں۔',
    'Continuous wake word': 'مسلسل ویک ورڈ سننا',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'درخواست کھولنے سے پہلے مقررہ ویک ورڈ (ڈیفالٹ "skyberga") کو مقامی طور پر سنتا ہے۔ پہلے کی باتیں رد ہو جاتی ہیں، میوٹ کرنے سے سننا رک جاتا ہے اور آڈیو کبھی محفوظ نہیں ہوتی۔',
    'Paused: you spoke.': 'رکا ہوا: آپ بولے۔',
    'The previous action already happened; pending actions were cancelled.':
      'پچھلا عمل پہلے ہی ہو چکا ہے؛ باقی اعمال منسوخ کر دیے گئے۔',
    'Voice input is unavailable right now.': 'آواز کا ان پٹ ابھی دستیاب نہیں ہے۔',
    'On-device speech recognition is unavailable on this device.':
      'اس ڈیوائس پر آن ڈیوائس اسپیچ شناخت دستیاب نہیں ہے۔',
    'Say the wake word before giving a voice command.': 'وائس کمانڈ دینے سے پہلے ویک ورڈ بولیں۔',
    'Retry once when unconfirmed': 'تصدیق نہ ہونے پر ایک بار دوبارہ کوشش کریں',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'تصدیق میں کوئی ثبوت نہ ملنے پر ایک سادہ سنگل کلک کو زیادہ سے زیادہ ایک بار دوبارہ کرنے دیتا ہے۔ دیگر اعمال یا پکی ناکامیوں کو نہیں دہراتا۔',
    Done: 'ہو گیا',
    'Could not confirm it finished — check the screen.':
      'مکمل ہونے کی تصدیق نہیں ہو سکی — اسکرین چیک کریں۔',
    'The expected change did not appear on the target window.':
      'ہدف ونڈو میں متوقع تبدیلی نظر نہیں آئی۔',
    'Stopped because an unexpected dialog or window change appeared.':
      'غیر متوقع ڈائیلاگ یا ونڈو تبدیلی آنے کی وجہ سے رک گیا۔',
    'Stopped because a step did not produce the expected result.':
      'ایک قدم نے متوقع نتیجہ نہیں دیا، اس لیے رک گیا۔',
  },
  gn: {
    'I couldn’t read this screen.': 'Ndaikatúi amoñe’ẽ ko pantalla.',
    'Corner browser': 'Kundahára yképe',
    'The corner browser is off in Skyberga settings.':
      'Kundahára yképe oñembogue Skyberga ñembohekópe.',
    'Skyberga Quick': 'Skyberga Pya’e',
    'Enable Skyberga Quick': 'Emyendy Skyberga Pya’e',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Oipe’a tembiapo pya’e ko’ápe. Opa mba’e oñangareko interruptor principal, app oñangarekóva ha ñemoneĩ peteĩ jeýre.',
    'Draw on screen': 'Ehai pantállape',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Oheja Skyberga ohai flecha, káha ha tarjeta ventana ári. Hecha haguãnte: araka’eve ndoklikái, ndohaíri ha ndoipe’ái link.',
    'Instant commands': 'Jerure pya’e',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Emopotĩ ta’ãnga, epyta térã ejoko modelo’ỹre. Ejapo módope eipe’a sitio térã app. Ambue jerure oho IA modelo eiporavova’ekuépe.',
    'Navigation in Show me': 'Jeguata Ehechauka módope',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Oheja jeguata jerure (scroll, tab, zoom, jeheka) Ehechauka módope. Klik ha app jeipe’a oikotevẽ Ejapo módo.',
    'Answer out loud': 'Embohovái hatã',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Rejerure jave ne ñe’ẽme, Skyberga he’i avei mbohovái ko Mac ñe’ẽme. Ejopy micrófono emombyta hag̃ua. Mbohovái ojehai avei akóinte.',
    'Lower the sound while I talk': 'Emboguejy pe mba’epu añe’ẽ aja',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Umi purahéi ha vidéo iñe’ẽmbeguevéta Skyberga ohendu aja ne mba’ejerure, ha upéi ojevy jey.',
    'Words you say often': 'Ñe’ẽ reipurúva py’ỹi',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Tapicha, tenda ha tembiapo réra, coma-pe oñemboja’óva. Oipytyvõ ko Mac-pe ohai porã hag̃ua reñe’ẽ jave ha araka’eve nosẽi chugui.',
    'Block Live mode': 'Ejoko Live módo',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Ombopaha Skyberga Live ha ndohejavéi oñepyrũ ambue. Ñe’ẽ ko Mac-pe omba’apo gueteri.',
    'Voice on this Mac': 'Ñe’ẽ ko Mac-pe',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Pe panel micrófono nehendu ha nentende ko Mac-pe, ha pe tyapu ndosẽi chugui. Inglés ha portugués-pe, umi comando mbyky, ojepe’a haguã peteĩ sitio térã app, ojeku’e haguã ha oñemoambue haguã pestaña, oiko voi. Oñembogue jave, oipuru pe ñe’ẽ oĩva Ñemboheko › Ñe’ẽ-pe.',
    'Answer when I say “Skyberga”': 'Embohovái ha’e jave “Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Omoĩ micrófono ijurujái Skyberga panel ijurujái aja, ha pe ere va’ekue “Skyberga” térã “Hey Berga” rire oñemondo voi. Skyberga ojapo aja umi paso, app oĩramo inglés térã portugués-pe, ere rupi “stop” térã “pause” añoite opyta sapy’a. Opa ambue mba’e oñemombo ko Mac-pe. Oimeraẽ ñe’ẽ Mac ypýpe oiko, vídeo mba’e jepe.',
    'Say “Skyberga” and what you want.': 'Ere “Skyberga” ha pe reipotáva.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Ne mba’ejerure ohasa 15 segundo, upévare Skyberga nomondói. Ehecha pe jehaipyre oĩva kahápe ha emondo nde voi.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Ikatu Skyberga nohendupái, upévare nomondói. Ehecha pe jehaipyre oĩva kahápe ha emondo nde voi.',
    'To confirm, click the button or write “yes”.':
      'Remoneĩ hag̃ua, eclic pe votõre térã ehai “heẽ”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga ohendu héra, ha katu nohendúi mba’ejerure. Ere jey “Skyberga” ha pe reipotáva.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Eheja Mexerica oipuru Micrófono ha Reconocimiento de voz Sistema Ñemboheko › Privacidad & Seguridad-pe, upéi eñeha’ã jey.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Ko Mac ne’ĩra ontende ne ñe’ẽ ijeheguiete. Embojuaju Sistema Ñemboheko › Teclado › Dictado-pe, térã embogue Ñe’ẽ ko Mac-pe reipuru haguã pe ñe’ẽ oĩva Ñemboheko › Ñe’ẽ-pe.',
    'Verify results': 'Ehechajey osẽva',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Ohechajey pantálla peteĩ jehasa rire he’i mboyve oĩma. Omoñe’ẽnte: nomondói klik térã tekla extra.',
    'Turning off Skyberga above disables all of them right away.':
      'Embogue ramo Skyberga yvatépe oguepaite ko’ãva.',
    'Clear drawings': 'Emopotĩ ta’ãnga',
    'Skyberga could not draw that on screen.': 'Skyberga ndaikatúi ohaí upe pantállape.',
    'Screen annotations are paused in this session.': 'Ta’ãnga pantállape opyta ko ñemongetápe.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga ndaikatúi ojerure ñe’ẽñemi térã código pantállape.',
    'Too many annotations on screen: clear them and try again.':
      'Hetaiterei ta’ãnga pantállape: emopotĩ ha eñeha’ã jey.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga ndaikatúi ohai app oñangarekóva térã ipanel ári.',
    'Instant command not recognized locally.': 'Jerure pya’e ndojejuhúi ko’ápe.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga ndojapói jey upéva. Ere térã ehai pe jerure tuichakue.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Amoĩ jey pe jehaipyre mboyvegua. Umi clic, mba’e oñemondóva ha marandurenda oñeñongatúva opyta oĩháicha.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Ndarekói ko’ápe jehaipyre amoĩ jey hag̃ua. Nambojevýi clic, mba’e oñemondóva ni marandurenda oñeñongatúva. Pe app oheja ramo, ejopy ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Pe jehaipyre noĩvéima ahejahaguéicha, upévare namoambuéi mba’eve. Nambojevýi clic, mba’e oñemondóva ni marandurenda oñeñongatúva.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Añeha’ã amoĩ jey pe jehaipyre mboyvegua, ha katu ndaikatúi amoañete. Ehecha pe pantalla: ikatu oĩ ambue tendápe.',
    'I put the setting back as it was.': 'Amoĩ jey pe ñemboheko oĩ haguéicha.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Oĩma ko’ág̃a. Ko Mac omoambue ijehegui claro ha oscuro, upévare ikatu iñambue jey upéi.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS oporandu ikatúpa Mexerica oñangareko System Events rehe. Embohovái nde voi, upéi ejerure jey chéve.',
    'That setting has changed since, so I left it as it is.':
      'Pe ñemboheko iñambue rire, upévare aheja oĩháicha.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Añeha’ã amoambue, ha katu ndaikatúi amoañete. Ehecha nde Mac-pe.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS ndohejái Mexerica omoambue ko mba’e. Eheja System Events Mexerica-pe g̃uarã Sistema Ñemboheko › Privacidad & Seguridad › Automatización-pe, upéi ejerure jey.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Ko jerure pya’e ndaipóri ko tembiporúpe. Ejerure jepiguáicha Skyberga-pe.',
    'Switch to Act mode to run this instant command.':
      'Ehasa Ejapo módope rejapo haguã ko jerure pya’e.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Jerure pya’e ndaikatúi omba’apo app oñangarekóva térã Skyberga panel-pe.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga ndoikuaái mba’épa oikutúta. Emoĩ pe mouse votõ térã enlace ári ha ejerure jey.',
    'Which one do you mean?': 'Mávapa reipota?',
    'More than one matching label was found on screen. Be more specific.':
      'Ojejuhu hetave etiqueta ojoguáva. Ere porãve.',
    'That label or app was not found in the active window.':
      'Upe etiqueta térã app ndojejuhúi ventana aktívape.',
    'The target changed before the click. Try the command again.':
      'Hekoha oñemoambue klik mboyve. Eñeha’ã jey.',
    'Label click cancelled.': 'Klik etiquéta ojejoko.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Jeheka ojepe’a. Ehai ndejehegui; Skyberga nohaíri.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga opyta. Emyendy jey jerure mboyve.',
    'Only plain http or https addresses without login info can be opened.':
      'Ikatu ojepe’a http térã https dirección simple añoite.',
    'Continuous wake word': 'Ñe’ẽ oñepyrũva jeporu meme',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Ohendu ko’ápe ñe’ẽ oñepyrũva ("skyberga") jerure mboyve. Audio araka’eve noñeñongatúi dískope.',
    'Paused: you spoke.': 'Opyta: reñe’ẽ.',
    'The previous action already happened; pending actions were cancelled.':
      'Tembiapo mboyvegua oikóma; ambuéva ojejoko.',
    'Voice input is unavailable right now.': 'Ñe’ẽ jeike ndaipóri ko’ágã.',
    'On-device speech recognition is unavailable on this device.':
      'Ñe’ẽ jeikuaa ko tembiporúpe ndaipóri.',
    'Say the wake word before giving a voice command.': 'Ere ñe’ẽ oñepyrũva jerure ñe’ẽme mboyve.',
    'Retry once when unconfirmed': 'Eñeha’ã jey peteĩ jey ndojehecháirõ',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Oheja peteĩ jehasa jey añoite peteĩ klik simple-pe ndaipóri ramo prueba.',
    Done: 'Oĩma',
    'Could not confirm it finished — check the screen.':
      'Ndaikatúi añemoneĩ opáma — ehecha pantálla.',
    'The expected change did not appear on the target window.':
      'Ñemoambue oha’arõva ndojehechái ventánape.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Opyta ojehecha rupi diálogo térã ventana ñemoambue.',
    'Stopped because a step did not produce the expected result.':
      'Opyta peteĩ jehasa nome’ẽi rupi oha’arõva.',
  },
  de: {
    'I couldn’t read this screen.': 'Ich konnte diesen Bildschirm nicht lesen.',
    'Corner browser': 'Browser in der Ecke',
    'The corner browser is off in Skyberga settings.':
      'Der Browser in der Ecke ist in den Skyberga-Einstellungen ausgeschaltet.',
    'Skyberga Quick': 'Skyberga Schnell',
    'Enable Skyberga Quick': 'Skyberga Schnell aktivieren',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Schaltet die lokalen Schnellfunktionen unten frei. Jede Option beachtet den Hauptschalter, geschützte Apps und die einmalige Freigabe.',
    'Draw on screen': 'Auf dem Bildschirm zeichnen',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Erlaubt Skyberga, Pfeile, Rahmen, Karten und Linien über das Zielfenster zu zeichnen. Nur visuell: Es klickt, tippt oder öffnet keine Links; geschützte Apps bleiben ausgeschlossen.',
    'Instant commands': 'Sofortbefehle',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Zeichnungen löschen, pausieren, stoppen oder abbrechen ohne Modell. Im Modus Handeln eine Webadresse oder App öffnen. Andere Befehle gehen an dein gewähltes KI-Modell.',
    'Navigation in Show me': 'Navigation in Zeig mir',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Erlaubt einfache Navigationsbefehle (Scrollen, Tabs, Zoom, Suchen, Zurück, Vorwärts und Neu laden) im Modus Zeig mir. Klicks, Rückgängig und das Öffnen von Apps oder Adressen erfordern weiter Handeln.',
    'Answer out loud': 'Laut antworten',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Wenn du per Stimme fragst, spricht Skyberga die Antwort auch, mit einer Stimme dieses Macs. Drücke das Mikrofon, um sie abzubrechen. Die Antwort steht immer auch schriftlich da.',
    'Lower the sound while I talk': 'Ton leiser stellen, während ich spreche',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Musik und Videos werden leiser, während Skyberga deine Bitte hört, und danach sofort wieder lauter.',
    'Words you say often': 'Wörter, die du oft sagst',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Namen von Personen, Orten und Projekten, durch Kommas getrennt. Sie helfen diesem Mac, sie beim Sprechen richtig zu schreiben, und verlassen ihn nie.',
    'Block Live mode': 'Live-Modus blockieren',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Beendet jede aktive Skyberga-Live-Sitzung und verhindert den Start einer neuen. „Stimme auf diesem Mac“ funktioniert weiter.',
    'Voice on this Mac': 'Stimme auf diesem Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Das Mikrofon im Panel versteht dich auf diesem Mac, und der Ton verlässt ihn nie. Auf Englisch und Portugiesisch werden kurze Befehle wie eine Website oder App öffnen, scrollen und den Tab wechseln sofort ausgeführt. Ausgeschaltet nutzt es die Stimme aus Einstellungen › Stimme.',
    'Answer when I say “Skyberga”': 'Antworten, wenn ich „Skyberga“ sage',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Lässt das Mikrofon an, solange das Skyberga-Panel offen ist, und sendet sofort, was du nach „Skyberga“ oder „Hey Berga“ sagst. Während Skyberga Schritte ausführt und die App auf Englisch oder Portugiesisch eingestellt ist, reicht „stop“ oder „pause“, um es zu pausieren. Alles andere wird auf diesem Mac verworfen. Jede Stimme in der Nähe des Macs zählt, auch die aus einem Video.',
    'Say “Skyberga” and what you want.': 'Sag „Skyberga“ und was du möchtest.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Deine Anfrage war länger als 15 Sekunden, deshalb hat Skyberga sie nicht gesendet. Prüfe den Text im Feld und sende ihn selbst.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga hat vielleicht nicht alles gehört und deshalb nichts gesendet. Prüfe den Text im Feld und sende ihn selbst.',
    'To confirm, click the button or write “yes”.':
      'Klicke zum Bestätigen auf die Taste oder schreib „ja“.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga hat seinen Namen gehört, aber keine Anfrage. Sag noch einmal „Skyberga“ und was du möchtest.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Erlaube Mexerica in Systemeinstellungen › Datenschutz & Sicherheit die Nutzung von Mikrofon und Spracherkennung und versuche es erneut.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Dieser Mac versteht deine Sprache noch nicht selbst. Füge sie in Systemeinstellungen › Tastatur › Diktat hinzu oder schalte „Stimme auf diesem Mac“ aus, um die Stimme aus Einstellungen › Stimme zu nutzen.',
    'Verify results': 'Ergebnisse prüfen',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Prüft Bildschirm und Bedienungshilfen-Baum nach einem genehmigten Schritt vor der Fertigmeldung. Nur lesend: Es werden nie zusätzliche Klicks oder Tasten gesendet.',
    'Turning off Skyberga above disables all of them right away.':
      'Wenn du Skyberga oben ausschaltest, werden alle sofort deaktiviert.',
    'Clear drawings': 'Zeichnungen löschen',
    'Skyberga could not draw that on screen.':
      'Skyberga konnte das nicht auf dem Bildschirm zeichnen.',
    'Screen annotations are paused in this session.':
      'Bildschirmanmerkungen sind in dieser Sitzung pausiert.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga kann auf dem Bildschirm keine Passwörter oder Codes abfragen.',
    'Too many annotations on screen: clear them and try again.':
      'Zu viele Anmerkungen auf dem Bildschirm: Lösche sie und versuche es erneut.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga kann nicht über geschützte Apps oder das eigene Panel zeichnen.',
    'Instant command not recognized locally.': 'Sofortbefehl lokal nicht erkannt.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga hat das nicht wiederholt. Sag oder schreib den ganzen Befehl.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Der vorherige Text ist wieder da. Klicks, Gesendetes und gespeicherte Dateien bleiben, wie sie sind.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Hier gibt es keinen vorherigen Text zum Zurückholen. Klicks, Gesendetes und gespeicherte Dateien mache ich nicht rückgängig. Wenn die App es kann, drück ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Der Text ist nicht mehr so, wie ich ihn hinterlassen habe, deshalb habe ich nichts geändert. Klicks, Gesendetes und gespeicherte Dateien mache ich nicht rückgängig.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Ich wollte den vorherigen Text zurückholen, konnte es aber nicht bestätigen. Sieh auf dem Bildschirm nach: Er kann in einem anderen Feld stehen.',
    'I put the setting back as it was.': 'Ich habe die Einstellung wieder wie vorher gesetzt.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Vorerst erledigt. Dieser Mac wechselt von selbst zwischen Hell und Dunkel und kann sich später wieder ändern.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS fragt, ob Mexerica System Events steuern darf. Antworte selbst und bitte mich dann noch einmal.',
    'That setting has changed since, so I left it as it is.':
      'Die Einstellung hat sich inzwischen geändert, daher habe ich sie so gelassen.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Ich wollte es ändern, konnte es aber nicht bestätigen. Sieh auf deinem Mac nach.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS hat Mexerica diese Änderung nicht erlaubt. Erlaube System Events für Mexerica in Systemeinstellungen › Datenschutz & Sicherheit › Automation und bitte noch einmal darum.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Dieser Sofortbefehl ist auf diesem Gerät nicht verfügbar. Frag Skyberga einfach normal.',
    'Switch to Act mode to run this instant command.':
      'Wechsle in den Modus Handeln, um diesen Sofortbefehl auszuführen.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Sofortbefehle können nicht auf geschützte Apps oder das Skyberga-Panel wirken.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga wusste nicht, was angeklickt werden soll. Halte die Maus über die Schaltfläche oder den Link und bitte noch einmal darum.',
    'Which one do you mean?': 'Welches meinst du?',
    'More than one matching label was found on screen. Be more specific.':
      'Mehrere passende Beschriftungen wurden auf dem Bildschirm gefunden. Bitte genauer angeben.',
    'That label or app was not found in the active window.':
      'Diese Beschriftung oder App wurde im aktiven Fenster nicht gefunden.',
    'The target changed before the click. Try the command again.':
      'Das Ziel hat sich vor dem Klick geändert. Versuche den Befehl erneut.',
    'Label click cancelled.': 'Klick auf Beschriftung abgebrochen.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Suche geöffnet. Gib den Suchbegriff selbst ein; Skyberga hat ihn nicht eingegeben.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga ist pausiert. Fahre fort, bevor du Befehle ausführst.',
    'Only plain http or https addresses without login info can be opened.':
      'Es können nur einfache http- oder https-Adressen ohne Zugangsdaten geöffnet werden.',
    'Continuous wake word': 'Aktivierungswort dauerhaft erkennen',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Hört lokal auf das eingestellte Aktivierungswort (Standard „skyberga“), bevor eine Anfrage startet. Vorherige Wörter werden verworfen, Stummschalten stoppt das Zuhören, und Audio wird nie gespeichert.',
    'Paused: you spoke.': 'Pausiert: Du hast gesprochen.',
    'The previous action already happened; pending actions were cancelled.':
      'Die vorherige Aktion ist bereits erfolgt; offene Aktionen wurden abgebrochen.',
    'Voice input is unavailable right now.': 'Spracheingabe ist gerade nicht verfügbar.',
    'On-device speech recognition is unavailable on this device.':
      'Spracherkennung auf dem Gerät ist hier nicht verfügbar.',
    'Say the wake word before giving a voice command.':
      'Sag zuerst das Aktivierungswort, bevor du einen Sprachbefehl gibst.',
    'Retry once when unconfirmed': 'Einmal wiederholen, wenn unbestätigt',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Erlaubt höchstens eine Wiederholung eines einfachen Klicks, wenn die Prüfung keine Belege erhält. Wiederholt nie andere Aktionen oder bestätigte Fehler.',
    Done: 'Fertig',
    'Could not confirm it finished — check the screen.':
      'Abschluss konnte nicht bestätigt werden — prüfe den Bildschirm.',
    'The expected change did not appear on the target window.':
      'Die erwartete Änderung erschien nicht im Zielfenster.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Gestoppt, weil ein unerwarteter Dialog oder eine Fensteränderung auftrat.',
    'Stopped because a step did not produce the expected result.':
      'Gestoppt, weil ein Schritt nicht das erwartete Ergebnis brachte.',
  },
  pl: {
    'I couldn’t read this screen.': 'Nie udało mi się odczytać tego ekranu.',
    'Corner browser': 'Przeglądarka w rogu',
    'The corner browser is off in Skyberga settings.':
      'Przeglądarka w rogu jest wyłączona w ustawieniach Skyberga.',
    'Skyberga Quick': 'Skyberga Szybki',
    'Enable Skyberga Quick': 'Włącz Skyberga Szybki',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Odblokowuje lokalne funkcje szybkiej pracy poniżej. Każda opcja przestrzega głównego przełącznika, chronionych aplikacji i jednorazowej zgody.',
    'Draw on screen': 'Rysuj na ekranie',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Pozwala Skyberga rysować strzałki, ramki, karty i linie nad oknem docelowym. Tylko wizualnie: nie klika, nie pisze i nie otwiera linków; chronione aplikacje są wykluczone.',
    'Instant commands': 'Szybkie polecenia',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Czyść rysunki, wstrzymuj, zatrzymuj lub anuluj bez modelu. W trybie Działaj otwieraj adres web lub aplikację. Pozostałe polecenia trafiają do wybranego modelu AI.',
    'Navigation in Show me': 'Nawigacja w trybie Pokaż mi',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Pozwala na lekkie polecenia nawigacji (przewijanie, karty, zoom, szukanie, wstecz, dalej i odśwież) w trybie Pokaż mi. Kliknięcia, cofanie i otwieranie aplikacji nadal wymagają trybu Działaj.',
    'Answer out loud': 'Odpowiadaj na głos',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Gdy pytasz głosem, Skyberga także wypowiada odpowiedź głosem z tego Maca. Naciśnij mikrofon, aby ją przerwać. Odpowiedź zawsze pojawia się też na piśmie.',
    'Lower the sound while I talk': 'Ścisz dźwięk, gdy mówię',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Muzyka i filmy są cichsze, gdy Skyberga słucha Twojej prośby, a zaraz potem głośność wraca.',
    'Words you say often': 'Słowa, których często używasz',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Imiona osób, nazwy miejsc i projektów, oddzielone przecinkami. Pomagają temu Macowi poprawnie je zapisywać, gdy mówisz, i nigdy go nie opuszczają.',
    'Block Live mode': 'Zablokuj tryb Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Kończy każdą aktywną sesję Skyberga Live i zapobiega uruchamianiu kolejnej. „Głos na tym Macu” nadal działa.',
    'Voice on this Mac': 'Głos na tym Macu',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Mikrofon w panelu rozumie Cię na tym Macu, a dźwięk nigdy go nie opuszcza. Po angielsku i portugalsku krótkie polecenia, takie jak otwarcie strony lub aplikacji, przewijanie i zmiana karty, wykonują się od razu. Po wyłączeniu używa głosu z Ustawienia › Głos.',
    'Answer when I say “Skyberga”': 'Odpowiadaj, gdy powiem „Skyberga”',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Trzyma mikrofon włączony, dopóki panel Skyberga jest otwarty, i od razu wysyła to, co powiesz po „Skyberga” lub „Hey Berga”. Gdy Skyberga wykonuje kroki, a aplikacja jest po angielsku lub portugalsku, wystarczy powiedzieć „stop” lub „pause”, aby go wstrzymać. Cała reszta jest usuwana na tym Macu. Liczy się każdy głos w pobliżu Maca, nawet z filmu.',
    'Say “Skyberga” and what you want.': 'Powiedz „Skyberga” i czego chcesz.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Twoja prośba trwała ponad 15 sekund, więc Skyberga jej nie wysłał. Sprawdź tekst w polu i wyślij go samodzielnie.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Skyberga mógł nie usłyszeć wszystkiego, więc tego nie wysłał. Sprawdź tekst w polu i wyślij go samodzielnie.',
    'To confirm, click the button or write “yes”.':
      'Aby potwierdzić, kliknij przycisk lub napisz „tak”.',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga usłyszał swoje imię, ale nie usłyszał prośby. Powiedz jeszcze raz „Skyberga” i czego chcesz.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Zezwól Mexerica na używanie mikrofonu i rozpoznawania mowy w Ustawienia systemowe › Prywatność i ochrona, a potem spróbuj ponownie.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Ten Mac nie rozumie jeszcze samodzielnie Twojego języka. Dodaj go w Ustawienia systemowe › Klawiatura › Dyktowanie albo wyłącz „Głos na tym Macu”, aby używać głosu z Ustawienia › Głos.',
    'Verify results': 'Sprawdzaj wyniki',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Sprawdza ekran i drzewo dostępności po zatwierdzonym kroku przed zgłoszeniem gotowości. Tylko odczyt: nigdy nie wysyła dodatkowych kliknięć ani klawiszy.',
    'Turning off Skyberga above disables all of them right away.':
      'Wyłączenie Skyberga powyżej od razu wyłącza je wszystkie.',
    'Clear drawings': 'Wyczyść rysunki',
    'Skyberga could not draw that on screen.': 'Skyberga nie mógł tego narysować na ekranie.',
    'Screen annotations are paused in this session.':
      'Adnotacje na ekranie są wstrzymane w tej sesji.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga nie może prosić o hasła ani kody na ekranie.',
    'Too many annotations on screen: clear them and try again.':
      'Za dużo adnotacji na ekranie: wyczyść je i spróbuj ponownie.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga nie może rysować nad chronioną aplikacją ani własnym panelem.',
    'Instant command not recognized locally.': 'Szybkie polecenie nie zostało rozpoznane lokalnie.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga tego nie powtórzył. Powiedz lub wpisz całe polecenie.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Poprzedni tekst wrócił na miejsce. Kliknięcia, wysłane rzeczy i zapisane pliki pozostają bez zmian.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Nie mam tu poprzedniego tekstu do przywrócenia. Nie cofam kliknięć, wysyłania ani zapisanych plików. Jeśli aplikacja na to pozwala, naciśnij ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Ten tekst wygląda już inaczej, więc nic nie zostało zmienione. Nie cofam kliknięć, wysyłania ani zapisanych plików.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Nie udało się potwierdzić, że poprzedni tekst wrócił. Sprawdź ekran: może być w innym polu.',
    'I put the setting back as it was.': 'Ustawienie jest znowu takie jak wcześniej.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Na razie gotowe. Ten Mac sam przełącza się między jasnym a ciemnym, więc później może się to znowu zmienić.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS pyta, czy Mexerica może sterować System Events. Odpowiedz samodzielnie, a potem poproś mnie ponownie.',
    'That setting has changed since, so I left it as it is.':
      'To ustawienie zmieniło się później, więc zostało bez zmian.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Nie udało się potwierdzić zmiany. Sprawdź na swoim Macu.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS nie pozwolił Mexerica tego zmienić. Zezwól Mexerica na System Events w Ustawienia systemowe › Prywatność i ochrona › Automatyzacja, a potem poproś ponownie.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'To szybkie polecenie jest niedostępne na tym urządzeniu. Poproś Skyberga normalnie.',
    'Switch to Act mode to run this instant command.':
      'Przełącz się w tryb Działaj, aby uruchomić to szybkie polecenie.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Szybkie polecenia nie mogą działać na chronionej aplikacji ani panelu Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga nie wiedział, co kliknąć. Ustaw mysz na przycisku lub linku i poproś jeszcze raz.',
    'Which one do you mean?': 'Który masz na myśli?',
    'More than one matching label was found on screen. Be more specific.':
      'Znaleziono więcej niż jedną pasującą etykietę na ekranie. Doprecyzuj.',
    'That label or app was not found in the active window.':
      'Nie znaleziono tej etykiety ani aplikacji w aktywnym oknie.',
    'The target changed before the click. Try the command again.':
      'Cel zmienił się przed kliknięciem. Spróbuj ponownie.',
    'Label click cancelled.': 'Kliknięcie etykiety anulowane.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Otwarto wyszukiwanie. Wpisz frazę samodzielnie; Skyberga jej nie wpisał.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga jest wstrzymany. Wznów przed wydaniem poleceń.',
    'Only plain http or https addresses without login info can be opened.':
      'Można otwierać tylko zwykłe adresy http lub https bez danych logowania.',
    'Continuous wake word': 'Ciągłe nasłuchiwanie słowa wybudzania',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Nasłuchuje lokalnie ustawionego słowa wybudzania (domyślnie „skyberga”) przed otwarciem prośby. Wcześniejsze słowa są odrzucane, wyciszenie zatrzymuje nasłuch, a dźwięk nigdy nie jest zapisywany.',
    'Paused: you spoke.': 'Wstrzymano: powiedziałeś coś.',
    'The previous action already happened; pending actions were cancelled.':
      'Poprzednie działanie już nastąpiło; oczekujące działania zostały anulowane.',
    'Voice input is unavailable right now.': 'Wprowadzanie głosowe jest teraz niedostępne.',
    'On-device speech recognition is unavailable on this device.':
      'Rozpoznawanie mowy na urządzeniu jest tu niedostępne.',
    'Say the wake word before giving a voice command.':
      'Wypowiedz słowo wybudzania przed wydaniem polecenia głosowego.',
    'Retry once when unconfirmed': 'Ponów raz bez potwierdzenia',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Pozwala na najwyżej jedną powtórkę prostego kliknięcia, gdy weryfikacja nie znajdzie dowodów. Nigdy nie ponawia innych działań ani potwierdzonych błędów.',
    Done: 'Gotowe',
    'Could not confirm it finished — check the screen.':
      'Nie udało się potwierdzić zakończenia — sprawdź ekran.',
    'The expected change did not appear on the target window.':
      'Oczekiwana zmiana nie pojawiła się w oknie docelowym.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Zatrzymano, ponieważ pojawiło się nieoczekiwane okno lub zmiana.',
    'Stopped because a step did not produce the expected result.':
      'Zatrzymano, ponieważ krok nie dał oczekiwanego wyniku.',
  },
  uk: {
    'I couldn’t read this screen.': 'Не вдалося прочитати цей екран.',
    'Corner browser': 'Браузер у кутку',
    'The corner browser is off in Skyberga settings.':
      'Браузер у кутку вимкнено в налаштуваннях Skyberga.',
    'Skyberga Quick': 'Skyberga Швидкий',
    'Enable Skyberga Quick': 'Увімкнути Skyberga Швидкий',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Відкриває локальні швидкі функції нижче. Кожен параметр підкоряється головному перемикачу, захищеним застосункам і одноразовому дозволу.',
    'Draw on screen': 'Малювати на екрані',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Дозволяє Skyberga малювати стрілки, рамки, картки й лінії поверх цільового вікна. Лише візуально: не натискає, не друкує й не відкриває посилання; захищені застосунки виключені.',
    'Instant commands': 'Швидкі команди',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Очищайте малюнки, ставте на паузу, зупиняйте або скасовуйте без моделі. У режимі «Діяти» відкривайте вебадресу або застосунок. Інші команди йдуть до обраної вами моделі ШІ.',
    'Navigation in Show me': 'Навігація в режимі «Покажи мені»',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Дозволяє легкі команди навігації (прокручування, вкладки, масштаб, пошук, назад, уперед і оновлення) у режимі «Покажи мені». Кліки, скасування й відкриття застосунків потребують режиму «Діяти».',
    'Answer out loud': 'Відповідати вголос',
    'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.':
      'Коли ви питаєте голосом, Skyberga також промовляє відповідь голосом цього Mac. Натисніть мікрофон, щоб перервати. Відповідь завжди з’являється і в письмовому вигляді.',
    'Lower the sound while I talk': 'Стишувати звук, поки я говорю',
    'Music and videos get quieter while Skyberga listens to your request, and go back right after.':
      'Музика й відео стають тихішими, поки Skyberga слухає ваше прохання, а одразу після цього гучність повертається.',
    'Words you say often': 'Слова, які ви часто кажете',
    'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.':
      'Імена людей, назви місць і проєктів через кому. Вони допомагають цьому Mac правильно записувати їх, коли ви говорите, і ніколи його не залишають.',
    'Block Live mode': 'Заблокувати режим Live',
    'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.':
      'Завершує будь-яку активну сесію Skyberga Live і не дає почати нову. «Голос на цьому Mac» працює далі.',
    'Voice on this Mac': 'Голос на цьому Mac',
    'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.':
      'Мікрофон на панелі розуміє вас прямо на цьому Mac, і звук ніколи його не залишає. Англійською та португальською короткі команди, як-от відкрити сайт чи програму, прокрутити сторінку або змінити вкладку, виконуються одразу. Якщо вимкнути, використовується голос із розділу «Налаштування › Голос».',
    'Answer when I say “Skyberga”': 'Відповідати, коли я кажу «Skyberga»',
    'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.':
      'Тримає мікрофон увімкненим, доки відкрита панель Skyberga, і одразу надсилає те, що ви кажете після «Skyberga» або «Hey Berga». Поки Skyberga виконує кроки, а мова застосунку — англійська або португальська, досить сказати «stop» або «pause», щоб призупинити його. Усе інше видаляється на цьому Mac. Підійде будь-який голос поруч із Mac, навіть із відео.',
    'Say “Skyberga” and what you want.': 'Скажіть «Skyberga» і що вам потрібно.',
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.':
      'Ваш запит тривав понад 15 секунд, тому Skyberga його не надіслав. Перевірте текст у полі й надішліть його самі.',
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.':
      'Можливо, Skyberga почув не все, тому не надіслав. Перевірте текст у полі й надішліть його самі.',
    'To confirm, click the button or write “yes”.':
      'Щоб підтвердити, натисніть кнопку або напишіть «так».',
    'Skyberga heard its name but no request. Say “Skyberga” again and what you want.':
      'Skyberga почув своє ім’я, але не почув запиту. Ще раз скажіть «Skyberga» і що вам потрібно.',
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.':
      'Дозвольте Mexerica використовувати мікрофон і розпізнавання мовлення в розділі «Системні параметри › Приватність і безпека» та спробуйте ще раз.',
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.':
      'Цей Mac поки не розуміє вашу мову самостійно. Додайте її в розділі «Системні параметри › Клавіатура › Диктування» або вимкніть «Голос на цьому Mac», щоб використовувати голос із розділу «Налаштування › Голос».',
    'Verify results': 'Перевіряти результати',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Перевіряє екран і дерево доступності після схваленого кроку перед звітом про завершення. Лише читання: жодних зайвих кліків чи клавіш.',
    'Turning off Skyberga above disables all of them right away.':
      'Вимкнення Skyberga вище одразу вимикає їх усі.',
    'Clear drawings': 'Очистити малюнки',
    'Skyberga could not draw that on screen.': 'Skyberga не зміг намалювати це на екрані.',
    'Screen annotations are paused in this session.': 'Позначки на екрані призупинено в цій сесії.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga не може просити паролі чи коди на екрані.',
    'Too many annotations on screen: clear them and try again.':
      'Забагато позначок на екрані: очистьте їх і спробуйте знову.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga не може малювати поверх захищеного застосунку або власної панелі.',
    'Instant command not recognized locally.': 'Швидку команду не розпізнано локально.',
    'Skyberga did not repeat that. Say or type the whole command.':
      'Skyberga не повторив це. Скажіть або введіть команду повністю.',
    'I put the earlier text back. Clicks, sends and saved files stay as they are.':
      'Попередній текст повернуто. Натискання, надіслане та збережені файли залишаються як є.',
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.':
      'Тут немає попереднього тексту, який можна повернути. Натискання, надсилання та збережені файли скасувати не можна. Якщо програма дозволяє, натисніть ⌘Z.',
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.':
      'Цей текст уже змінився, тому нічого не змінено. Натискання, надсилання та збережені файли скасувати не можна.',
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.':
      'Не вдалося підтвердити, що попередній текст повернувся. Перевірте екран: він може бути в іншому полі.',
    'I put the setting back as it was.': 'Налаштування знову таке, як було.',
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.':
      'Поки що готово. Цей Mac сам перемикається між світлим і темним, тож згодом усе може знову змінитися.',
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.':
      'macOS запитує, чи може Mexerica керувати System Events. Дайте відповідь самі й попросіть мене ще раз.',
    'That setting has changed since, so I left it as it is.':
      'Це налаштування відтоді змінилося, тож я його не чіпаю.',
    'I tried to change it, but could not confirm it. Check it on your Mac.':
      'Не вдалося підтвердити зміну. Перевірте на своєму Mac.',
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.':
      'macOS не дозволила Mexerica це змінити. Дозвольте Mexerica доступ до System Events у розділі «Системні параметри › Приватність і безпека › Автоматизація» і попросіть ще раз.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Ця швидка команда недоступна на цьому пристрої. Попросіть Skyberga звичайним способом.',
    'Switch to Act mode to run this instant command.':
      'Перемкніться в режим «Діяти», щоб виконати цю швидку команду.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Швидкі команди не працюють у захищених застосунках і панелі Skyberga.',
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.':
      'Skyberga не зрозумів, що натиснути. Наведіть мишу на кнопку або посилання й попросіть ще раз.',
    'Which one do you mean?': 'Який із них потрібен?',
    'More than one matching label was found on screen. Be more specific.':
      'На екрані знайдено кілька відповідних підписів. Уточніть запит.',
    'That label or app was not found in the active window.':
      'Цього підпису або застосунку не знайдено в активному вікні.',
    'The target changed before the click. Try the command again.':
      'Ціль змінилася до кліку. Спробуйте команду ще раз.',
    'Label click cancelled.': 'Клік за підписом скасовано.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Пошук відкрито. Введіть запит самостійно; Skyberga його не писав.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga на паузі. Відновіть роботу перед запуском команд.',
    'Only plain http or https addresses without login info can be opened.':
      'Можна відкривати лише звичайні адреси http або https без даних входу.',
    'Continuous wake word': 'Постійне очікування слова активації',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Локально слухає задане слово активації (за замовчуванням «skyberga») перед відкриттям запиту. Попередні слова відкидаються, вимкнення звуку зупиняє прослуховування, а аудіо ніколи не зберігається.',
    'Paused: you spoke.': 'Пауза: ви заговорили.',
    'The previous action already happened; pending actions were cancelled.':
      'Попередня дія вже відбулася; очікувані дії скасовано.',
    'Voice input is unavailable right now.': 'Голосовий ввід зараз недоступний.',
    'On-device speech recognition is unavailable on this device.':
      'Локальне розпізнавання мовлення недоступне на цьому пристрої.',
    'Say the wake word before giving a voice command.':
      'Скажіть слово активації перед голосовою командою.',
    'Retry once when unconfirmed': 'Повторити один раз без підтвердження',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Дозволяє щонайбільше одну повторну спробу простого кліку, якщо перевірка не отримала доказів. Ніколи не повторює інші дії або підтверджені збої.',
    Done: 'Готово',
    'Could not confirm it finished — check the screen.':
      'Не вдалося підтвердити завершення — перевірте екран.',
    'The expected change did not appear on the target window.':
      'Очікувана зміна не з’явилася в цільовому вікні.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Зупинено, бо з’явилося неочікуване вікно або зміна.',
    'Stopped because a step did not produce the expected result.':
      'Зупинено, бо крок не дав очікуваного результату.',
  },
}

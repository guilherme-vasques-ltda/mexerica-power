// The Skyberga settings page in the other eight app languages, keyed by the English text.
// pt-BR lives beside each key in the other copy files; English is the key itself. See `copy.ts`.
// The word "password" here is interface text about password fields, never a credential.
/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords */
import type { Locale } from '../../i18n/languages.ts'

export const SETTINGS_KEYS = [
  'Use Skyberga on this Mac',
  'Turns on the floating panel and the pointing shortcut.',
  'Allow the modes that act',
  'Listen while you point',
  'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.',
  'Skyberga',
  'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.',
  'Point and Ask',
  'Bring focus to Skyberga',
  'Shortcuts',
  'Combinations with Control + Option are not accepted: they belong to VoiceOver.',
  'Hold the keys, point, and release.',
  'Puts the keyboard in the panel: on the approval card, if there is one.',
  'Esc twice, from any app. This one is fixed.',
  'I could not load these settings.',
  'I could not save that. Nothing changed.',
  'Loading…',
  'General',
  'Protected apps',
  'In these apps Skyberga does not read the screen, point or act, in any mode.',
  'Quick decisions (Jev)',
  'Helps Skyberga choose between similar buttons on the screen.',
  'TypeSafe key',
  'Add the TypeSafe key',
  'Replace the TypeSafe key',
  'OpenRouter key',
  'Add the OpenRouter key',
  'Replace the OpenRouter key',
  'Gemini key',
  'Add the Gemini key',
  'Replace the Gemini key',
  'OpenAI key',
  'Add the OpenAI key',
  'Replace the OpenAI key',
  'Saved in the macOS Keychain. It is never shown again.',
  'Using the key already saved in Mexerica.',
  'The key saved in Mexerica is no longer there. No other key is used in its place.',
  'No key saved.',
  'Button “Send to Ana Souza”',
  'Button “Send to ▮▮▮▮”',
  'Button “Export PDF”',
  'Link “Contract 123.456.789-00”',
  'Link “▮▮▮▮”',
  'On this Mac',
  'What is sent',
  'Send screen labels to Jev',
  'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.',
  'Allow sending screen labels to Jev?',
  'Allow',
  'Not now',
  'Hide the example',
  'See an example of what is sent',
  'No answer',
  'Key refused',
  'Key missing',
  'Monthly limit reached',
  'Your permission is missing',
  'Connection working · {model} answered in {ms} ms',
  'Gemini Decision 2',
  'Connection working · answered in {ms} ms',
  '{reason} · {code}',
  'Testing…',
  'Test connection',
  'Always protected',
  'They come with Mexerica and cannot be removed.',
  'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.',
  'Always protected, cannot be removed',
  'Show fewer',
  'See all {n} apps',
  'It also applies to any password field, in any app.',
  'Learn more',
  'Show less',
  'Mexerica Cloud',
  'TypeSafe',
  'OpenRouter',
  'Gemini Decisions',
  'Gemini',
  'OpenAI Decisions',
  'OpenAI',
  'Only on this Mac',
  'Jev source: {source}, off. Only on this Mac.',
  'Mexerica already has a Gemini key saved.',
  'The Antigravity subscription sign-in does not include the Decisions API.',
  'Mexerica already has an OpenAI key saved.',
  'The Codex subscription sign-in does not include the Decisions API.',
  'no key is saved',
  'the key saved in Mexerica is no longer there',
  'the key was refused',
  'the monthly limit was reached',
  'there was no answer',
  'In use now: only this Mac',
  'Jev is off until you allow sending screen labels. You chose {source} for when you do.',
  'You chose {source}, but {reason}. No other source steps in.',
  'In use now: {source}',
  'Missing: {missing}.',
  'The key is missing. Live does not start without it, and no other credential is used.',
  'Chosen, without permission: {provider} {source}, with {media}.',
  'Ready: {provider} {source}, with {media}.',
  'Space',
  'Control + Option belongs to VoiceOver. Choose another combination.',
  'Use at least two modifiers, or one modifier and a key.',
  'That key is reserved.',
  'macOS already uses that combination.',
  'Already in use by “{name}”.',
  'Nothing was changed.',
  'Try again',
  'Skyberga settings are not available here',
  'Skyberga is not available here',
  'This window is not connected to Mexerica on this Mac. Nothing is running.',
  'Close',
  'Shortcut for {name}: {keys}',
  'Change',
  'Protected by you',
  'You have not added any app yet.',
  'Add app',
  'I could not read this month’s spending.',
  'No silent switching.',
  'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.',
  'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.',
  'Jev source',
  'Included in your plan, with a spending limit per person.',
  'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.',
  'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.',
  'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.',
  'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.',
  'Chosen, not in use',
  'the provider',
  'where the credential comes from',
  'voice or screen',
  'Live mode',
  'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.',
  'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.',
  'Voice|live',
  'Your microphone goes live while Live mode is on, and the answer is spoken.',
  'Screen|live',
  'Your screen goes at up to 1 frame per second, only when it changes.',
  'Live provider',
  'Gemini Live',
  'Voice conversation by Google, with the screen at up to 1 frame per second.',
  'OpenAI Realtime',
  'Voice conversation by OpenAI, with the screen at up to 1 frame per second.',
  'Live credential',
  'Mexerica Cloud|live',
  'Mexerica Cloud issues a temporary credential. You need no key.',
  'Own key|live',
  'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.',
  'Allow Live mode',
  'Choose the provider, the credential and what goes live first.',
  'In use now',
  'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.',
  'Press the new combination…',
  'Save',
  'Cancel',
  'Remove {app}',
  '{app} is already on your list.',
  '{app} is no longer protected by you.',
  'Undo',
  '{app} is already always protected.',
  'The key is missing. Until then Skyberga decides only with what this Mac resolves.',
  'Add key',
  'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.',
  'Model',
  'Type the key in the Mexerica window that opened.',
  'Replace',
  '{spent} of {cap} this month',
  'Spending this month',
  'OpenRouter model',
  'Jev (TypeSafe)',
  'Use the key already saved in Mexerica',
  'Stop using the key saved in Mexerica',
  'Stop using it',
  'Give the permission below first.',
  'It is used only while the permission below is on.',
  'Add a key of your own, or use Mexerica Cloud.',
  'Use Mexerica Cloud',
  'through Mexerica Cloud',
  'microphone only',
  'At least one of the two stays on.',
  'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.',
  'microphone and screen',
  'Choose the provider to see its key.',
  'with your own key',
  'screen only',
  'Allow sending live to {provider}?',
  'Goes live: {media}. To: {provider}, {source}.',
  'Protected apps and password fields pause everything.',
  'Jev source: {source}',
] as const

type SettingsTable = Record<(typeof SETTINGS_KEYS)[number], string>

export const SETTINGS_LOCALES: Record<Exclude<Locale, 'en' | 'pt-BR'>, SettingsTable> = {
  es: {
    'Use Skyberga on this Mac': 'Usar Skyberga en este Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Activa el panel flotante y el atajo para señalar.',
    'Allow the modes that act': 'Permitir los modos que actúan',
    'Listen while you point': 'Escuchar mientras señalas',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Con el atajo pulsado, lo que dices se convierte en el texto de la pregunta. No se envía nada antes de que lo revises.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Te muestra en la pantalla dónde hacer clic y, si lo permites, actúa por ti en este Mac. El control siempre es tuyo.',
    'Point and Ask': 'Señalar y Pedir',
    'Bring focus to Skyberga': 'Llevar el foco a Skyberga',
    Shortcuts: 'Atajos',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'No se aceptan combinaciones con Control + Opción: pertenecen a VoiceOver.',
    'Hold the keys, point, and release.': 'Mantén las teclas, señala y suelta.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Lleva el teclado al panel: a la tarjeta de aprobación, si hay una.',
    'Esc twice, from any app. This one is fixed.':
      'Esc dos veces, desde cualquier app. Este es fijo.',
    'I could not load these settings.': 'No pude cargar estos ajustes.',
    'I could not save that. Nothing changed.': 'No pude guardarlo. No cambió nada.',
    'Loading…': 'Cargando…',
    General: 'General',
    'Protected apps': 'Apps protegidas',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'En estas apps Skyberga no lee la pantalla, no señala ni actúa, en ningún modo.',
    'Quick decisions (Jev)': 'Decisiones rápidas',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Ayuda a Skyberga a elegir entre botones parecidos en la pantalla.',
    'TypeSafe key': 'Clave de TypeSafe',
    'Add the TypeSafe key': 'Añadir la clave de TypeSafe',
    'Replace the TypeSafe key': 'Cambiar la clave de TypeSafe',
    'OpenRouter key': 'Clave de OpenRouter',
    'Add the OpenRouter key': 'Añadir la clave de OpenRouter',
    'Replace the OpenRouter key': 'Cambiar la clave de OpenRouter',
    'Gemini key': 'Clave de Google',
    'Add the Gemini key': 'Añadir la clave de Google',
    'Replace the Gemini key': 'Cambiar la clave de Google',
    'OpenAI key': 'Clave de OpenAI',
    'Add the OpenAI key': 'Añadir la clave de OpenAI',
    'Replace the OpenAI key': 'Cambiar la clave de OpenAI',
    'Saved in the macOS Keychain. It is never shown again.': 'Guardada en el Llavero de este Mac.',
    'Using the key already saved in Mexerica.': 'Usando la clave ya guardada en Conecta tu IA.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'La clave guardada en Mexerica ya no está. No se usa ninguna otra en su lugar.',
    'No key saved.': 'No hay ninguna clave guardada.',
    'Button “Send to Ana Souza”': 'Botón “Enviar a Ana Souza”',
    'Button “Send to ▮▮▮▮”': 'Botón “Enviar a ▮▮▮▮”',
    'Button “Export PDF”': 'Botón “Exportar PDF”',
    'Link “Contract 123.456.789-00”': 'Enlace “Contrato 123.456.789-00”',
    'Link “▮▮▮▮”': 'Enlace “▮▮▮▮”',
    'On this Mac': 'En este Mac',
    'What is sent': 'Lo que se envía',
    'Send screen labels to Jev': 'Enviar los nombres de los botones de la pantalla',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Solo salen palabras comunes de botones y menús de una lista fija de Mexerica, con el tipo de cada control y la acción pedida. Cualquier otro texto, como nombres, números y títulos, se tapa antes.',
    'Allow sending screen labels to Jev?':
      '¿Permitir el envío de los nombres de los botones de la pantalla?',
    Allow: 'Permitir',
    'Not now': 'Ahora no',
    'Hide the example': 'Ocultar el ejemplo',
    'See an example of what is sent': 'Ver un ejemplo de lo que se envía',
    'No answer': 'Sin respuesta',
    'Key refused': 'Clave rechazada',
    'Key missing': 'Falta la clave',
    'Monthly limit reached': 'Límite del mes alcanzado',
    'Your permission is missing': 'Falta tu permiso',
    'Connection working · {model} answered in {ms} ms':
      'Conexión funcionando · {model} respondió en {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Conexión funcionando · respondió en {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Probando…',
    'Test connection': 'Probar conexión',
    'Always protected': 'Siempre protegidas',
    'They come with Mexerica and cannot be removed.': 'Vienen con Mexerica y no se pueden quitar.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'La lista de apps siempre protegidas no llegó de Mexerica. Cierra Ajustes y ábrelos de nuevo.',
    'Always protected, cannot be removed': 'Siempre protegida, no se puede quitar',
    'Show fewer': 'Mostrar menos',
    'See all {n} apps': 'Ver las {n} apps',
    'It also applies to any password field, in any app.':
      'También vale para cualquier campo de contraseña, en cualquier app.',
    'Learn more': 'Más información',
    'Show less': 'Mostrar menos',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Solo en este Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Decisiones rápidas: {source}, desactivadas. Solo en este Mac.',
    'Mexerica already has a Gemini key saved.':
      'Ya guardaste una clave de Google en Conecta tu IA.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'El inicio de sesión de la suscripción de Antigravity no sirve aquí.',
    'Mexerica already has an OpenAI key saved.':
      'Ya guardaste una clave de OpenAI en Conecta tu IA.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'El inicio de sesión de la suscripción de Codex no sirve aquí.',
    'no key is saved': 'no hay ninguna clave guardada',
    'the key saved in Mexerica is no longer there': 'la clave guardada en Mexerica ya no está',
    'the key was refused': 'la clave fue rechazada',
    'the monthly limit was reached': 'se alcanzó el límite del mes',
    'there was no answer': 'no hubo respuesta',
    'In use now: only this Mac': 'En uso ahora: solo este Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Las decisiones rápidas están desactivadas hasta que permitas enviar los nombres de los botones. Elegiste {source} para cuando lo permitas.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Elegiste {source}, pero {reason}. Ninguna otra opción entra en su lugar.',
    'In use now: {source}': 'En uso ahora: {source}',
    'Missing: {missing}.': 'Falta: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Falta la clave. Añade una para usar el Modo Live.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Elegido, sin permiso: {provider} {source}, con {media}.',
    'Ready: {provider} {source}, with {media}.': 'Listo: {provider} {source}, con {media}.',
    Space: 'Espacio',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Opción pertenece a VoiceOver. Elige otra combinación.',
    'Use at least two modifiers, or one modifier and a key.':
      'Usa al menos dos modificadores, o un modificador y una tecla.',
    'That key is reserved.': 'Esa tecla está reservada.',
    'macOS already uses that combination.': 'macOS ya usa esa combinación.',
    'Already in use by “{name}”.': 'Ya la usa “{name}”.',
    'Nothing was changed.': 'No se cambió nada.',
    'Try again': 'Intentar de nuevo',
    'Skyberga settings are not available here': 'Los ajustes de Skyberga no están disponibles aquí',
    'Skyberga is not available here': 'Skyberga no está disponible aquí',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Esta ventana no está conectada a Mexerica en este Mac. No hay nada en marcha.',
    Close: 'Cerrar',
    'Shortcut for {name}: {keys}': 'Atajo de {name}: {keys}',
    Change: 'Cambiar',
    'Protected by you': 'Protegidas por ti',
    'You have not added any app yet.': 'Todavía no añadiste ninguna app.',
    'Add app': 'Añadir app',
    'I could not read this month’s spending.': 'No pude leer el gasto de este mes.',
    'No silent switching.': 'Nada cambia solo.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Si la opción elegida falla, Skyberga lo avisa en el panel y sigue sin esa ayuda, deteniéndose si tiene dudas. Nunca cambia de opción por su cuenta.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Esta ayuda solo elige entre botones parecidos. Puede pedir más cuidado o no opinar, pero nunca permite lo que está prohibido. Sin tu permiso, Skyberga decide solo con lo que resuelve este Mac.',
    'Jev source': 'Quién ayuda a decidir',
    'Included in your plan, with a spending limit per person.':
      'Incluido en tu plan, con límite de gasto por persona.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Tu clave de TypeSafe. Se queda solo en el Llavero de este Mac, y TypeSafe te cobra a ti.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Tu clave de OpenRouter. Se queda solo en el Llavero de este Mac, y OpenRouter te cobra a ti.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Tu clave de Google AI Studio. Tiene uso gratuito y responde rápido.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Tu clave de OpenAI. OpenAI te cobra a ti.',
    'Chosen, not in use': 'Elegida, sin usar',
    'the provider': 'el proveedor',
    'where the credential comes from': 'de dónde viene la clave',
    'voice or screen': 'voz o pantalla',
    'Live mode': 'Modo Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Voz y pantalla en tiempo real, con un proveedor que tú eliges. Las apps protegidas y los campos de contraseña lo pausan todo.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Si el proveedor falla, Live se detiene y avisa. Skyberga nunca cambia de proveedor ni de clave por su cuenta.',
    'Voice|live': 'Voz',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Tu micrófono va en directo mientras el Modo Live está activado, y la respuesta llega hablada.',
    'Screen|live': 'Pantalla',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Tu pantalla va a hasta 1 fotograma por segundo, solo cuando cambia.',
    'Live provider': 'Proveedor de Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Conversación por voz de Google, con la pantalla a hasta 1 fotograma por segundo.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Conversación por voz de OpenAI, con la pantalla a hasta 1 fotograma por segundo.',
    'Live credential': 'Clave usada',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Incluido en Mexerica Cloud. No necesitas clave.',
    'Own key|live': 'Clave propia',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Tu clave del proveedor elegido, guardada en el Llavero de macOS. El proveedor te cobra a ti.',
    'Allow Live mode': 'Permitir el Modo Live',
    'Choose the provider, the credential and what goes live first.':
      'Elige primero el proveedor, la clave y lo que va en directo.',
    'In use now': 'En uso ahora',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Grabando el atajo de {name}. Pulsa la nueva combinación, o Esc para cancelar.',
    'Press the new combination…': 'Pulsa la nueva combinación…',
    Save: 'Guardar',
    Cancel: 'Cancelar',
    'Remove {app}': 'Quitar {app}',
    '{app} is already on your list.': '{app} ya está en tu lista.',
    '{app} is no longer protected by you.': '{app} ya no está protegida por ti.',
    Undo: 'Deshacer',
    '{app} is already always protected.': '{app} ya está siempre protegida.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Falta la clave. Hasta entonces Skyberga decide solo con lo que resuelve este Mac.',
    'Add key': 'Añadir clave',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'La clave se pega en una ventana aparte y va directa al Llavero de este Mac, sin pasar por esta pantalla.',
    Model: 'Modelo',
    'Type the key in the Mexerica window that opened.': 'Pega la clave en la ventana que se abrió.',
    Replace: 'Cambiar',
    '{spent} of {cap} this month': '{spent} de {cap} este mes',
    'Spending this month': 'Gasto de este mes',
    'OpenRouter model': 'Modelo de OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Usar la clave ya guardada',
    'Stop using the key saved in Mexerica': 'Dejar de usar la clave guardada en Mexerica',
    'Stop using it': 'Dejar de usarla',
    'Give the permission below first.': 'Da primero el permiso de abajo.',
    'It is used only while the permission below is on.':
      'Solo se usa mientras el permiso de abajo esté activado.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Añade una clave propia, o usa Mexerica Cloud.',
    'Use Mexerica Cloud': 'Usar Mexerica Cloud',
    'through Mexerica Cloud': 'a través de Mexerica Cloud',
    'microphone only': 'solo micrófono',
    'At least one of the two stays on.': 'Al menos uno de los dos sigue activado.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Vale solo para lo elegido arriba. Si algo cambia, te lo vuelvo a pedir.',
    'microphone and screen': 'micrófono y pantalla',
    'Choose the provider to see its key.': 'Elige el proveedor para ver su clave.',
    'with your own key': 'con tu propia clave',
    'screen only': 'solo pantalla',
    'Allow sending live to {provider}?': '¿Permitir enviar en directo a {provider}?',
    'Goes live: {media}. To: {provider}, {source}.':
      'Va en directo: {media}. A: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Las apps protegidas y los campos de contraseña lo pausan todo.',
    'Jev source: {source}': 'Decisiones rápidas: {source}',
  },
  fr: {
    'Use Skyberga on this Mac': 'Utiliser Skyberga sur ce Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Active le panneau flottant et le raccourci pour pointer.',
    'Allow the modes that act': 'Autoriser les modes qui agissent',
    'Listen while you point': 'Écouter pendant que vous pointez',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Raccourci maintenu, ce que vous dites devient le texte de la question. Rien n’est envoyé avant que vous ne vérifiiez.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Vous montre à l’écran où cliquer et, si vous l’autorisez, agit pour vous sur ce Mac. Vous gardez toujours le contrôle.',
    'Point and Ask': 'Pointer et Demander',
    'Bring focus to Skyberga': 'Mettre le focus sur Skyberga',
    Shortcuts: 'Raccourcis',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Les combinaisons avec Contrôle + Option ne sont pas acceptées : elles appartiennent à VoiceOver.',
    'Hold the keys, point, and release.': 'Maintenez les touches, pointez et relâchez.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Place le clavier dans le panneau : sur la carte d’approbation, s’il y en a une.',
    'Esc twice, from any app. This one is fixed.':
      'Esc deux fois, depuis n’importe quelle app. Celui-ci est fixe.',
    'I could not load these settings.': 'Je n’ai pas pu charger ces réglages.',
    'I could not save that. Nothing changed.': 'Je n’ai pas pu enregistrer. Rien n’a changé.',
    'Loading…': 'Chargement…',
    General: 'Général',
    'Protected apps': 'Apps protégées',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'Dans ces apps, Skyberga ne lit pas l’écran, ne pointe pas et n’agit pas, dans aucun mode.',
    'Quick decisions (Jev)': 'Décisions rapides',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Aide Skyberga à choisir entre des boutons qui se ressemblent à l’écran.',
    'TypeSafe key': 'Clé TypeSafe',
    'Add the TypeSafe key': 'Ajouter la clé TypeSafe',
    'Replace the TypeSafe key': 'Remplacer la clé TypeSafe',
    'OpenRouter key': 'Clé OpenRouter',
    'Add the OpenRouter key': 'Ajouter la clé OpenRouter',
    'Replace the OpenRouter key': 'Remplacer la clé OpenRouter',
    'Gemini key': 'Clé Google',
    'Add the Gemini key': 'Ajouter la clé Google',
    'Replace the Gemini key': 'Remplacer la clé Google',
    'OpenAI key': 'Clé OpenAI',
    'Add the OpenAI key': 'Ajouter la clé OpenAI',
    'Replace the OpenAI key': 'Remplacer la clé OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'Enregistrée dans le trousseau de ce Mac.',
    'Using the key already saved in Mexerica.':
      'Utilise la clé déjà enregistrée dans Connectez votre IA.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'La clé enregistrée dans Mexerica n’est plus là. Aucune autre clé n’est utilisée à sa place.',
    'No key saved.': 'Aucune clé enregistrée.',
    'Button “Send to Ana Souza”': 'Bouton « Envoyer à Ana Souza »',
    'Button “Send to ▮▮▮▮”': 'Bouton « Envoyer à ▮▮▮▮ »',
    'Button “Export PDF”': 'Bouton « Exporter en PDF »',
    'Link “Contract 123.456.789-00”': 'Lien « Contrat 123.456.789-00 »',
    'Link “▮▮▮▮”': 'Lien « ▮▮▮▮ »',
    'On this Mac': 'Sur ce Mac',
    'What is sent': 'Ce qui est envoyé',
    'Send screen labels to Jev': 'Envoyer les noms des boutons de l’écran',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Seuls partent des mots courants de boutons et de menus, tirés d’une liste fixe de Mexerica, avec le type de chaque élément et l’action demandée. Tout autre texte, comme les noms, les nombres et les titres, est masqué avant.',
    'Allow sending screen labels to Jev?': 'Autoriser l’envoi des noms des boutons de l’écran ?',
    Allow: 'Autoriser',
    'Not now': 'Pas maintenant',
    'Hide the example': 'Masquer l’exemple',
    'See an example of what is sent': 'Voir un exemple de ce qui est envoyé',
    'No answer': 'Pas de réponse',
    'Key refused': 'Clé refusée',
    'Key missing': 'Clé manquante',
    'Monthly limit reached': 'Plafond du mois atteint',
    'Your permission is missing': 'Votre autorisation manque',
    'Connection working · {model} answered in {ms} ms':
      'Connexion opérationnelle · {model} a répondu en {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Connexion opérationnelle · réponse en {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Test en cours…',
    'Test connection': 'Tester la connexion',
    'Always protected': 'Toujours protégées',
    'They come with Mexerica and cannot be removed.':
      'Elles sont fournies avec Mexerica et ne peuvent pas être retirées.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'La liste des apps toujours protégées n’est pas arrivée de Mexerica. Fermez les Réglages et rouvrez-les.',
    'Always protected, cannot be removed': 'Toujours protégée, ne peut pas être retirée',
    'Show fewer': 'Afficher moins',
    'See all {n} apps': 'Voir les {n} apps',
    'It also applies to any password field, in any app.':
      'Valable aussi pour tout champ de mot de passe, dans toute app.',
    'Learn more': 'En savoir plus',
    'Show less': 'Afficher moins',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Uniquement sur ce Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Décisions rapides : {source}, désactivées. Uniquement sur ce Mac.',
    'Mexerica already has a Gemini key saved.':
      'Vous avez déjà enregistré une clé Google dans Connectez votre IA.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'La connexion par abonnement Antigravity ne fonctionne pas ici.',
    'Mexerica already has an OpenAI key saved.':
      'Vous avez déjà enregistré une clé OpenAI dans Connectez votre IA.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'La connexion par abonnement Codex ne fonctionne pas ici.',
    'no key is saved': 'aucune clé n’est enregistrée',
    'the key saved in Mexerica is no longer there':
      'la clé enregistrée dans Mexerica n’est plus là',
    'the key was refused': 'la clé a été refusée',
    'the monthly limit was reached': 'le plafond du mois a été atteint',
    'there was no answer': 'il n’y a pas eu de réponse',
    'In use now: only this Mac': 'Utilisé maintenant : uniquement ce Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Les décisions rapides restent désactivées tant que vous n’autorisez pas l’envoi des noms des boutons. Vous avez choisi {source} pour ce moment-là.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Vous avez choisi {source}, mais {reason}. Aucune autre option ne prend le relais.',
    'In use now: {source}': 'Utilisé maintenant : {source}',
    'Missing: {missing}.': 'Il manque : {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'La clé manque. Ajoutez-en une pour utiliser le Mode Live.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Choisi, sans autorisation : {provider} {source}, avec {media}.',
    'Ready: {provider} {source}, with {media}.': 'Prêt : {provider} {source}, avec {media}.',
    Space: 'Espace',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Contrôle + Option appartient à VoiceOver. Choisissez une autre combinaison.',
    'Use at least two modifiers, or one modifier and a key.':
      'Utilisez au moins deux modificateurs, ou un modificateur et une touche.',
    'That key is reserved.': 'Cette touche est réservée.',
    'macOS already uses that combination.': 'macOS utilise déjà cette combinaison.',
    'Already in use by “{name}”.': 'Déjà utilisée par « {name} ».',
    'Nothing was changed.': 'Rien n’a été modifié.',
    'Try again': 'Réessayer',
    'Skyberga settings are not available here':
      'Les réglages de Skyberga ne sont pas disponibles ici',
    'Skyberga is not available here': 'Skyberga n’est pas disponible ici',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Cette fenêtre n’est pas reliée à Mexerica sur ce Mac. Rien n’est en cours.',
    Close: 'Fermer',
    'Shortcut for {name}: {keys}': 'Raccourci de {name} : {keys}',
    Change: 'Modifier',
    'Protected by you': 'Protégées par vous',
    'You have not added any app yet.': 'Vous n’avez encore ajouté aucune app.',
    'Add app': 'Ajouter une app',
    'I could not read this month’s spending.': 'Je n’ai pas pu lire les dépenses de ce mois.',
    'No silent switching.': 'Rien ne change tout seul.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Si l’option choisie échoue, Skyberga le signale dans le panneau et continue sans cette aide, en s’arrêtant en cas de doute. Il ne change jamais d’option de lui-même.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Cette aide choisit seulement entre des boutons qui se ressemblent. Elle peut demander plus de prudence ou s’abstenir, mais n’autorise jamais ce qui est interdit. Sans votre autorisation, Skyberga décide seulement avec ce que ce Mac résout.',
    'Jev source': 'Qui aide à décider',
    'Included in your plan, with a spending limit per person.':
      'Inclus dans votre offre, avec un plafond de dépense par personne.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Votre clé TypeSafe. Elle reste uniquement dans le trousseau de ce Mac, et TypeSafe vous la facture.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Votre clé OpenRouter. Elle reste uniquement dans le trousseau de ce Mac, et OpenRouter vous la facture.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Votre clé Google AI Studio. Usage gratuit possible et réponse rapide.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Votre clé OpenAI. OpenAI vous la facture.',
    'Chosen, not in use': 'Choisie, non utilisée',
    'the provider': 'le fournisseur',
    'where the credential comes from': 'd’où vient la clé',
    'voice or screen': 'voix ou écran',
    'Live mode': 'Mode Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Voix et écran en temps réel, avec un fournisseur que vous choisissez. Les apps protégées et les champs de mot de passe mettent tout en pause.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Si le fournisseur échoue, Live s’arrête et le signale. Skyberga ne change jamais de fournisseur ni de clé de lui-même.',
    'Voice|live': 'Voix',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Votre micro passe en direct tant que le Mode Live est activé, et la réponse est parlée.',
    'Screen|live': 'Écran',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Votre écran est envoyé à 1 image par seconde au plus, seulement quand il change.',
    'Live provider': 'Fournisseur de Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Conversation vocale de Google, avec l’écran à 1 image par seconde au plus.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Conversation vocale d’OpenAI, avec l’écran à 1 image par seconde au plus.',
    'Live credential': 'Clé utilisée',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Inclus dans Mexerica Cloud. Vous n’avez pas besoin de clé.',
    'Own key|live': 'Clé personnelle',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Votre clé du fournisseur choisi, enregistrée dans le trousseau macOS. Le fournisseur vous la facture.',
    'Allow Live mode': 'Autoriser le Mode Live',
    'Choose the provider, the credential and what goes live first.':
      'Choisissez d’abord le fournisseur, la clé et ce qui passe en direct.',
    'In use now': 'Utilisé maintenant',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Enregistrement du raccourci de {name}. Appuyez sur la nouvelle combinaison, ou sur Esc pour annuler.',
    'Press the new combination…': 'Appuyez sur la nouvelle combinaison…',
    Save: 'Enregistrer',
    Cancel: 'Annuler',
    'Remove {app}': 'Retirer {app}',
    '{app} is already on your list.': '{app} est déjà dans votre liste.',
    '{app} is no longer protected by you.': '{app} n’est plus protégée par vous.',
    Undo: 'Annuler',
    '{app} is already always protected.': '{app} est déjà toujours protégée.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'La clé manque. D’ici là, Skyberga décide seulement avec ce que ce Mac résout.',
    'Add key': 'Ajouter une clé',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'La clé se colle dans une fenêtre séparée et va directement dans le trousseau de ce Mac, sans passer par cet écran.',
    Model: 'Modèle',
    'Type the key in the Mexerica window that opened.':
      'Collez la clé dans la fenêtre qui s’est ouverte.',
    Replace: 'Remplacer',
    '{spent} of {cap} this month': '{spent} sur {cap} ce mois-ci',
    'Spending this month': 'Dépenses du mois',
    'OpenRouter model': 'Modèle OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Utiliser la clé déjà enregistrée',
    'Stop using the key saved in Mexerica': 'Ne plus utiliser la clé enregistrée dans Mexerica',
    'Stop using it': 'Ne plus l’utiliser',
    'Give the permission below first.': 'Donnez d’abord l’autorisation ci-dessous.',
    'It is used only while the permission below is on.':
      'Elle n’est utilisée que tant que l’autorisation ci-dessous est activée.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Ajoutez votre propre clé, ou utilisez Mexerica Cloud.',
    'Use Mexerica Cloud': 'Utiliser Mexerica Cloud',
    'through Mexerica Cloud': 'via Mexerica Cloud',
    'microphone only': 'micro seulement',
    'At least one of the two stays on.': 'Au moins l’un des deux reste activé.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Valable seulement pour ce qui est choisi ci-dessus. Si quelque chose change, je redemande.',
    'microphone and screen': 'micro et écran',
    'Choose the provider to see its key.': 'Choisissez le fournisseur pour voir sa clé.',
    'with your own key': 'avec votre propre clé',
    'screen only': 'écran seulement',
    'Allow sending live to {provider}?': 'Autoriser l’envoi en direct à {provider} ?',
    'Goes live: {media}. To: {provider}, {source}.':
      'En direct : {media}. Vers : {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Les apps protégées et les champs de mot de passe mettent tout en pause.',
    'Jev source: {source}': 'Décisions rapides : {source}',
  },
  id: {
    'Use Skyberga on this Mac': 'Gunakan Skyberga di Mac ini',
    'Turns on the floating panel and the pointing shortcut.':
      'Menyalakan panel mengambang dan pintasan untuk menunjuk.',
    'Allow the modes that act': 'Izinkan mode yang bertindak',
    'Listen while you point': 'Dengarkan saat Anda menunjuk',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Selama pintasan ditahan, ucapan Anda menjadi teks pertanyaan. Tidak ada yang dikirim sebelum Anda memeriksanya.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Menunjukkan di layar Anda tempat mengeklik dan, jika Anda izinkan, bertindak untuk Anda di Mac ini. Kendali selalu di tangan Anda.',
    'Point and Ask': 'Tunjuk dan Minta',
    'Bring focus to Skyberga': 'Fokuskan ke Skyberga',
    Shortcuts: 'Pintasan',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Kombinasi dengan Control + Option tidak diterima: itu milik VoiceOver.',
    'Hold the keys, point, and release.': 'Tahan tombolnya, tunjuk, lalu lepaskan.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Memindahkan keyboard ke panel: ke kartu persetujuan, jika ada.',
    'Esc twice, from any app. This one is fixed.':
      'Esc dua kali, dari app mana pun. Yang ini tetap.',
    'I could not load these settings.': 'Saya tidak dapat memuat pengaturan ini.',
    'I could not save that. Nothing changed.':
      'Saya tidak dapat menyimpannya. Tidak ada yang berubah.',
    'Loading…': 'Memuat…',
    General: 'Umum',
    'Protected apps': 'App yang dilindungi',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'Di app ini Skyberga tidak membaca layar, tidak menunjuk, dan tidak bertindak, dalam mode apa pun.',
    'Quick decisions (Jev)': 'Keputusan cepat',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Membantu Skyberga memilih di antara tombol yang mirip di layar.',
    'TypeSafe key': 'Kunci TypeSafe',
    'Add the TypeSafe key': 'Tambahkan kunci TypeSafe',
    'Replace the TypeSafe key': 'Ganti kunci TypeSafe',
    'OpenRouter key': 'Kunci OpenRouter',
    'Add the OpenRouter key': 'Tambahkan kunci OpenRouter',
    'Replace the OpenRouter key': 'Ganti kunci OpenRouter',
    'Gemini key': 'Kunci Google',
    'Add the Gemini key': 'Tambahkan kunci Google',
    'Replace the Gemini key': 'Ganti kunci Google',
    'OpenAI key': 'Kunci OpenAI',
    'Add the OpenAI key': 'Tambahkan kunci OpenAI',
    'Replace the OpenAI key': 'Ganti kunci OpenAI',
    'Saved in the macOS Keychain. It is never shown again.': 'Tersimpan di Keychain Mac ini.',
    'Using the key already saved in Mexerica.':
      'Memakai kunci yang sudah tersimpan di Hubungkan AI Anda.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Kunci yang tersimpan di Mexerica sudah tidak ada. Tidak ada kunci lain yang dipakai sebagai gantinya.',
    'No key saved.': 'Belum ada kunci tersimpan.',
    'Button “Send to Ana Souza”': 'Tombol “Kirim ke Ana Souza”',
    'Button “Send to ▮▮▮▮”': 'Tombol “Kirim ke ▮▮▮▮”',
    'Button “Export PDF”': 'Tombol “Ekspor PDF”',
    'Link “Contract 123.456.789-00”': 'Tautan “Kontrak 123.456.789-00”',
    'Link “▮▮▮▮”': 'Tautan “▮▮▮▮”',
    'On this Mac': 'Di Mac ini',
    'What is sent': 'Yang dikirim',
    'Send screen labels to Jev': 'Kirim nama tombol di layar',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Hanya kata umum pada tombol dan menu dari daftar tetap Mexerica yang dikirim, beserta jenis setiap kontrol dan tindakan yang diminta. Teks lain apa pun, seperti nama, angka, dan judul, ditutup lebih dulu.',
    'Allow sending screen labels to Jev?': 'Izinkan pengiriman nama tombol di layar?',
    Allow: 'Izinkan',
    'Not now': 'Jangan sekarang',
    'Hide the example': 'Sembunyikan contoh',
    'See an example of what is sent': 'Lihat contoh yang dikirim',
    'No answer': 'Tidak ada jawaban',
    'Key refused': 'Kunci ditolak',
    'Key missing': 'Kunci belum ada',
    'Monthly limit reached': 'Batas bulanan tercapai',
    'Your permission is missing': 'Izin Anda belum ada',
    'Connection working · {model} answered in {ms} ms':
      'Koneksi berfungsi · {model} menjawab dalam {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Koneksi berfungsi · menjawab dalam {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Menguji…',
    'Test connection': 'Uji koneksi',
    'Always protected': 'Selalu dilindungi',
    'They come with Mexerica and cannot be removed.':
      'Sudah termasuk di Mexerica dan tidak bisa dihapus.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'Daftar app yang selalu dilindungi tidak datang dari Mexerica. Tutup Pengaturan lalu buka lagi.',
    'Always protected, cannot be removed': 'Selalu dilindungi, tidak bisa dihapus',
    'Show fewer': 'Tampilkan lebih sedikit',
    'See all {n} apps': 'Lihat semua {n} app',
    'It also applies to any password field, in any app.':
      'Berlaku juga untuk setiap kolom kata sandi, di app mana pun.',
    'Learn more': 'Pelajari lebih lanjut',
    'Show less': 'Tampilkan lebih sedikit',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Hanya di Mac ini',
    'Jev source: {source}, off. Only on this Mac.':
      'Keputusan cepat: {source}, mati. Hanya di Mac ini.',
    'Mexerica already has a Gemini key saved.':
      'Anda sudah menyimpan kunci Google di Hubungkan AI Anda.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Login langganan Antigravity tidak bisa dipakai di sini.',
    'Mexerica already has an OpenAI key saved.':
      'Anda sudah menyimpan kunci OpenAI di Hubungkan AI Anda.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Login langganan Codex tidak bisa dipakai di sini.',
    'no key is saved': 'belum ada kunci tersimpan',
    'the key saved in Mexerica is no longer there':
      'kunci yang tersimpan di Mexerica sudah tidak ada',
    'the key was refused': 'kuncinya ditolak',
    'the monthly limit was reached': 'batas bulanan tercapai',
    'there was no answer': 'tidak ada jawaban',
    'In use now: only this Mac': 'Dipakai sekarang: hanya Mac ini',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Keputusan cepat mati sampai Anda mengizinkan pengiriman nama tombol. Anda memilih {source} untuk saat itu.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Anda memilih {source}, tetapi {reason}. Tidak ada pilihan lain yang menggantikan.',
    'In use now: {source}': 'Dipakai sekarang: {source}',
    'Missing: {missing}.': 'Belum ada: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Kunci belum ada. Tambahkan satu untuk memakai Mode Live.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Dipilih, tanpa izin: {provider} {source}, dengan {media}.',
    'Ready: {provider} {source}, with {media}.': 'Siap: {provider} {source}, dengan {media}.',
    Space: 'Spasi',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option milik VoiceOver. Pilih kombinasi lain.',
    'Use at least two modifiers, or one modifier and a key.':
      'Gunakan setidaknya dua tombol pengubah, atau satu pengubah dan satu tombol.',
    'That key is reserved.': 'Tombol itu sudah dipesan.',
    'macOS already uses that combination.': 'macOS sudah memakai kombinasi itu.',
    'Already in use by “{name}”.': 'Sudah dipakai oleh “{name}”.',
    'Nothing was changed.': 'Tidak ada yang diubah.',
    'Try again': 'Coba lagi',
    'Skyberga settings are not available here': 'Pengaturan Skyberga tidak tersedia di sini',
    'Skyberga is not available here': 'Skyberga tidak tersedia di sini',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Jendela ini tidak terhubung ke Mexerica di Mac ini. Tidak ada yang berjalan.',
    Close: 'Tutup',
    'Shortcut for {name}: {keys}': 'Pintasan untuk {name}: {keys}',
    Change: 'Ubah',
    'Protected by you': 'Dilindungi oleh Anda',
    'You have not added any app yet.': 'Anda belum menambahkan app apa pun.',
    'Add app': 'Tambahkan app',
    'I could not read this month’s spending.': 'Saya tidak dapat membaca pengeluaran bulan ini.',
    'No silent switching.': 'Tidak ada yang berubah sendiri.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Jika pilihan yang dipilih gagal, Skyberga memberi tahu di panel dan lanjut tanpa bantuan itu, berhenti jika ragu. Ia tidak pernah berganti pilihan sendiri.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Bantuan ini hanya memilih di antara tombol yang mirip. Ia bisa meminta lebih berhati-hati atau tidak berpendapat, tetapi tidak pernah mengizinkan yang dilarang. Tanpa izin Anda, Skyberga hanya memutuskan dengan apa yang bisa diselesaikan Mac ini.',
    'Jev source': 'Siapa yang membantu memutuskan',
    'Included in your plan, with a spending limit per person.':
      'Termasuk dalam paket Anda, dengan batas pengeluaran per orang.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Kunci TypeSafe Anda. Hanya disimpan di Keychain Mac ini, dan TypeSafe menagih Anda.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Kunci OpenRouter Anda. Hanya disimpan di Keychain Mac ini, dan OpenRouter menagih Anda.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Kunci Google AI Studio Anda. Ada penggunaan gratis dan menjawab cepat.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Kunci OpenAI Anda. OpenAI menagih Anda.',
    'Chosen, not in use': 'Dipilih, tidak dipakai',
    'the provider': 'penyedia',
    'where the credential comes from': 'asal kunci',
    'voice or screen': 'suara atau layar',
    'Live mode': 'Mode Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Suara dan layar secara langsung, dengan satu penyedia pilihan Anda. App yang dilindungi dan kolom kata sandi menjeda semuanya.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Jika penyedia gagal, Live berhenti dan memberi tahu. Skyberga tidak pernah berganti penyedia atau kunci sendiri.',
    'Voice|live': 'Suara',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Mikrofon Anda tersiar langsung selama Mode Live menyala, dan jawabannya diucapkan.',
    'Screen|live': 'Layar',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Layar Anda dikirim paling banyak 1 bingkai per detik, hanya saat berubah.',
    'Live provider': 'Penyedia Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Percakapan suara dari Google, dengan layar paling banyak 1 bingkai per detik.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Percakapan suara dari OpenAI, dengan layar paling banyak 1 bingkai per detik.',
    'Live credential': 'Kunci yang dipakai',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Termasuk di Mexerica Cloud. Anda tidak perlu kunci.',
    'Own key|live': 'Kunci sendiri',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Kunci Anda untuk penyedia yang dipilih, disimpan di Keychain macOS. Penyedia menagih Anda.',
    'Allow Live mode': 'Izinkan Mode Live',
    'Choose the provider, the credential and what goes live first.':
      'Pilih dulu penyedia, kunci, dan apa yang disiarkan langsung.',
    'In use now': 'Dipakai sekarang',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Merekam pintasan untuk {name}. Tekan kombinasi baru, atau Esc untuk membatalkan.',
    'Press the new combination…': 'Tekan kombinasi baru…',
    Save: 'Simpan',
    Cancel: 'Batal',
    'Remove {app}': 'Hapus {app}',
    '{app} is already on your list.': '{app} sudah ada di daftar Anda.',
    '{app} is no longer protected by you.': '{app} tidak lagi dilindungi oleh Anda.',
    Undo: 'Urungkan',
    '{app} is already always protected.': '{app} sudah selalu dilindungi.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Kunci belum ada. Sampai saat itu Skyberga hanya memutuskan dengan apa yang bisa diselesaikan Mac ini.',
    'Add key': 'Tambahkan kunci',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Kunci ditempel di jendela terpisah dan langsung masuk ke Keychain Mac ini, tanpa melewati layar ini.',
    Model: 'Model',
    'Type the key in the Mexerica window that opened.': 'Tempel kunci di jendela yang terbuka.',
    Replace: 'Ganti',
    '{spent} of {cap} this month': '{spent} dari {cap} bulan ini',
    'Spending this month': 'Pengeluaran bulan ini',
    'OpenRouter model': 'Model OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Gunakan kunci yang sudah tersimpan',
    'Stop using the key saved in Mexerica': 'Berhenti memakai kunci yang tersimpan di Mexerica',
    'Stop using it': 'Berhenti memakai',
    'Give the permission below first.': 'Berikan dulu izin di bawah.',
    'It is used only while the permission below is on.':
      'Kunci hanya dipakai selama izin di bawah menyala.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Tambahkan kunci sendiri, atau gunakan Mexerica Cloud.',
    'Use Mexerica Cloud': 'Gunakan Mexerica Cloud',
    'through Mexerica Cloud': 'melalui Mexerica Cloud',
    'microphone only': 'hanya mikrofon',
    'At least one of the two stays on.': 'Setidaknya salah satu dari keduanya tetap menyala.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Hanya berlaku untuk yang dipilih di atas. Jika ada yang berubah, saya akan bertanya lagi.',
    'microphone and screen': 'mikrofon dan layar',
    'Choose the provider to see its key.': 'Pilih penyedia untuk melihat kuncinya.',
    'with your own key': 'dengan kunci Anda sendiri',
    'screen only': 'hanya layar',
    'Allow sending live to {provider}?': 'Izinkan siaran langsung ke {provider}?',
    'Goes live: {media}. To: {provider}, {source}.':
      'Disiarkan langsung: {media}. Ke: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'App yang dilindungi dan kolom kata sandi menjeda semuanya.',
    'Jev source: {source}': 'Keputusan cepat: {source}',
  },
  ja: {
    'Use Skyberga on this Mac': 'この Mac で Skyberga を使う',
    'Turns on the floating panel and the pointing shortcut.':
      'フローティングパネルと指し示すショートカットをオンにします。',
    'Allow the modes that act': '操作するモードを許可',
    'Listen while you point': '指し示しながら聞き取る',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'ショートカットを押している間、話した内容が質問のテキストになります。確認するまで何も送信されません。',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'クリックする場所を画面に示し、許可すればこの Mac であなたの代わりに操作します。主導権は常にあなたにあります。',
    'Point and Ask': '指して頼む',
    'Bring focus to Skyberga': 'Skyberga にフォーカスを移す',
    Shortcuts: 'ショートカット',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Control + Option を含む組み合わせは使えません。VoiceOver 用です。',
    'Hold the keys, point, and release.': 'キーを押したまま指し示し、離します。',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'キーボードをパネルに移します。承認カードがあればそこへ移ります。',
    'Esc twice, from any app. This one is fixed.':
      'どのアプリからでも Esc を 2 回。これは固定です。',
    'I could not load these settings.': 'この設定を読み込めませんでした。',
    'I could not save that. Nothing changed.': '保存できませんでした。何も変わっていません。',
    'Loading…': '読み込み中…',
    General: '一般',
    'Protected apps': '保護されたアプリ',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'これらのアプリでは、Skyberga はどのモードでも画面を読まず、指し示さず、操作もしません。',
    'Quick decisions (Jev)': 'クイック判断',
    'Helps Skyberga choose between similar buttons on the screen.':
      '画面上の似たボタンから選ぶのを手伝います。',
    'TypeSafe key': 'TypeSafe のキー',
    'Add the TypeSafe key': 'TypeSafe のキーを追加',
    'Replace the TypeSafe key': 'TypeSafe のキーを変更',
    'OpenRouter key': 'OpenRouter のキー',
    'Add the OpenRouter key': 'OpenRouter のキーを追加',
    'Replace the OpenRouter key': 'OpenRouter のキーを変更',
    'Gemini key': 'Google のキー',
    'Add the Gemini key': 'Google のキーを追加',
    'Replace the Gemini key': 'Google のキーを変更',
    'OpenAI key': 'OpenAI のキー',
    'Add the OpenAI key': 'OpenAI のキーを追加',
    'Replace the OpenAI key': 'OpenAI のキーを変更',
    'Saved in the macOS Keychain. It is never shown again.': 'この Mac のキーチェーンに保存済み。',
    'Using the key already saved in Mexerica.': 'AI を接続 に保存済みのキーを使用中。',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Mexerica に保存したキーが見つかりません。代わりに別のキーが使われることはありません。',
    'No key saved.': '保存されたキーはありません。',
    'Button “Send to Ana Souza”': 'ボタン「Ana Souza に送信」',
    'Button “Send to ▮▮▮▮”': 'ボタン「▮▮▮▮ に送信」',
    'Button “Export PDF”': 'ボタン「PDFをエクスポート」',
    'Link “Contract 123.456.789-00”': 'リンク「契約書 123.456.789-00」',
    'Link “▮▮▮▮”': 'リンク「▮▮▮▮」',
    'On this Mac': 'この Mac 上',
    'What is sent': '送信される内容',
    'Send screen labels to Jev': '画面のボタン名を送信',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      '送信されるのは、Mexerica の固定リストにある一般的なボタンやメニューの言葉と、各コントロールの種類、依頼された操作だけです。名前、数字、タイトルなど、それ以外の文字は先に隠されます。',
    'Allow sending screen labels to Jev?': '画面のボタン名の送信を許可しますか？',
    Allow: '許可',
    'Not now': '今はしない',
    'Hide the example': '例を隠す',
    'See an example of what is sent': '送信される内容の例を見る',
    'No answer': '応答なし',
    'Key refused': 'キーが拒否されました',
    'Key missing': 'キーがありません',
    'Monthly limit reached': '月の上限に達しました',
    'Your permission is missing': '許可がありません',
    'Connection working · {model} answered in {ms} ms': '接続は正常 · {model} が {ms} ms で応答',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': '接続は正常 · {ms} ms で応答',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'テスト中…',
    'Test connection': '接続をテスト',
    'Always protected': '常に保護',
    'They come with Mexerica and cannot be removed.': 'Mexerica に含まれており、削除できません。',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      '常に保護されるアプリの一覧が Mexerica から届きませんでした。設定を閉じて開き直してください。',
    'Always protected, cannot be removed': '常に保護、削除できません',
    'Show fewer': '表示を減らす',
    'See all {n} apps': '{n} 個のアプリをすべて見る',
    'It also applies to any password field, in any app.':
      'どのアプリのパスワード欄にも適用されます。',
    'Learn more': '詳しく見る',
    'Show less': '表示を減らす',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'この Mac のみ',
    'Jev source: {source}, off. Only on this Mac.': 'クイック判断: {source}、オフ。この Mac のみ。',
    'Mexerica already has a Gemini key saved.':
      'AI を接続 に Google のキーがすでに保存されています。',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity のサブスクリプションのログインはここでは使えません。',
    'Mexerica already has an OpenAI key saved.':
      'AI を接続 に OpenAI のキーがすでに保存されています。',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex のサブスクリプションのログインはここでは使えません。',
    'no key is saved': 'キーが保存されていません',
    'the key saved in Mexerica is no longer there': 'Mexerica に保存したキーが見つかりません',
    'the key was refused': 'キーが拒否されました',
    'the monthly limit was reached': '月の上限に達しました',
    'there was no answer': '応答がありませんでした',
    'In use now: only this Mac': '現在使用中: この Mac のみ',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'ボタン名の送信を許可するまで、クイック判断はオフです。許可したときのために {source} を選んであります。',
    'You chose {source}, but {reason}. No other source steps in.':
      '{source} を選びましたが、{reason}。ほかの選択肢が代わりに使われることはありません。',
    'In use now: {source}': '現在使用中: {source}',
    'Missing: {missing}.': '未設定: {missing}。',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'キーがありません。Live モードを使うにはキーを追加してください。',
    'Chosen, without permission: {provider} {source}, with {media}.':
      '選択済み・未許可: {provider} {source}、{media}。',
    'Ready: {provider} {source}, with {media}.': '準備完了: {provider} {source}、{media}。',
    Space: 'スペース',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option は VoiceOver 用です。別の組み合わせを選んでください。',
    'Use at least two modifiers, or one modifier and a key.':
      '修飾キーを 2 つ以上、または修飾キー 1 つと通常キーを使ってください。',
    'That key is reserved.': 'そのキーは予約されています。',
    'macOS already uses that combination.': 'その組み合わせは macOS がすでに使っています。',
    'Already in use by “{name}”.': '「{name}」ですでに使われています。',
    'Nothing was changed.': '何も変更されていません。',
    'Try again': 'もう一度試す',
    'Skyberga settings are not available here': 'Skyberga の設定はここでは使えません',
    'Skyberga is not available here': 'Skyberga はここでは使えません',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'このウィンドウはこの Mac の Mexerica に接続されていません。何も実行されていません。',
    Close: '閉じる',
    'Shortcut for {name}: {keys}': '{name} のショートカット: {keys}',
    Change: '変更',
    'Protected by you': '自分で保護したアプリ',
    'You have not added any app yet.': 'まだアプリを追加していません。',
    'Add app': 'アプリを追加',
    'I could not read this month’s spending.': '今月の利用額を読み込めませんでした。',
    'No silent switching.': '勝手に切り替わることはありません。',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      '選んだ選択肢が失敗すると、Skyberga はパネルで知らせ、その手助けなしで続け、迷ったら止まります。勝手に選択肢を切り替えることはありません。',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'この手助けは似たボタンから選ぶだけです。より慎重にするよう求めたり判断を控えたりできますが、禁止されていることを許可することはありません。許可がない場合、Skyberga はこの Mac で判断できる範囲だけで決めます。',
    'Jev source': '判断を手伝う相手',
    'Included in your plan, with a spending limit per person.':
      'プランに含まれ、1 人あたりの利用上限があります。',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      '自分の TypeSafe のキー。この Mac のキーチェーンにだけ保存され、料金は TypeSafe から請求されます。',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      '自分の OpenRouter のキー。この Mac のキーチェーンにだけ保存され、料金は OpenRouter から請求されます。',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      '自分の Google AI Studio のキー。無料で使える枠があり、応答が速いです。',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      '自分の OpenAI のキー。料金は OpenAI から請求されます。',
    'Chosen, not in use': '選択済み・未使用',
    'the provider': 'プロバイダ',
    'where the credential comes from': 'キーの入手元',
    'voice or screen': '音声または画面',
    'Live mode': 'Live モード',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      '選んだ 1 つのプロバイダで、音声と画面をリアルタイムに。保護されたアプリとパスワード欄ではすべて一時停止します。',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'プロバイダが失敗すると、Live は止まってお知らせします。Skyberga が勝手にプロバイダやキーを切り替えることはありません。',
    'Voice|live': '音声',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live モードがオンの間、マイクがライブで送られ、答えは音声で返ります。',
    'Screen|live': '画面',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      '画面は変化したときだけ、最大で毎秒 1 フレーム送られます。',
    'Live provider': 'Live のプロバイダ',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google の音声会話。画面は最大で毎秒 1 フレーム。',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI の音声会話。画面は最大で毎秒 1 フレーム。',
    'Live credential': '使用するキー',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud に含まれます。キーは不要です。',
    'Own key|live': '自分のキー',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      '選んだプロバイダの自分のキー。macOS のキーチェーンに保存され、料金はプロバイダから請求されます。',
    'Allow Live mode': 'Live モードを許可',
    'Choose the provider, the credential and what goes live first.':
      '先にプロバイダ、キー、ライブで送るものを選んでください。',
    'In use now': '現在使用中',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '{name} のショートカットを記録中。新しい組み合わせを押すか、Esc でキャンセルします。',
    'Press the new combination…': '新しい組み合わせを押してください…',
    Save: '保存',
    Cancel: 'キャンセル',
    'Remove {app}': '{app} を外す',
    '{app} is already on your list.': '{app} はすでにリストにあります。',
    '{app} is no longer protected by you.': '{app} はもう自分で保護していません。',
    Undo: '元に戻す',
    '{app} is already always protected.': '{app} はすでに常に保護されています。',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'キーがありません。それまで Skyberga はこの Mac で判断できる範囲だけで決めます。',
    'Add key': 'キーを追加',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'キーは別のウィンドウに貼り付け、この画面を通らずにこの Mac のキーチェーンへ直接保存されます。',
    Model: 'モデル',
    'Type the key in the Mexerica window that opened.':
      '開いたウィンドウにキーを貼り付けてください。',
    Replace: '変更',
    '{spent} of {cap} this month': '今月 {spent} / {cap}',
    'Spending this month': '今月の利用額',
    'OpenRouter model': 'OpenRouter のモデル',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': '保存済みのキーを使う',
    'Stop using the key saved in Mexerica': 'Mexerica に保存したキーの使用をやめる',
    'Stop using it': '使用をやめる',
    'Give the permission below first.': '先に下の許可を与えてください。',
    'It is used only while the permission below is on.': '下の許可がオンの間だけ使われます。',
    'Add a key of your own, or use Mexerica Cloud.':
      '自分のキーを追加するか、Mexerica Cloud を使ってください。',
    'Use Mexerica Cloud': 'Mexerica Cloud を使う',
    'through Mexerica Cloud': 'Mexerica Cloud 経由',
    'microphone only': 'マイクのみ',
    'At least one of the two stays on.': '2 つのうち少なくとも 1 つはオンのままです。',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      '上で選んだ内容にだけ適用されます。何か変われば、もう一度確認します。',
    'microphone and screen': 'マイクと画面',
    'Choose the provider to see its key.': 'プロバイダを選ぶとキーが表示されます。',
    'with your own key': '自分のキーで',
    'screen only': '画面のみ',
    'Allow sending live to {provider}?': '{provider} へのライブ送信を許可しますか？',
    'Goes live: {media}. To: {provider}, {source}.':
      'ライブで送るもの: {media}。送り先: {provider}、{source}。',
    'Protected apps and password fields pause everything.':
      '保護されたアプリとパスワード欄ではすべて一時停止します。',
    'Jev source: {source}': 'クイック判断: {source}',
  },
  ko: {
    'Use Skyberga on this Mac': '이 Mac에서 Skyberga 사용',
    'Turns on the floating panel and the pointing shortcut.':
      '떠 있는 패널과 가리키기 단축키를 켭니다.',
    'Allow the modes that act': '직접 조작하는 모드 허용',
    'Listen while you point': '가리키는 동안 듣기',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      '단축키를 누르고 있는 동안 말한 내용이 질문 텍스트가 됩니다. 확인하기 전에는 아무것도 보내지 않습니다.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      '화면에서 어디를 클릭할지 보여 주고, 허용하면 이 Mac에서 대신 조작합니다. 제어권은 언제나 당신에게 있습니다.',
    'Point and Ask': '가리키고 요청하기',
    'Bring focus to Skyberga': 'Skyberga로 포커스 이동',
    Shortcuts: '단축키',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Control + Option 조합은 사용할 수 없습니다. VoiceOver용입니다.',
    'Hold the keys, point, and release.': '키를 누른 채 가리키고 놓으세요.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      '키보드를 패널로 옮깁니다. 승인 카드가 있으면 그 카드로 옮깁니다.',
    'Esc twice, from any app. This one is fixed.':
      '어떤 앱에서든 Esc 두 번. 이 단축키는 고정입니다.',
    'I could not load these settings.': '이 설정을 불러오지 못했습니다.',
    'I could not save that. Nothing changed.': '저장하지 못했습니다. 바뀐 것은 없습니다.',
    'Loading…': '불러오는 중…',
    General: '일반',
    'Protected apps': '보호된 앱',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      '이 앱에서는 Skyberga가 어떤 모드에서도 화면을 읽거나 가리키거나 조작하지 않습니다.',
    'Quick decisions (Jev)': '빠른 판단',
    'Helps Skyberga choose between similar buttons on the screen.':
      '화면에서 비슷한 버튼 중 하나를 고르도록 Skyberga를 돕습니다.',
    'TypeSafe key': 'TypeSafe 키',
    'Add the TypeSafe key': 'TypeSafe 키 추가',
    'Replace the TypeSafe key': 'TypeSafe 키 변경',
    'OpenRouter key': 'OpenRouter 키',
    'Add the OpenRouter key': 'OpenRouter 키 추가',
    'Replace the OpenRouter key': 'OpenRouter 키 변경',
    'Gemini key': 'Google 키',
    'Add the Gemini key': 'Google 키 추가',
    'Replace the Gemini key': 'Google 키 변경',
    'OpenAI key': 'OpenAI 키',
    'Add the OpenAI key': 'OpenAI 키 추가',
    'Replace the OpenAI key': 'OpenAI 키 변경',
    'Saved in the macOS Keychain. It is never shown again.': '이 Mac의 키체인에 저장됨.',
    'Using the key already saved in Mexerica.': 'AI 연결에 이미 저장된 키를 사용 중.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Mexerica에 저장된 키가 더 이상 없습니다. 다른 키를 대신 쓰지 않습니다.',
    'No key saved.': '저장된 키가 없습니다.',
    'Button “Send to Ana Souza”': '버튼 “Ana Souza에게 보내기”',
    'Button “Send to ▮▮▮▮”': '버튼 “▮▮▮▮에게 보내기”',
    'Button “Export PDF”': '버튼 “PDF 내보내기”',
    'Link “Contract 123.456.789-00”': '링크 “계약서 123.456.789-00”',
    'Link “▮▮▮▮”': '링크 “▮▮▮▮”',
    'On this Mac': '이 Mac에서',
    'What is sent': '보내는 내용',
    'Send screen labels to Jev': '화면의 버튼 이름 보내기',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Mexerica의 고정 목록에 있는 일반적인 버튼 및 메뉴 단어와 각 컨트롤의 유형, 요청한 동작만 보냅니다. 이름, 숫자, 제목 등 그 밖의 모든 텍스트는 먼저 가립니다.',
    'Allow sending screen labels to Jev?': '화면의 버튼 이름을 보내도록 허용할까요?',
    Allow: '허용',
    'Not now': '나중에',
    'Hide the example': '예시 숨기기',
    'See an example of what is sent': '보내는 내용의 예시 보기',
    'No answer': '응답 없음',
    'Key refused': '키 거부됨',
    'Key missing': '키 없음',
    'Monthly limit reached': '월 한도 도달',
    'Your permission is missing': '권한 없음',
    'Connection working · {model} answered in {ms} ms':
      '연결 정상 · {model}이(가) {ms}ms 만에 응답',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': '연결 정상 · {ms}ms 만에 응답',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': '테스트 중…',
    'Test connection': '연결 테스트',
    'Always protected': '항상 보호됨',
    'They come with Mexerica and cannot be removed.':
      'Mexerica에 포함되어 있으며 제거할 수 없습니다.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      '항상 보호되는 앱 목록이 Mexerica에서 오지 않았습니다. 설정을 닫았다가 다시 여세요.',
    'Always protected, cannot be removed': '항상 보호됨, 제거할 수 없음',
    'Show fewer': '간략히 보기',
    'See all {n} apps': '앱 {n}개 모두 보기',
    'It also applies to any password field, in any app.': '어떤 앱의 비밀번호 필드에도 적용됩니다.',
    'Learn more': '자세히 알아보기',
    'Show less': '간략히 보기',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': '이 Mac에서만',
    'Jev source: {source}, off. Only on this Mac.': '빠른 판단: {source}, 꺼짐. 이 Mac에서만.',
    'Mexerica already has a Gemini key saved.': 'AI 연결에 이미 Google 키를 저장했습니다.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity 구독 로그인은 여기서 쓸 수 없습니다.',
    'Mexerica already has an OpenAI key saved.': 'AI 연결에 이미 OpenAI 키를 저장했습니다.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex 구독 로그인은 여기서 쓸 수 없습니다.',
    'no key is saved': '저장된 키가 없습니다',
    'the key saved in Mexerica is no longer there': 'Mexerica에 저장된 키가 더 이상 없습니다',
    'the key was refused': '키가 거부되었습니다',
    'the monthly limit was reached': '월 한도에 도달했습니다',
    'there was no answer': '응답이 없었습니다',
    'In use now: only this Mac': '지금 사용 중: 이 Mac만',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      '버튼 이름 보내기를 허용할 때까지 빠른 판단은 꺼져 있습니다. 허용하면 쓸 {source}을(를) 골라 두었습니다.',
    'You chose {source}, but {reason}. No other source steps in.':
      '{source}을(를) 선택했지만 {reason}. 다른 선택지가 대신 쓰이지 않습니다.',
    'In use now: {source}': '지금 사용 중: {source}',
    'Missing: {missing}.': '빠진 항목: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      '키가 없습니다. Live 모드를 쓰려면 키를 추가하세요.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      '선택됨, 권한 없음: {provider} {source}, {media}.',
    'Ready: {provider} {source}, with {media}.': '준비됨: {provider} {source}, {media}.',
    Space: '스페이스',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option은 VoiceOver용입니다. 다른 조합을 고르세요.',
    'Use at least two modifiers, or one modifier and a key.':
      '수정 키를 두 개 이상, 또는 수정 키 하나와 일반 키 하나를 쓰세요.',
    'That key is reserved.': '예약된 키입니다.',
    'macOS already uses that combination.': 'macOS가 이미 그 조합을 쓰고 있습니다.',
    'Already in use by “{name}”.': '이미 “{name}”에서 쓰고 있습니다.',
    'Nothing was changed.': '바뀐 것이 없습니다.',
    'Try again': '다시 시도',
    'Skyberga settings are not available here': 'Skyberga 설정을 여기서 사용할 수 없습니다',
    'Skyberga is not available here': 'Skyberga를 여기서 사용할 수 없습니다',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      '이 창은 이 Mac의 Mexerica에 연결되어 있지 않습니다. 실행 중인 것은 없습니다.',
    Close: '닫기',
    'Shortcut for {name}: {keys}': '{name} 단축키: {keys}',
    Change: '변경',
    'Protected by you': '직접 보호한 앱',
    'You have not added any app yet.': '아직 추가한 앱이 없습니다.',
    'Add app': '앱 추가',
    'I could not read this month’s spending.': '이번 달 사용액을 읽지 못했습니다.',
    'No silent switching.': '저절로 바뀌는 것은 없습니다.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      '선택한 옵션이 실패하면 Skyberga는 패널에 알리고 그 도움 없이 계속하며, 확실하지 않으면 멈춥니다. 스스로 옵션을 바꾸지 않습니다.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      '이 도움은 비슷한 버튼 중에서 고르기만 합니다. 더 조심하라고 하거나 판단을 보류할 수는 있지만, 금지된 것을 허용하지는 않습니다. 권한이 없으면 Skyberga는 이 Mac이 판단할 수 있는 것만으로 결정합니다.',
    'Jev source': '판단을 돕는 곳',
    'Included in your plan, with a spending limit per person.':
      '요금제에 포함되며, 사람마다 사용 한도가 있습니다.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      '내 TypeSafe 키. 이 Mac의 키체인에만 저장되며, 요금은 TypeSafe가 청구합니다.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      '내 OpenRouter 키. 이 Mac의 키체인에만 저장되며, 요금은 OpenRouter가 청구합니다.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      '내 Google AI Studio 키. 무료로 쓸 수 있는 범위가 있고 응답이 빠릅니다.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      '내 OpenAI 키. 요금은 OpenAI가 청구합니다.',
    'Chosen, not in use': '선택됨, 사용 안 함',
    'the provider': '제공자',
    'where the credential comes from': '키를 가져올 곳',
    'voice or screen': '음성 또는 화면',
    'Live mode': 'Live 모드',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      '직접 고른 제공자 하나로 음성과 화면을 실시간으로. 보호된 앱과 비밀번호 필드에서는 모두 일시 중지됩니다.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      '제공자가 실패하면 Live는 멈추고 알려 줍니다. Skyberga는 스스로 제공자나 키를 바꾸지 않습니다.',
    'Voice|live': '음성',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live 모드가 켜져 있는 동안 마이크가 실시간으로 전송되고, 답은 음성으로 옵니다.',
    'Screen|live': '화면',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      '화면은 바뀔 때만, 초당 최대 1프레임으로 전송됩니다.',
    'Live provider': 'Live 제공자',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google의 음성 대화. 화면은 초당 최대 1프레임.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI의 음성 대화. 화면은 초당 최대 1프레임.',
    'Live credential': '사용하는 키',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud에 포함됩니다. 키가 필요 없습니다.',
    'Own key|live': '내 키',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      '선택한 제공자의 내 키. macOS 키체인에 저장되며, 요금은 제공자가 청구합니다.',
    'Allow Live mode': 'Live 모드 허용',
    'Choose the provider, the credential and what goes live first.':
      '먼저 제공자, 키, 실시간으로 보낼 것을 고르세요.',
    'In use now': '지금 사용 중',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '{name} 단축키를 기록 중입니다. 새 조합을 누르거나 Esc로 취소하세요.',
    'Press the new combination…': '새 조합을 누르세요…',
    Save: '저장',
    Cancel: '취소',
    'Remove {app}': '{app} 빼기',
    '{app} is already on your list.': '{app}은(는) 이미 목록에 있습니다.',
    '{app} is no longer protected by you.': '{app}은(는) 더 이상 직접 보호하지 않습니다.',
    Undo: '실행 취소',
    '{app} is already always protected.': '{app}은(는) 이미 항상 보호됩니다.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      '키가 없습니다. 그때까지 Skyberga는 이 Mac이 판단할 수 있는 것만으로 결정합니다.',
    'Add key': '키 추가',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      '키는 별도 창에 붙여 넣으며, 이 화면을 거치지 않고 이 Mac의 키체인으로 바로 저장됩니다.',
    Model: '모델',
    'Type the key in the Mexerica window that opened.': '열린 창에 키를 붙여 넣으세요.',
    Replace: '변경',
    '{spent} of {cap} this month': '이번 달 {spent} / {cap}',
    'Spending this month': '이번 달 사용액',
    'OpenRouter model': 'OpenRouter 모델',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': '이미 저장된 키 사용',
    'Stop using the key saved in Mexerica': 'Mexerica에 저장된 키 사용 중지',
    'Stop using it': '사용 중지',
    'Give the permission below first.': '먼저 아래 권한을 주세요.',
    'It is used only while the permission below is on.':
      '아래 권한이 켜져 있는 동안에만 사용됩니다.',
    'Add a key of your own, or use Mexerica Cloud.':
      '내 키를 추가하거나 Mexerica Cloud를 사용하세요.',
    'Use Mexerica Cloud': 'Mexerica Cloud 사용',
    'through Mexerica Cloud': 'Mexerica Cloud를 통해',
    'microphone only': '마이크만',
    'At least one of the two stays on.': '둘 중 하나는 켜진 상태로 남습니다.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      '위에서 고른 것에만 적용됩니다. 무엇이든 바뀌면 다시 묻습니다.',
    'microphone and screen': '마이크와 화면',
    'Choose the provider to see its key.': '제공자를 고르면 키가 보입니다.',
    'with your own key': '내 키로',
    'screen only': '화면만',
    'Allow sending live to {provider}?': '{provider}(으)로 실시간 전송을 허용할까요?',
    'Goes live: {media}. To: {provider}, {source}.':
      '실시간 전송: {media}. 대상: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      '보호된 앱과 비밀번호 필드에서는 모두 일시 중지됩니다.',
    'Jev source: {source}': '빠른 판단: {source}',
  },
  th: {
    'Use Skyberga on this Mac': 'ใช้ Skyberga บน Mac เครื่องนี้',
    'Turns on the floating panel and the pointing shortcut.': 'เปิดแผงลอยและคีย์ลัดสำหรับชี้',
    'Allow the modes that act': 'อนุญาตโหมดที่ลงมือทำ',
    'Listen while you point': 'ฟังขณะที่คุณชี้',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'ขณะกดคีย์ลัดค้างไว้ สิ่งที่คุณพูดจะกลายเป็นข้อความคำถาม ไม่มีอะไรถูกส่งก่อนที่คุณจะตรวจดู',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'ชี้บนหน้าจอว่าต้องคลิกตรงไหน และถ้าคุณอนุญาต จะลงมือทำแทนคุณบน Mac เครื่องนี้ คุณควบคุมได้เสมอ',
    'Point and Ask': 'ชี้และขอ',
    'Bring focus to Skyberga': 'ย้ายโฟกัสไปที่ Skyberga',
    Shortcuts: 'คีย์ลัด',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'ไม่รับชุดคีย์ที่มี Control + Option เพราะเป็นของ VoiceOver',
    'Hold the keys, point, and release.': 'กดคีย์ค้างไว้ ชี้ แล้วปล่อย',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'ย้ายคีย์บอร์ดไปที่แผง ไปที่การ์ดขออนุมัติถ้ามี',
    'Esc twice, from any app. This one is fixed.':
      'กด Esc สองครั้งจากแอปใดก็ได้ ปุ่มนี้เปลี่ยนไม่ได้',
    'I could not load these settings.': 'โหลดการตั้งค่านี้ไม่ได้',
    'I could not save that. Nothing changed.': 'บันทึกไม่ได้ ไม่มีอะไรเปลี่ยน',
    'Loading…': 'กำลังโหลด…',
    General: 'ทั่วไป',
    'Protected apps': 'แอปที่ได้รับการป้องกัน',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'ในแอปเหล่านี้ Skyberga จะไม่อ่านหน้าจอ ไม่ชี้ และไม่ลงมือทำ ในทุกโหมด',
    'Quick decisions (Jev)': 'การตัดสินใจด่วน',
    'Helps Skyberga choose between similar buttons on the screen.':
      'ช่วย Skyberga เลือกระหว่างปุ่มที่คล้ายกันบนหน้าจอ',
    'TypeSafe key': 'คีย์ TypeSafe',
    'Add the TypeSafe key': 'เพิ่มคีย์ TypeSafe',
    'Replace the TypeSafe key': 'เปลี่ยนคีย์ TypeSafe',
    'OpenRouter key': 'คีย์ OpenRouter',
    'Add the OpenRouter key': 'เพิ่มคีย์ OpenRouter',
    'Replace the OpenRouter key': 'เปลี่ยนคีย์ OpenRouter',
    'Gemini key': 'คีย์ Google',
    'Add the Gemini key': 'เพิ่มคีย์ Google',
    'Replace the Gemini key': 'เปลี่ยนคีย์ Google',
    'OpenAI key': 'คีย์ OpenAI',
    'Add the OpenAI key': 'เพิ่มคีย์ OpenAI',
    'Replace the OpenAI key': 'เปลี่ยนคีย์ OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'บันทึกไว้ในพวงกุญแจของ Mac เครื่องนี้',
    'Using the key already saved in Mexerica.':
      'กำลังใช้คีย์ที่บันทึกไว้แล้วใน เชื่อมต่อ AI ของคุณ',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'คีย์ที่บันทึกไว้ใน Mexerica ไม่อยู่แล้ว จะไม่ใช้คีย์อื่นแทน',
    'No key saved.': 'ยังไม่มีคีย์ที่บันทึกไว้',
    'Button “Send to Ana Souza”': 'ปุ่ม “ส่งถึง Ana Souza”',
    'Button “Send to ▮▮▮▮”': 'ปุ่ม “ส่งถึง ▮▮▮▮”',
    'Button “Export PDF”': 'ปุ่ม “ส่งออก PDF”',
    'Link “Contract 123.456.789-00”': 'ลิงก์ “สัญญา 123.456.789-00”',
    'Link “▮▮▮▮”': 'ลิงก์ “▮▮▮▮”',
    'On this Mac': 'บน Mac เครื่องนี้',
    'What is sent': 'สิ่งที่ส่งไป',
    'Send screen labels to Jev': 'ส่งชื่อปุ่มบนหน้าจอ',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'ส่งเฉพาะคำทั่วไปบนปุ่มและเมนูจากรายการคงที่ของ Mexerica พร้อมประเภทของตัวควบคุมแต่ละรายการและการกระทำที่ขอ ข้อความอื่นทั้งหมด เช่น ชื่อ ตัวเลข และชื่อเรื่อง จะถูกปิดไว้ก่อน',
    'Allow sending screen labels to Jev?': 'อนุญาตให้ส่งชื่อปุ่มบนหน้าจอไหม',
    Allow: 'อนุญาต',
    'Not now': 'ไว้ทีหลัง',
    'Hide the example': 'ซ่อนตัวอย่าง',
    'See an example of what is sent': 'ดูตัวอย่างสิ่งที่ส่งไป',
    'No answer': 'ไม่มีการตอบกลับ',
    'Key refused': 'คีย์ถูกปฏิเสธ',
    'Key missing': 'ไม่มีคีย์',
    'Monthly limit reached': 'ถึงขีดจำกัดรายเดือนแล้ว',
    'Your permission is missing': 'ยังไม่ได้รับอนุญาตจากคุณ',
    'Connection working · {model} answered in {ms} ms':
      'การเชื่อมต่อใช้งานได้ · {model} ตอบใน {ms} มิลลิวินาที',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'การเชื่อมต่อใช้งานได้ · ตอบใน {ms} มิลลิวินาที',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'กำลังทดสอบ…',
    'Test connection': 'ทดสอบการเชื่อมต่อ',
    'Always protected': 'ป้องกันเสมอ',
    'They come with Mexerica and cannot be removed.': 'มาพร้อมกับ Mexerica และลบออกไม่ได้',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'ไม่ได้รับรายการแอปที่ป้องกันเสมอจาก Mexerica ปิดการตั้งค่าแล้วเปิดใหม่',
    'Always protected, cannot be removed': 'ป้องกันเสมอ ลบออกไม่ได้',
    'Show fewer': 'แสดงน้อยลง',
    'See all {n} apps': 'ดูทั้ง {n} แอป',
    'It also applies to any password field, in any app.': 'ใช้กับช่องรหัสผ่านทุกช่องในทุกแอปด้วย',
    'Learn more': 'ดูข้อมูลเพิ่มเติม',
    'Show less': 'แสดงน้อยลง',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'บน Mac เครื่องนี้เท่านั้น',
    'Jev source: {source}, off. Only on this Mac.':
      'การตัดสินใจด่วน: {source} ปิดอยู่ บน Mac เครื่องนี้เท่านั้น',
    'Mexerica already has a Gemini key saved.':
      'คุณบันทึกคีย์ Google ไว้แล้วใน เชื่อมต่อ AI ของคุณ',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'การลงชื่อเข้าใช้แบบสมัครสมาชิกของ Antigravity ใช้ที่นี่ไม่ได้',
    'Mexerica already has an OpenAI key saved.':
      'คุณบันทึกคีย์ OpenAI ไว้แล้วใน เชื่อมต่อ AI ของคุณ',
    'The Codex subscription sign-in does not include the Decisions API.':
      'การลงชื่อเข้าใช้แบบสมัครสมาชิกของ Codex ใช้ที่นี่ไม่ได้',
    'no key is saved': 'ยังไม่มีคีย์ที่บันทึกไว้',
    'the key saved in Mexerica is no longer there': 'คีย์ที่บันทึกไว้ใน Mexerica ไม่อยู่แล้ว',
    'the key was refused': 'คีย์ถูกปฏิเสธ',
    'the monthly limit was reached': 'ถึงขีดจำกัดรายเดือนแล้ว',
    'there was no answer': 'ไม่มีการตอบกลับ',
    'In use now: only this Mac': 'ใช้งานอยู่ตอนนี้: Mac เครื่องนี้เท่านั้น',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'การตัดสินใจด่วนจะปิดอยู่จนกว่าคุณจะอนุญาตให้ส่งชื่อปุ่ม คุณเลือก {source} ไว้ใช้เมื่ออนุญาต',
    'You chose {source}, but {reason}. No other source steps in.':
      'คุณเลือก {source} แต่{reason} จะไม่มีตัวเลือกอื่นมาแทน',
    'In use now: {source}': 'ใช้งานอยู่ตอนนี้: {source}',
    'Missing: {missing}.': 'ยังขาด: {missing}',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'ไม่มีคีย์ เพิ่มคีย์เพื่อใช้โหมด Live',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'เลือกแล้ว ยังไม่ได้รับอนุญาต: {provider} {source} พร้อม{media}',
    'Ready: {provider} {source}, with {media}.': 'พร้อม: {provider} {source} พร้อม{media}',
    Space: 'Space',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option เป็นของ VoiceOver เลือกชุดคีย์อื่น',
    'Use at least two modifiers, or one modifier and a key.':
      'ใช้ปุ่มปรับแต่งอย่างน้อยสองปุ่ม หรือปุ่มปรับแต่งหนึ่งปุ่มกับอีกหนึ่งคีย์',
    'That key is reserved.': 'คีย์นั้นถูกสงวนไว้',
    'macOS already uses that combination.': 'macOS ใช้ชุดคีย์นั้นอยู่แล้ว',
    'Already in use by “{name}”.': '“{name}” ใช้อยู่แล้ว',
    'Nothing was changed.': 'ไม่มีอะไรเปลี่ยน',
    'Try again': 'ลองอีกครั้ง',
    'Skyberga settings are not available here': 'ใช้การตั้งค่า Skyberga ที่นี่ไม่ได้',
    'Skyberga is not available here': 'ใช้ Skyberga ที่นี่ไม่ได้',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'หน้าต่างนี้ไม่ได้เชื่อมต่อกับ Mexerica บน Mac เครื่องนี้ ไม่มีอะไรทำงานอยู่',
    Close: 'ปิด',
    'Shortcut for {name}: {keys}': 'คีย์ลัดของ {name}: {keys}',
    Change: 'เปลี่ยน',
    'Protected by you': 'ป้องกันโดยคุณ',
    'You have not added any app yet.': 'คุณยังไม่ได้เพิ่มแอปใด',
    'Add app': 'เพิ่มแอป',
    'I could not read this month’s spending.': 'อ่านค่าใช้จ่ายเดือนนี้ไม่ได้',
    'No silent switching.': 'ไม่มีอะไรเปลี่ยนเอง',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'ถ้าตัวเลือกที่เลือกไว้ล้มเหลว Skyberga จะแจ้งในแผงและทำต่อโดยไม่มีตัวช่วยนี้ และหยุดเมื่อไม่แน่ใจ จะไม่เปลี่ยนตัวเลือกเองเด็ดขาด',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'ตัวช่วยนี้แค่เลือกระหว่างปุ่มที่คล้ายกัน อาจขอให้ระวังมากขึ้นหรือไม่ออกความเห็นก็ได้ แต่จะไม่อนุญาตสิ่งที่ห้ามไว้ หากไม่มีการอนุญาตจากคุณ Skyberga จะตัดสินใจจากสิ่งที่ Mac เครื่องนี้ทำได้เท่านั้น',
    'Jev source': 'ใครช่วยตัดสินใจ',
    'Included in your plan, with a spending limit per person.':
      'รวมอยู่ในแผนของคุณ มีขีดจำกัดค่าใช้จ่ายต่อคน',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'คีย์ TypeSafe ของคุณ เก็บไว้ในพวงกุญแจของ Mac เครื่องนี้เท่านั้น และ TypeSafe เรียกเก็บเงินจากคุณ',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'คีย์ OpenRouter ของคุณ เก็บไว้ในพวงกุญแจของ Mac เครื่องนี้เท่านั้น และ OpenRouter เรียกเก็บเงินจากคุณ',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'คีย์ Google AI Studio ของคุณ ใช้ฟรีได้บางส่วนและตอบเร็ว',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'คีย์ OpenAI ของคุณ OpenAI เรียกเก็บเงินจากคุณ',
    'Chosen, not in use': 'เลือกแล้ว ไม่ได้ใช้',
    'the provider': 'ผู้ให้บริการ',
    'where the credential comes from': 'แหล่งที่มาของคีย์',
    'voice or screen': 'เสียงหรือหน้าจอ',
    'Live mode': 'โหมด Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'เสียงและหน้าจอแบบเรียลไทม์ กับผู้ให้บริการหนึ่งรายที่คุณเลือก แอปที่ได้รับการป้องกันและช่องรหัสผ่านจะหยุดทุกอย่างชั่วคราว',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'ถ้าผู้ให้บริการล้มเหลว Live จะหยุดและแจ้งให้ทราบ Skyberga จะไม่เปลี่ยนผู้ให้บริการหรือคีย์เอง',
    'Voice|live': 'เสียง',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'ไมโครโฟนของคุณจะถ่ายทอดสดขณะเปิดโหมด Live และคำตอบจะเป็นเสียงพูด',
    'Screen|live': 'หน้าจอ',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'หน้าจอของคุณจะส่งไปได้สูงสุด 1 เฟรมต่อวินาที เฉพาะเมื่อมีการเปลี่ยนแปลง',
    'Live provider': 'ผู้ให้บริการ Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'การสนทนาด้วยเสียงจาก Google พร้อมหน้าจอสูงสุด 1 เฟรมต่อวินาที',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'การสนทนาด้วยเสียงจาก OpenAI พร้อมหน้าจอสูงสุด 1 เฟรมต่อวินาที',
    'Live credential': 'คีย์ที่ใช้',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'รวมอยู่ใน Mexerica Cloud คุณไม่ต้องใช้คีย์',
    'Own key|live': 'คีย์ของคุณเอง',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'คีย์ของคุณสำหรับผู้ให้บริการที่เลือก เก็บไว้ในพวงกุญแจ macOS ผู้ให้บริการเรียกเก็บเงินจากคุณ',
    'Allow Live mode': 'อนุญาตโหมด Live',
    'Choose the provider, the credential and what goes live first.':
      'เลือกผู้ให้บริการ คีย์ และสิ่งที่จะถ่ายทอดสดก่อน',
    'In use now': 'ใช้งานอยู่ตอนนี้',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'กำลังบันทึกคีย์ลัดของ {name} กดชุดคีย์ใหม่ หรือ Esc เพื่อยกเลิก',
    'Press the new combination…': 'กดชุดคีย์ใหม่…',
    Save: 'บันทึก',
    Cancel: 'ยกเลิก',
    'Remove {app}': 'เอา {app} ออก',
    '{app} is already on your list.': '{app} อยู่ในรายการของคุณแล้ว',
    '{app} is no longer protected by you.': '{app} ไม่ได้รับการป้องกันโดยคุณอีกต่อไป',
    Undo: 'เลิกทำ',
    '{app} is already always protected.': '{app} ได้รับการป้องกันเสมออยู่แล้ว',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'ไม่มีคีย์ ระหว่างนี้ Skyberga จะตัดสินใจจากสิ่งที่ Mac เครื่องนี้ทำได้เท่านั้น',
    'Add key': 'เพิ่มคีย์',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'คีย์จะวางในหน้าต่างแยกและเข้าไปในพวงกุญแจของ Mac เครื่องนี้โดยตรง ไม่ผ่านหน้านี้',
    Model: 'โมเดล',
    'Type the key in the Mexerica window that opened.': 'วางคีย์ในหน้าต่างที่เปิดขึ้น',
    Replace: 'เปลี่ยน',
    '{spent} of {cap} this month': '{spent} จาก {cap} เดือนนี้',
    'Spending this month': 'ค่าใช้จ่ายเดือนนี้',
    'OpenRouter model': 'โมเดล OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'ใช้คีย์ที่บันทึกไว้แล้ว',
    'Stop using the key saved in Mexerica': 'เลิกใช้คีย์ที่บันทึกไว้ใน Mexerica',
    'Stop using it': 'เลิกใช้',
    'Give the permission below first.': 'ให้การอนุญาตด้านล่างก่อน',
    'It is used only while the permission below is on.': 'ใช้เฉพาะขณะที่การอนุญาตด้านล่างเปิดอยู่',
    'Add a key of your own, or use Mexerica Cloud.': 'เพิ่มคีย์ของคุณเอง หรือใช้ Mexerica Cloud',
    'Use Mexerica Cloud': 'ใช้ Mexerica Cloud',
    'through Mexerica Cloud': 'ผ่าน Mexerica Cloud',
    'microphone only': 'ไมโครโฟนเท่านั้น',
    'At least one of the two stays on.': 'อย่างน้อยหนึ่งในสองอย่างจะยังเปิดอยู่',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'ใช้เฉพาะกับสิ่งที่เลือกไว้ด้านบน ถ้ามีอะไรเปลี่ยน จะขออนุญาตใหม่',
    'microphone and screen': 'ไมโครโฟนและหน้าจอ',
    'Choose the provider to see its key.': 'เลือกผู้ให้บริการเพื่อดูคีย์',
    'with your own key': 'ด้วยคีย์ของคุณเอง',
    'screen only': 'หน้าจอเท่านั้น',
    'Allow sending live to {provider}?': 'อนุญาตให้ถ่ายทอดสดไปยัง {provider} ไหม',
    'Goes live: {media}. To: {provider}, {source}.':
      'ถ่ายทอดสด: {media} ไปยัง: {provider}, {source}',
    'Protected apps and password fields pause everything.':
      'แอปที่ได้รับการป้องกันและช่องรหัสผ่านจะหยุดทุกอย่างชั่วคราว',
    'Jev source: {source}': 'การตัดสินใจด่วน: {source}',
  },
  'zh-CN': {
    'Use Skyberga on this Mac': '在这台 Mac 上使用 Skyberga',
    'Turns on the floating panel and the pointing shortcut.': '打开悬浮面板和指向快捷键。',
    'Allow the modes that act': '允许会操作的模式',
    'Listen while you point': '指向时聆听',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      '按住快捷键时，你说的话会变成问题的文字。在你确认之前不会发送任何内容。',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      '在屏幕上告诉你该点哪里，如果你允许，还会在这台 Mac 上替你操作。控制权始终在你手里。',
    'Point and Ask': '指向并提问',
    'Bring focus to Skyberga': '把焦点移到 Skyberga',
    Shortcuts: '快捷键',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      '不接受包含 Control + Option 的组合：它们属于 VoiceOver。',
    'Hold the keys, point, and release.': '按住按键，指向，然后松开。',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      '把键盘焦点移到面板：如果有审批卡片，就移到卡片上。',
    'Esc twice, from any app. This one is fixed.': '在任何 App 中按两次 Esc。这个是固定的。',
    'I could not load these settings.': '无法加载这些设置。',
    'I could not save that. Nothing changed.': '无法保存。没有任何更改。',
    'Loading…': '正在加载…',
    General: '通用',
    'Protected apps': '受保护的 App',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      '在这些 App 中，Skyberga 在任何模式下都不读取屏幕、不指向、也不操作。',
    'Quick decisions (Jev)': '快速决策',
    'Helps Skyberga choose between similar buttons on the screen.':
      '帮助 Skyberga 在屏幕上相似的按钮之间做选择。',
    'TypeSafe key': 'TypeSafe 密钥',
    'Add the TypeSafe key': '添加 TypeSafe 密钥',
    'Replace the TypeSafe key': '更换 TypeSafe 密钥',
    'OpenRouter key': 'OpenRouter 密钥',
    'Add the OpenRouter key': '添加 OpenRouter 密钥',
    'Replace the OpenRouter key': '更换 OpenRouter 密钥',
    'Gemini key': 'Google 密钥',
    'Add the Gemini key': '添加 Google 密钥',
    'Replace the Gemini key': '更换 Google 密钥',
    'OpenAI key': 'OpenAI 密钥',
    'Add the OpenAI key': '添加 OpenAI 密钥',
    'Replace the OpenAI key': '更换 OpenAI 密钥',
    'Saved in the macOS Keychain. It is never shown again.': '已保存在这台 Mac 的钥匙串中。',
    'Using the key already saved in Mexerica.': '正在使用已保存在“连接你的 AI”中的密钥。',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      '保存在 Mexerica 中的密钥已不存在。不会用其他密钥代替。',
    'No key saved.': '尚未保存密钥。',
    'Button “Send to Ana Souza”': '按钮“发送给 Ana Souza”',
    'Button “Send to ▮▮▮▮”': '按钮“发送给 ▮▮▮▮”',
    'Button “Export PDF”': '按钮“导出 PDF”',
    'Link “Contract 123.456.789-00”': '链接“合同 123.456.789-00”',
    'Link “▮▮▮▮”': '链接“▮▮▮▮”',
    'On this Mac': '在这台 Mac 上',
    'What is sent': '发送的内容',
    'Send screen labels to Jev': '发送屏幕上的按钮名称',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      '只发送 Mexerica 固定列表中的常见按钮和菜单字词，以及各控件的类型和所请求的操作。其他任何文字，例如姓名、数字和标题，都会先被遮盖。',
    'Allow sending screen labels to Jev?': '允许发送屏幕上的按钮名称吗？',
    Allow: '允许',
    'Not now': '以后再说',
    'Hide the example': '隐藏示例',
    'See an example of what is sent': '查看发送内容的示例',
    'No answer': '无响应',
    'Key refused': '密钥被拒绝',
    'Key missing': '缺少密钥',
    'Monthly limit reached': '已达到本月上限',
    'Your permission is missing': '缺少你的授权',
    'Connection working · {model} answered in {ms} ms': '连接正常 · {model} 在 {ms} 毫秒内响应',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': '连接正常 · 在 {ms} 毫秒内响应',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': '正在测试…',
    'Test connection': '测试连接',
    'Always protected': '始终受保护',
    'They come with Mexerica and cannot be removed.': '随 Mexerica 提供，无法移除。',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      '未从 Mexerica 收到始终受保护的 App 列表。请关闭设置后重新打开。',
    'Always protected, cannot be removed': '始终受保护，无法移除',
    'Show fewer': '收起',
    'See all {n} apps': '查看全部 {n} 个 App',
    'It also applies to any password field, in any app.': '也适用于任何 App 中的任何密码字段。',
    'Learn more': '了解更多',
    'Show less': '收起',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': '仅在这台 Mac 上',
    'Jev source: {source}, off. Only on this Mac.': '快速决策：{source}，已关闭。仅在这台 Mac 上。',
    'Mexerica already has a Gemini key saved.': '你已在“连接你的 AI”中保存了 Google 密钥。',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity 订阅登录在这里不可用。',
    'Mexerica already has an OpenAI key saved.': '你已在“连接你的 AI”中保存了 OpenAI 密钥。',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex 订阅登录在这里不可用。',
    'no key is saved': '没有保存密钥',
    'the key saved in Mexerica is no longer there': '保存在 Mexerica 中的密钥已不存在',
    'the key was refused': '密钥被拒绝',
    'the monthly limit was reached': '已达到本月上限',
    'there was no answer': '没有响应',
    'In use now: only this Mac': '当前使用：仅这台 Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      '在你允许发送按钮名称之前，快速决策保持关闭。你已选好 {source}，等你允许时使用。',
    'You chose {source}, but {reason}. No other source steps in.':
      '你选择了 {source}，但{reason}。不会有其他选项代替。',
    'In use now: {source}': '当前使用：{source}',
    'Missing: {missing}.': '还缺：{missing}。',
    'The key is missing. Live does not start without it, and no other credential is used.':
      '缺少密钥。添加一个才能使用 Live 模式。',
    'Chosen, without permission: {provider} {source}, with {media}.':
      '已选择，未授权：{provider} {source}，{media}。',
    'Ready: {provider} {source}, with {media}.': '就绪：{provider} {source}，{media}。',
    Space: '空格',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option 属于 VoiceOver。请选择其他组合。',
    'Use at least two modifiers, or one modifier and a key.':
      '至少使用两个修饰键，或一个修饰键加一个按键。',
    'That key is reserved.': '该按键已被保留。',
    'macOS already uses that combination.': 'macOS 已在使用该组合。',
    'Already in use by “{name}”.': '已被“{name}”使用。',
    'Nothing was changed.': '没有任何更改。',
    'Try again': '重试',
    'Skyberga settings are not available here': '这里无法使用 Skyberga 设置',
    'Skyberga is not available here': '这里无法使用 Skyberga',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      '此窗口未连接到这台 Mac 上的 Mexerica。没有任何内容在运行。',
    Close: '关闭',
    'Shortcut for {name}: {keys}': '{name} 的快捷键：{keys}',
    Change: '更改',
    'Protected by you': '由你保护',
    'You have not added any app yet.': '你还没有添加任何 App。',
    'Add app': '添加 App',
    'I could not read this month’s spending.': '无法读取本月的花费。',
    'No silent switching.': '不会自行更换。',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      '如果所选选项失败，Skyberga 会在面板中告诉你，并在没有这项帮助的情况下继续，有疑问时就停下。它绝不会自行更换选项。',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      '这项帮助只在相似的按钮之间做选择。它可以要求更谨慎或不作判断，但绝不会放行被禁止的操作。没有你的授权时，Skyberga 只根据这台 Mac 能判断的内容来决定。',
    'Jev source': '由谁帮助决策',
    'Included in your plan, with a spending limit per person.':
      '包含在你的方案中，每人有花费上限。',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      '你的 TypeSafe 密钥。只保存在这台 Mac 的钥匙串中，由 TypeSafe 向你收费。',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      '你的 OpenRouter 密钥。只保存在这台 Mac 的钥匙串中，由 OpenRouter 向你收费。',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      '你的 Google AI Studio 密钥。有免费额度，响应快。',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      '你的 OpenAI 密钥。由 OpenAI 向你收费。',
    'Chosen, not in use': '已选择，未使用',
    'the provider': '服务商',
    'where the credential comes from': '密钥来源',
    'voice or screen': '语音或屏幕',
    'Live mode': 'Live 模式',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      '由你选择的一家服务商实时处理语音和屏幕。受保护的 App 和密码字段会暂停一切。',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      '如果服务商出错，Live 会停止并告诉你。Skyberga 绝不会自行更换服务商或密钥。',
    'Voice|live': '语音',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live 模式打开期间，你的麦克风会实时发送，回答以语音给出。',
    'Screen|live': '屏幕',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      '你的屏幕仅在变化时发送，最多每秒 1 帧。',
    'Live provider': 'Live 服务商',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google 的语音对话，屏幕最多每秒 1 帧。',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI 的语音对话，屏幕最多每秒 1 帧。',
    'Live credential': '使用的密钥',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      '包含在 Mexerica Cloud 中。你不需要密钥。',
    'Own key|live': '自己的密钥',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      '你在所选服务商的密钥，保存在 macOS 钥匙串中。由服务商向你收费。',
    'Allow Live mode': '允许 Live 模式',
    'Choose the provider, the credential and what goes live first.':
      '请先选择服务商、密钥以及要实时发送的内容。',
    'In use now': '当前使用',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '正在录制 {name} 的快捷键。按下新的组合，或按 Esc 取消。',
    'Press the new combination…': '按下新的组合…',
    Save: '保存',
    Cancel: '取消',
    'Remove {app}': '移除 {app}',
    '{app} is already on your list.': '{app} 已在你的列表中。',
    '{app} is no longer protected by you.': '{app} 不再由你保护。',
    Undo: '撤销',
    '{app} is already always protected.': '{app} 已始终受保护。',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      '缺少密钥。在此之前，Skyberga 只根据这台 Mac 能判断的内容来决定。',
    'Add key': '添加密钥',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      '密钥在单独的窗口中粘贴，直接存入这台 Mac 的钥匙串，不经过此页面。',
    Model: '模型',
    'Type the key in the Mexerica window that opened.': '请在打开的窗口中粘贴密钥。',
    Replace: '更换',
    '{spent} of {cap} this month': '本月 {spent} / {cap}',
    'Spending this month': '本月花费',
    'OpenRouter model': 'OpenRouter 模型',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': '使用已保存的密钥',
    'Stop using the key saved in Mexerica': '停止使用保存在 Mexerica 中的密钥',
    'Stop using it': '停止使用',
    'Give the permission below first.': '请先授予下方的权限。',
    'It is used only while the permission below is on.': '仅在下方权限打开时使用。',
    'Add a key of your own, or use Mexerica Cloud.': '添加你自己的密钥，或使用 Mexerica Cloud。',
    'Use Mexerica Cloud': '使用 Mexerica Cloud',
    'through Mexerica Cloud': '通过 Mexerica Cloud',
    'microphone only': '仅麦克风',
    'At least one of the two stays on.': '两者中至少有一个保持打开。',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      '只适用于上面所选的内容。如有任何变化，我会再次询问。',
    'microphone and screen': '麦克风和屏幕',
    'Choose the provider to see its key.': '选择服务商后即可看到它的密钥。',
    'with your own key': '使用你自己的密钥',
    'screen only': '仅屏幕',
    'Allow sending live to {provider}?': '允许实时发送到 {provider} 吗？',
    'Goes live: {media}. To: {provider}, {source}.':
      '实时发送：{media}。发送到：{provider}，{source}。',
    'Protected apps and password fields pause everything.': '受保护的 App 和密码字段会暂停一切。',
    'Jev source: {source}': '快速决策：{source}',
  },
  'zh-TW': {
    'Use Skyberga on this Mac': '在這台 Mac 上使用 Skyberga',
    'Turns on the floating panel and the pointing shortcut.': '開啟懸浮面板和指向快捷鍵。',
    'Allow the modes that act': '允許會操作的模式',
    'Listen while you point': '指向時聆聽',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      '按住快捷鍵時，你說的話會變成問題的文字。在你確認之前不會發送任何內容。',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      '在螢幕上告訴你該點哪裡，如果你允許，還會在這台 Mac 上替你操作。控制權始終在你手裡。',
    'Point and Ask': '指向並提問',
    'Bring focus to Skyberga': '把焦點移到 Skyberga',
    Shortcuts: '快捷鍵',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      '不接受包含 Control + Option 的組合：它們屬於 VoiceOver。',
    'Hold the keys, point, and release.': '按住按鍵，指向，然後鬆開。',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      '把鍵盤焦點移到面板：如果有審批卡片，就移到卡片上。',
    'Esc twice, from any app. This one is fixed.': '在任何 App 中按兩次 Esc。這個是固定的。',
    'I could not load these settings.': '無法載入這些設定。',
    'I could not save that. Nothing changed.': '無法儲存。沒有任何更改。',
    'Loading…': '正在載入…',
    General: '通用',
    'Protected apps': '受保護的 App',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      '在這些 App 中，Skyberga 在任何模式下都不讀取螢幕、不指向、也不操作。',
    'Quick decisions (Jev)': '快速決策',
    'Helps Skyberga choose between similar buttons on the screen.':
      '幫助 Skyberga 在螢幕上相似的按鈕之間做選擇。',
    'TypeSafe key': 'TypeSafe 金鑰',
    'Add the TypeSafe key': '新增 TypeSafe 金鑰',
    'Replace the TypeSafe key': '更換 TypeSafe 金鑰',
    'OpenRouter key': 'OpenRouter 金鑰',
    'Add the OpenRouter key': '新增 OpenRouter 金鑰',
    'Replace the OpenRouter key': '更換 OpenRouter 金鑰',
    'Gemini key': 'Google 金鑰',
    'Add the Gemini key': '新增 Google 金鑰',
    'Replace the Gemini key': '更換 Google 金鑰',
    'OpenAI key': 'OpenAI 金鑰',
    'Add the OpenAI key': '新增 OpenAI 金鑰',
    'Replace the OpenAI key': '更換 OpenAI 金鑰',
    'Saved in the macOS Keychain. It is never shown again.': '已儲存在這台 Mac 的鑰匙串中。',
    'Using the key already saved in Mexerica.': '正在使用已儲存在「連接你的 AI」中的金鑰。',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      '儲存在 Mexerica 中的金鑰已不存在。不會用其他金鑰代替。',
    'No key saved.': '尚未儲存金鑰。',
    'Button “Send to Ana Souza”': '按鈕「傳送給 Ana Souza」',
    'Button “Send to ▮▮▮▮”': '按鈕「傳送給 ▮▮▮▮」',
    'Button “Export PDF”': '按鈕「匯出 PDF」',
    'Link “Contract 123.456.789-00”': '連結「合約 123.456.789-00」',
    'Link “▮▮▮▮”': '連結「▮▮▮▮」',
    'On this Mac': '在這台 Mac 上',
    'What is sent': '傳送的內容',
    'Send screen labels to Jev': '傳送螢幕上的按鈕名稱',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      '只傳送 Mexerica 固定清單中的常見按鈕與選單字詞，以及各控制項的類型和所要求的動作。其他任何文字，例如姓名、數字和標題，都會先被遮蓋。',
    'Allow sending screen labels to Jev?': '允許傳送螢幕上的按鈕名稱嗎？',
    Allow: '允許',
    'Not now': '以後再說',
    'Hide the example': '隱藏示例',
    'See an example of what is sent': '檢視傳送內容的示例',
    'No answer': '無響應',
    'Key refused': '金鑰被拒絕',
    'Key missing': '缺少金鑰',
    'Monthly limit reached': '已達到本月上限',
    'Your permission is missing': '缺少你的授權',
    'Connection working · {model} answered in {ms} ms': '連線正常 · {model} 在 {ms} 毫秒內響應',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': '連線正常 · 在 {ms} 毫秒內響應',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': '正在測試…',
    'Test connection': '測試連線',
    'Always protected': '始終受保護',
    'They come with Mexerica and cannot be removed.': '隨 Mexerica 提供，無法移除。',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      '未從 Mexerica 收到始終受保護的 App 列表。請關閉設定後重新開啟。',
    'Always protected, cannot be removed': '始終受保護，無法移除',
    'Show fewer': '收合',
    'See all {n} apps': '檢視全部 {n} 個 App',
    'It also applies to any password field, in any app.': '也適用於任何 App 中的任何密碼欄位。',
    'Learn more': '了解更多',
    'Show less': '收合',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': '僅在這台 Mac 上',
    'Jev source: {source}, off. Only on this Mac.': '快速決策：{source}，已關閉。僅在這台 Mac 上。',
    'Mexerica already has a Gemini key saved.': '你已在「連接你的 AI」中儲存了 Google 金鑰。',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity 訂閱登入在這裡不可用。',
    'Mexerica already has an OpenAI key saved.': '你已在「連接你的 AI」中儲存了 OpenAI 金鑰。',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex 訂閱登入在這裡不可用。',
    'no key is saved': '沒有儲存金鑰',
    'the key saved in Mexerica is no longer there': '儲存在 Mexerica 中的金鑰已不存在',
    'the key was refused': '金鑰被拒絕',
    'the monthly limit was reached': '已達到本月上限',
    'there was no answer': '沒有響應',
    'In use now: only this Mac': '當前使用：僅這台 Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      '在你允許傳送按鈕名稱之前，快速決策保持關閉。你已選好 {source}，等你允許時使用。',
    'You chose {source}, but {reason}. No other source steps in.':
      '你選擇了 {source}，但{reason}。不會有其他選項代替。',
    'In use now: {source}': '當前使用：{source}',
    'Missing: {missing}.': '還缺：{missing}。',
    'The key is missing. Live does not start without it, and no other credential is used.':
      '缺少金鑰。新增一個才能使用 Live 模式。',
    'Chosen, without permission: {provider} {source}, with {media}.':
      '已選擇，未授權：{provider} {source}，{media}。',
    'Ready: {provider} {source}, with {media}.': '就緒：{provider} {source}，{media}。',
    Space: '空格',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option 屬於 VoiceOver。請選擇其他組合。',
    'Use at least two modifiers, or one modifier and a key.':
      '至少使用兩個修飾鍵，或一個修飾鍵加一個按鍵。',
    'That key is reserved.': '該按鍵已被保留。',
    'macOS already uses that combination.': 'macOS 已在使用該組合。',
    'Already in use by “{name}”.': '已被「{name}」使用。',
    'Nothing was changed.': '沒有任何更改。',
    'Try again': '重試',
    'Skyberga settings are not available here': '這裡無法使用 Skyberga 設定',
    'Skyberga is not available here': '這裡無法使用 Skyberga',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      '此視窗未連線到這台 Mac 上的 Mexerica。沒有任何內容在執行。',
    Close: '關閉',
    'Shortcut for {name}: {keys}': '{name} 的快捷鍵：{keys}',
    Change: '更改',
    'Protected by you': '由你保護',
    'You have not added any app yet.': '你還沒有新增任何 App。',
    'Add app': '新增 App',
    'I could not read this month’s spending.': '無法讀取本月的花費。',
    'No silent switching.': '不會自行更換。',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      '如果所選選項失敗，Skyberga 會在面板中告訴你，並在沒有這項幫助的情況下繼續，有疑問時就停下。它絕不會自行更換選項。',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      '這項幫助只在相似的按鈕之間做選擇。它可以要求更謹慎或不作判斷，但絕不會放行被禁止的操作。沒有你的授權時，Skyberga 只根據這台 Mac 能判斷的內容來決定。',
    'Jev source': '由誰幫助決策',
    'Included in your plan, with a spending limit per person.':
      '包含在你的方案中，每人有花費上限。',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      '你的 TypeSafe 金鑰。只儲存在這台 Mac 的鑰匙串中，由 TypeSafe 向你收費。',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      '你的 OpenRouter 金鑰。只儲存在這台 Mac 的鑰匙串中，由 OpenRouter 向你收費。',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      '你的 Google AI Studio 金鑰。有免費額度，響應快。',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      '你的 OpenAI 金鑰。由 OpenAI 向你收費。',
    'Chosen, not in use': '已選擇，未使用',
    'the provider': '供應商',
    'where the credential comes from': '金鑰來源',
    'voice or screen': '語音或螢幕',
    'Live mode': 'Live 模式',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      '由你選擇的一家供應商即時處理語音和螢幕。受保護的 App 和密碼欄位會暫停一切。',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      '如果供應商出錯，Live 會停止並告訴你。Skyberga 絕不會自行更換供應商或金鑰。',
    'Voice|live': '語音',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live 模式開啟期間，你的麥克風會即時傳送，回答以語音給出。',
    'Screen|live': '螢幕',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      '你的螢幕僅在變化時傳送，最多每秒 1 幀。',
    'Live provider': 'Live 供應商',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google 的語音對話，螢幕最多每秒 1 幀。',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI 的語音對話，螢幕最多每秒 1 幀。',
    'Live credential': '使用的金鑰',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      '包含在 Mexerica Cloud 中。你不需要金鑰。',
    'Own key|live': '自己的金鑰',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      '你在所選供應商的金鑰，儲存在 macOS 鑰匙串中。由供應商向你收費。',
    'Allow Live mode': '允許 Live 模式',
    'Choose the provider, the credential and what goes live first.':
      '請先選擇供應商、金鑰以及要即時傳送的內容。',
    'In use now': '當前使用',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '正在錄製 {name} 的快捷鍵。按下新的組合，或按 Esc 取消。',
    'Press the new combination…': '按下新的組合…',
    Save: '儲存',
    Cancel: '取消',
    'Remove {app}': '移除 {app}',
    '{app} is already on your list.': '{app} 已在你的列表中。',
    '{app} is no longer protected by you.': '{app} 不再由你保護。',
    Undo: '撤銷',
    '{app} is already always protected.': '{app} 已始終受保護。',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      '缺少金鑰。在此之前，Skyberga 只根據這台 Mac 能判斷的內容來決定。',
    'Add key': '新增金鑰',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      '金鑰在單獨的視窗中貼上，直接存入這台 Mac 的鑰匙串，不經過此頁面。',
    Model: '模型',
    'Type the key in the Mexerica window that opened.': '請在開啟的視窗中貼上金鑰。',
    Replace: '更換',
    '{spent} of {cap} this month': '本月 {spent} / {cap}',
    'Spending this month': '本月花費',
    'OpenRouter model': 'OpenRouter 模型',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': '使用已儲存的金鑰',
    'Stop using the key saved in Mexerica': '停止使用儲存在 Mexerica 中的金鑰',
    'Stop using it': '停止使用',
    'Give the permission below first.': '請先授予下方的權限。',
    'It is used only while the permission below is on.': '僅在下方權限開啟時使用。',
    'Add a key of your own, or use Mexerica Cloud.': '新增你自己的金鑰，或使用 Mexerica Cloud。',
    'Use Mexerica Cloud': '使用 Mexerica Cloud',
    'through Mexerica Cloud': '通過 Mexerica Cloud',
    'microphone only': '僅麥克風',
    'At least one of the two stays on.': '兩者中至少有一個保持開啟。',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      '只適用於上面所選的內容。如有任何變化，我會再次詢問。',
    'microphone and screen': '麥克風和螢幕',
    'Choose the provider to see its key.': '選擇供應商後即可看到它的金鑰。',
    'with your own key': '使用你自己的金鑰',
    'screen only': '僅螢幕',
    'Allow sending live to {provider}?': '允許即時傳送到 {provider} 嗎？',
    'Goes live: {media}. To: {provider}, {source}.':
      '即時傳送：{media}。傳送到：{provider}，{source}。',
    'Protected apps and password fields pause everything.': '受保護的 App 和密碼欄位會暫停一切。',
    'Jev source: {source}': '快速決策：{source}',
  },
  'es-AR': {
    'Use Skyberga on this Mac': 'Usar Skyberga en este Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Activa el panel flotante y el atajo para señalar.',
    'Allow the modes that act': 'Permitir los modos que actúan',
    'Listen while you point': 'Escuchar mientras señalás',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Con el atajo apretado, lo que decís se convierte en el texto de la pregunta. No se envía nada antes de que lo revises.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Te muestra en la pantalla dónde hacer clic y, si lo permitís, actúa por vos en este Mac. El control siempre es tuyo.',
    'Point and Ask': 'Señalar y Pedir',
    'Bring focus to Skyberga': 'Llevar el foco a Skyberga',
    Shortcuts: 'Atajos',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'No se aceptan combinaciones con Control + Opción: son de VoiceOver.',
    'Hold the keys, point, and release.': 'Mantené las teclas, señalá y soltá.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Lleva el teclado al panel: a la tarjeta de aprobación, si hay una.',
    'Esc twice, from any app. This one is fixed.':
      'Esc dos veces, desde cualquier app. Este es fijo.',
    'I could not load these settings.': 'No pude cargar estos ajustes.',
    'I could not save that. Nothing changed.': 'No pude guardarlo. No cambió nada.',
    'Loading…': 'Cargando…',
    General: 'General',
    'Protected apps': 'Apps protegidas',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'En estas apps Skyberga no lee la pantalla, no señala ni actúa, en ningún modo.',
    'Quick decisions (Jev)': 'Decisiones rápidas',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Ayuda a Skyberga a elegir entre botones parecidos en la pantalla.',
    'TypeSafe key': 'Clave de TypeSafe',
    'Add the TypeSafe key': 'Agregar la clave de TypeSafe',
    'Replace the TypeSafe key': 'Cambiar la clave de TypeSafe',
    'OpenRouter key': 'Clave de OpenRouter',
    'Add the OpenRouter key': 'Agregar la clave de OpenRouter',
    'Replace the OpenRouter key': 'Cambiar la clave de OpenRouter',
    'Gemini key': 'Clave de Google',
    'Add the Gemini key': 'Agregar la clave de Google',
    'Replace the Gemini key': 'Cambiar la clave de Google',
    'OpenAI key': 'Clave de OpenAI',
    'Add the OpenAI key': 'Agregar la clave de OpenAI',
    'Replace the OpenAI key': 'Cambiar la clave de OpenAI',
    'Saved in the macOS Keychain. It is never shown again.': 'Guardada en el Llavero de este Mac.',
    'Using the key already saved in Mexerica.': 'Usando la clave ya guardada en Conecta tu IA.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'La clave guardada en Mexerica ya no está. No se usa ninguna otra en su lugar.',
    'No key saved.': 'No hay ninguna clave guardada.',
    'Button “Send to Ana Souza”': 'Botón “Enviar a Ana Souza”',
    'Button “Send to ▮▮▮▮”': 'Botón “Enviar a ▮▮▮▮”',
    'Button “Export PDF”': 'Botón “Exportar PDF”',
    'Link “Contract 123.456.789-00”': 'Enlace “Contrato 123.456.789-00”',
    'Link “▮▮▮▮”': 'Enlace “▮▮▮▮”',
    'On this Mac': 'En este Mac',
    'What is sent': 'Lo que se envía',
    'Send screen labels to Jev': 'Enviar los nombres de los botones de la pantalla',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Solo salen palabras comunes de botones y menús de una lista fija de Mexerica, con el tipo de cada control y la acción pedida. Cualquier otro texto, como nombres, números y títulos, se tapa antes.',
    'Allow sending screen labels to Jev?':
      '¿Permitir el envío de los nombres de los botones de la pantalla?',
    Allow: 'Permitir',
    'Not now': 'Ahora no',
    'Hide the example': 'Ocultar el ejemplo',
    'See an example of what is sent': 'Ver un ejemplo de lo que se envía',
    'No answer': 'Sin respuesta',
    'Key refused': 'Clave rechazada',
    'Key missing': 'Falta la clave',
    'Monthly limit reached': 'Límite del mes alcanzado',
    'Your permission is missing': 'Falta tu permiso',
    'Connection working · {model} answered in {ms} ms':
      'Conexión funcionando · {model} respondió en {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Conexión funcionando · respondió en {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Probando…',
    'Test connection': 'Probar conexión',
    'Always protected': 'Siempre protegidas',
    'They come with Mexerica and cannot be removed.': 'Vienen con Mexerica y no se pueden quitar.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'La lista de apps siempre protegidas no llegó de Mexerica. Cerrá Ajustes y abrilós de nuevo.',
    'Always protected, cannot be removed': 'Siempre protegida, no se puede quitar',
    'Show fewer': 'Mostrar menos',
    'See all {n} apps': 'Ver las {n} apps',
    'It also applies to any password field, in any app.':
      'También vale para cualquier campo de contraseña, en cualquier app.',
    'Learn more': 'Más información',
    'Show less': 'Mostrar menos',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Solo en este Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Decisiones rápidas: {source}, desactivadas. Solo en este Mac.',
    'Mexerica already has a Gemini key saved.':
      'Ya guardaste una clave de Google en Conecta tu IA.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'El inicio de sesión de la suscripción de Antigravity no sirve acá.',
    'Mexerica already has an OpenAI key saved.':
      'Ya guardaste una clave de OpenAI en Conecta tu IA.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'El inicio de sesión de la suscripción de Codex no sirve acá.',
    'no key is saved': 'no hay ninguna clave guardada',
    'the key saved in Mexerica is no longer there': 'la clave guardada en Mexerica ya no está',
    'the key was refused': 'la clave fue rechazada',
    'the monthly limit was reached': 'se alcanzó el límite del mes',
    'there was no answer': 'no hubo respuesta',
    'In use now: only this Mac': 'En uso ahora: solo este Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Las decisiones rápidas están desactivadas hasta que permitas enviar los nombres de los botones. Elegiste {source} para cuando lo permitas.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Elegiste {source}, pero {reason}. Ninguna otra opción entra en su lugar.',
    'In use now: {source}': 'En uso ahora: {source}',
    'Missing: {missing}.': 'Falta: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Falta la clave. Agregá una para usar el Modo Live.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Elegido, sin permiso: {provider} {source}, con {media}.',
    'Ready: {provider} {source}, with {media}.': 'Listo: {provider} {source}, con {media}.',
    Space: 'Espacio',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Opción pertenece a VoiceOver. Elegí otra combinación.',
    'Use at least two modifiers, or one modifier and a key.':
      'Usá al menos dos modificadores, o un modificador y una tecla.',
    'That key is reserved.': 'Esa tecla está reservada.',
    'macOS already uses that combination.': 'macOS ya usa esa combinación.',
    'Already in use by “{name}”.': 'Ya la usa “{name}”.',
    'Nothing was changed.': 'No se cambió nada.',
    'Try again': 'Intentar de nuevo',
    'Skyberga settings are not available here': 'Los ajustes de Skyberga no están disponibles acá',
    'Skyberga is not available here': 'Skyberga no está disponible acá',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Esta ventana no está conectada a Mexerica en este Mac. No hay nada corriendo.',
    Close: 'Cerrar',
    'Shortcut for {name}: {keys}': 'Atajo de {name}: {keys}',
    Change: 'Cambiar',
    'Protected by you': 'Protegidas por vos',
    'You have not added any app yet.': 'Todavía no agregaste ninguna app.',
    'Add app': 'Agregar app',
    'I could not read this month’s spending.': 'No pude leer el gasto de este mes.',
    'No silent switching.': 'Nada cambia solo.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Si la opción elegida falla, Skyberga lo avisa en el panel y sigue sin esa ayuda, frenando si tiene dudas. Nunca cambia de opción por su cuenta.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Esta ayuda solo elige entre botones parecidos. Puede pedir más cuidado o no opinar, pero nunca permite lo que está prohibido. Sin tu permiso, Skyberga decide solo con lo que resuelve este Mac.',
    'Jev source': 'Quién ayuda a decidir',
    'Included in your plan, with a spending limit per person.':
      'Incluido en tu plan, con límite de gasto por persona.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Tu clave de TypeSafe. Se queda solo en el Llavero de este Mac, y TypeSafe te cobra a vos.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Tu clave de OpenRouter. Se queda solo en el Llavero de este Mac, y OpenRouter te cobra a vos.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Tu clave de Google AI Studio. Tiene uso gratuito y responde rápido.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Tu clave de OpenAI. OpenAI te cobra a vos.',
    'Chosen, not in use': 'Elegida, sin usar',
    'the provider': 'el proveedor',
    'where the credential comes from': 'de dónde viene la clave',
    'voice or screen': 'voz o pantalla',
    'Live mode': 'Modo Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Voz y pantalla en tiempo real, con un proveedor que elegís vos. Las apps protegidas y los campos de contraseña pausan todo.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Si el proveedor falla, Live frena y avisa. Skyberga nunca cambia de proveedor ni de clave por su cuenta.',
    'Voice|live': 'Voz',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Tu micrófono va en vivo mientras el Modo Live está activado, y la respuesta llega hablada.',
    'Screen|live': 'Pantalla',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Tu pantalla va a hasta 1 cuadro por segundo, solo cuando cambia.',
    'Live provider': 'Proveedor de Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Conversación por voz de Google, con la pantalla a hasta 1 cuadro por segundo.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Conversación por voz de OpenAI, con la pantalla a hasta 1 cuadro por segundo.',
    'Live credential': 'Clave usada',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Incluido en Mexerica Cloud. No necesitás clave.',
    'Own key|live': 'Clave propia',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Tu propia clave del proveedor elegido, guardada en el Llavero de macOS. El proveedor te cobra a vos.',
    'Allow Live mode': 'Permitir Modo Live',
    'Choose the provider, the credential and what goes live first.':
      'Elegí primero el proveedor, la clave y qué va en vivo.',
    'In use now': 'En uso ahora',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Grabando el atajo para {name}. Presioná la nueva combinación o Esc para cancelar.',
    'Press the new combination…': 'Presioná la nueva combinación…',
    Save: 'Guardar',
    Cancel: 'Cancelar',
    'Remove {app}': 'Quitar {app}',
    '{app} is already on your list.': '{app} ya está en tu lista.',
    '{app} is no longer protected by you.': '{app} ya no está protegida por vos.',
    Undo: 'Deshacer',
    '{app} is already always protected.': '{app} ya está siempre protegida.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Falta la clave. Hasta entonces Skyberga decide solo con lo que resuelve este Mac.',
    'Add key': 'Agregar clave',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica abre una ventana propia para la clave. Va directo al Llavero y nunca pasa por esta página.',
    Model: 'Modelo',
    'Type the key in the Mexerica window that opened.':
      'Escribí la clave en la ventana de Mexerica que se abrió.',
    Replace: 'Cambiar',
    '{spent} of {cap} this month': '{spent} de {cap} este mes',
    'Spending this month': 'Gasto de este mes',
    'OpenRouter model': 'Modelo de OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Usar la clave ya guardada en Mexerica',
    'Stop using the key saved in Mexerica': 'Dejar de usar la clave guardada en Mexerica',
    'Stop using it': 'Dejar de usarla',
    'Give the permission below first.': 'Primero da el permiso de abajo.',
    'It is used only while the permission below is on.':
      'Se usa solo mientras el permiso de abajo esté activado.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Agregá una clave propia o usá Mexerica Cloud.',
    'Use Mexerica Cloud': 'Usar Mexerica Cloud',
    'through Mexerica Cloud': 'a través de Mexerica Cloud',
    'microphone only': 'solo micrófono',
    'At least one of the two stays on.': 'Al menos uno de los dos queda activado.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Solo cubre lo elegido arriba. Si cambiás el proveedor, la clave o qué va en vivo, vuelvo a preguntar.',
    'microphone and screen': 'micrófono y pantalla',
    'Choose the provider to see its key.': 'Elegí el proveedor para ver su clave.',
    'with your own key': 'con tu propia clave',
    'screen only': 'solo pantalla',
    'Allow sending live to {provider}?': '¿Permitir enviar en vivo a {provider}?',
    'Goes live: {media}. To: {provider}, {source}.':
      'Va en vivo: {media}. Para: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Las apps protegidas y los campos de contraseña pausan todo.',
    'Jev source: {source}': 'Decisiones rápidas: {source}',
  },
  'pt-PT': {
    'Use Skyberga on this Mac': 'Usar o Skyberga neste Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Ativa o painel flutuante e o atalho para apontar.',
    'Allow the modes that act': 'Permitir os modos que agem',
    'Listen while you point': 'Ouvir enquanto aponta',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Com o atalho premido, o que diz torna-se o texto da pergunta. Nada é enviado antes de rever.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Mostra no ecrã onde clicar e, se permitir, age por si neste Mac. Tem sempre o controlo.',
    'Point and Ask': 'Apontar e Perguntar',
    'Bring focus to Skyberga': 'Trazer o foco para o Skyberga',
    Shortcuts: 'Atalhos',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Combinações com Control + Option não são aceites: pertencem ao VoiceOver.',
    'Hold the keys, point, and release.': 'Mantenha as teclas, aponte e liberte.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Coloca o teclado no painel: no cartão de aprovação, se existir.',
    'Esc twice, from any app. This one is fixed.':
      'Esc duas vezes, a partir de qualquer app. Este é fixo.',
    'I could not load these settings.': 'Não foi possível carregar estas definições.',
    'I could not save that. Nothing changed.': 'Não foi possível guardar isso. Nada mudou.',
    'Loading…': 'A carregar…',
    General: 'Geral',
    'Protected apps': 'Apps protegidas',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'Nestas apps o Skyberga não lê o ecrã, não aponta nem age, em nenhum modo.',
    'Quick decisions (Jev)': 'Decisões rápidas',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Ajuda o Skyberga a escolher entre botões parecidos no ecrã.',
    'TypeSafe key': 'Chave TypeSafe',
    'Add the TypeSafe key': 'Adicionar a chave TypeSafe',
    'Replace the TypeSafe key': 'Substituir a chave TypeSafe',
    'OpenRouter key': 'Chave OpenRouter',
    'Add the OpenRouter key': 'Adicionar a chave OpenRouter',
    'Replace the OpenRouter key': 'Substituir a chave OpenRouter',
    'Gemini key': 'Chave Google',
    'Add the Gemini key': 'Adicionar a chave Google',
    'Replace the Gemini key': 'Substituir a chave Google',
    'OpenAI key': 'Chave OpenAI',
    'Add the OpenAI key': 'Adicionar a chave OpenAI',
    'Replace the OpenAI key': 'Substituir a chave OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'Guardada nas Chaves do macOS. Nunca mais é mostrada.',
    'Using the key already saved in Mexerica.': 'A usar a chave já guardada no Mexerica.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'A chave guardada no Mexerica já não está lá. Nenhuma outra chave é usada no lugar.',
    'No key saved.': 'Nenhuma chave guardada.',
    'Button “Send to Ana Souza”': 'Botão “Enviar para Ana Souza”',
    'Button “Send to ▮▮▮▮”': 'Botão “Enviar para ▮▮▮▮”',
    'Button “Export PDF”': 'Botão “Exportar PDF”',
    'Link “Contract 123.456.789-00”': 'Ligação “Contrato 123.456.789-00”',
    'Link “▮▮▮▮”': 'Ligação “▮▮▮▮”',
    'On this Mac': 'Neste Mac',
    'What is sent': 'O que é enviado',
    'Send screen labels to Jev': 'Enviar nomes dos botões do ecrã',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Só saem palavras comuns de botões e menus de uma lista fixa do Mexerica, com o tipo de cada controlo e a ação pedida. Qualquer outro texto, como nomes, números e títulos, é tapado antes.',
    'Allow sending screen labels to Jev?': 'Permitir enviar os nomes dos botões do ecrã?',
    Allow: 'Permitir',
    'Not now': 'Agora não',
    'Hide the example': 'Ocultar o exemplo',
    'See an example of what is sent': 'Ver um exemplo do que é enviado',
    'No answer': 'Sem resposta',
    'Key refused': 'Chave recusada',
    'Key missing': 'Falta a chave',
    'Monthly limit reached': 'Limite mensal atingido',
    'Your permission is missing': 'Falta a sua permissão',
    'Connection working · {model} answered in {ms} ms':
      'Ligação a funcionar · {model} respondeu em {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Ligação a funcionar · respondeu em {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'A testar…',
    'Test connection': 'Testar ligação',
    'Always protected': 'Sempre protegidas',
    'They come with Mexerica and cannot be removed.':
      'Vêm com o Mexerica e não podem ser removidas.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'A lista de apps sempre protegidas não chegou do Mexerica. Feche as Definições e abra novamente.',
    'Always protected, cannot be removed': 'Sempre protegida, não pode ser removida',
    'Show fewer': 'Mostrar menos',
    'See all {n} apps': 'Ver todas as {n} apps',
    'It also applies to any password field, in any app.':
      'Aplica-se também a qualquer campo de palavra-passe, em qualquer app.',
    'Learn more': 'Saber mais',
    'Show less': 'Mostrar menos',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Apenas neste Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Decisões rápidas: {source}, desligado. Apenas neste Mac.',
    'Mexerica already has a Gemini key saved.': 'O Mexerica já tem uma chave Gemini guardada.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'O início de sessão da subscrição Antigravity não funciona aqui.',
    'Mexerica already has an OpenAI key saved.': 'O Mexerica já tem uma chave OpenAI guardada.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'O início de sessão da subscrição Codex não funciona aqui.',
    'no key is saved': 'nenhuma chave está guardada',
    'the key saved in Mexerica is no longer there': 'a chave guardada no Mexerica já não está lá',
    'the key was refused': 'a chave foi recusada',
    'the monthly limit was reached': 'o limite mensal foi atingido',
    'there was no answer': 'não houve resposta',
    'In use now: only this Mac': 'Em uso agora: apenas este Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'As decisões rápidas estão desligadas até permitir enviar nomes de botões. Escolheu {source} para quando permitir.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Escolheu {source}, mas {reason}. Nenhuma outra opção entra no lugar.',
    'In use now: {source}': 'Em uso agora: {source}',
    'Missing: {missing}.': 'Falta: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Falta a chave. O Live não inicia sem ela e nenhuma outra credencial é usada.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Escolhido, sem permissão: {provider} {source}, com {media}.',
    'Ready: {provider} {source}, with {media}.': 'Pronto: {provider} {source}, com {media}.',
    Space: 'Espaço',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option pertence ao VoiceOver. Escolha outra combinação.',
    'Use at least two modifiers, or one modifier and a key.':
      'Use pelo menos dois modificadores, ou um modificador e uma tecla.',
    'That key is reserved.': 'Essa tecla está reservada.',
    'macOS already uses that combination.': 'O macOS já usa essa combinação.',
    'Already in use by “{name}”.': 'Já em uso por “{name}”.',
    'Nothing was changed.': 'Nada foi alterado.',
    'Try again': 'Tentar novamente',
    'Skyberga settings are not available here':
      'As definições do Skyberga não estão disponíveis aqui',
    'Skyberga is not available here': 'O Skyberga não está disponível aqui',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Esta janela não está ligada ao Mexerica neste Mac. Nada está a correr.',
    Close: 'Fechar',
    'Shortcut for {name}: {keys}': 'Atalho de {name}: {keys}',
    Change: 'Alterar',
    'Protected by you': 'Protegidas por si',
    'You have not added any app yet.': 'Ainda não adicionou nenhuma app.',
    'Add app': 'Adicionar app',
    'I could not read this month’s spending.': 'Não foi possível ler o gasto deste mês.',
    'No silent switching.': 'Nada muda sozinho.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Se a opção escolhida falhar, o Skyberga avisa no painel e continua sem essa ajuda, parando em caso de dúvida. Nunca muda de opção sozinho.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Esta ajuda apenas desempata entre botões parecidos. Pode pedir mais cuidado ou abster-se, mas nunca permite o proibido. Sem a sua permissão, o Skyberga decide apenas com o que este Mac resolve.',
    'Jev source': 'Quem ajuda a decidir',
    'Included in your plan, with a spending limit per person.':
      'Incluído no seu plano, com limite de gasto por pessoa.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'A sua chave TypeSafe, guardada nas Chaves do macOS. A TypeSafe cobra-lhe diretamente.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'A sua chave OpenRouter, guardada nas Chaves do macOS. O OpenRouter cobra-lhe diretamente.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'A sua chave Google AI Studio. Tem nível gratuito e responde depressa.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'A sua chave OpenAI Platform. A OpenAI cobra-lhe diretamente.',
    'Chosen, not in use': 'Escolhida, sem uso',
    'the provider': 'o fornecedor',
    'where the credential comes from': 'de onde vem a credencial',
    'voice or screen': 'voz ou ecrã',
    'Live mode': 'Modo Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Voz e ecrã em tempo real, com um fornecedor à sua escolha. Apps protegidas e campos de palavra-passe pausam tudo.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Se o fornecedor escolhido falhar, o Live para e avisa. O Skyberga nunca muda de fornecedor nem de credencial sozinho.',
    'Voice|live': 'Voz',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'O seu microfone fica em direto enquanto o Modo Live está ativo e a resposta é falada.',
    'Screen|live': 'Ecrã',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'O seu ecrã vai até 1 fotograma por segundo, apenas quando muda.',
    'Live provider': 'Fornecedor do Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Conversa por voz da Google, com ecrã até 1 fotograma por segundo.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Conversa por voz da OpenAI, com ecrã até 1 fotograma por segundo.',
    'Live credential': 'Credencial do Live',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'O Mexerica Cloud emite uma credencial temporária. Não precisa de chave.',
    'Own key|live': 'Chave própria',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'A sua própria chave para o fornecedor escolhido, guardada nas Chaves do macOS.',
    'Allow Live mode': 'Permitir Modo Live',
    'Choose the provider, the credential and what goes live first.':
      'Escolha primeiro o fornecedor, a credencial e o que vai em direto.',
    'In use now': 'Em uso agora',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'A gravar o atalho para {name}. Prima a nova combinação ou Esc para cancelar.',
    'Press the new combination…': 'Prima a nova combinação…',
    Save: 'Guardar',
    Cancel: 'Cancelar',
    'Remove {app}': 'Remover {app}',
    '{app} is already on your list.': '{app} já está na sua lista.',
    '{app} is no longer protected by you.': '{app} já não está protegida por si.',
    Undo: 'Anular',
    '{app} is already always protected.': '{app} já está sempre protegida.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Falta a chave. Até lá, o Skyberga decide apenas com o que este Mac resolve.',
    'Add key': 'Adicionar chave',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'O Mexerica abre uma janela própria para a chave. Vai direto para as Chaves e nunca passa por esta página.',
    Model: 'Modelo',
    'Type the key in the Mexerica window that opened.':
      'Escreva a chave na janela do Mexerica que abriu.',
    Replace: 'Substituir',
    '{spent} of {cap} this month': '{spent} de {cap} este mês',
    'Spending this month': 'Gasto deste mês',
    'OpenRouter model': 'Modelo OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Usar a chave já guardada no Mexerica',
    'Stop using the key saved in Mexerica': 'Deixar de usar a chave guardada no Mexerica',
    'Stop using it': 'Deixar de usar',
    'Give the permission below first.': 'Dê primeiro a permissão abaixo.',
    'It is used only while the permission below is on.':
      'É usada apenas enquanto a permissão abaixo estiver ativa.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Adicione uma chave própria ou use o Mexerica Cloud.',
    'Use Mexerica Cloud': 'Usar Mexerica Cloud',
    'through Mexerica Cloud': 'através do Mexerica Cloud',
    'microphone only': 'só microfone',
    'At least one of the two stays on.': 'Pelo menos um dos dois fica ligado.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Cobre apenas o que está escolhido acima. Se mudar o fornecedor, a credencial ou o que vai em direto, voltarei a perguntar.',
    'microphone and screen': 'microfone e ecrã',
    'Choose the provider to see its key.': 'Escolha o fornecedor para ver a sua chave.',
    'with your own key': 'com a sua própria chave',
    'screen only': 'só ecrã',
    'Allow sending live to {provider}?': 'Permitir enviar em direto para {provider}?',
    'Goes live: {media}. To: {provider}, {source}.':
      'Vai em direto: {media}. Para: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Apps protegidas e campos de palavra-passe pausam tudo.',
    'Jev source: {source}': 'Decisões rápidas: {source}',
  },
  hi: {
    'Use Skyberga on this Mac': 'इस Mac पर Skyberga इस्तेमाल करें',
    'Turns on the floating panel and the pointing shortcut.':
      'फ़्लोटिंग पैनल और दिखाने का शॉर्टकट चालू करता है।',
    'Allow the modes that act': 'काम करने वाले मोड की अनुमति दें',
    'Listen while you point': 'दिखाते समय सुनें',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'शॉर्टकट दबाकर रखने पर आपकी बात सवाल बन जाती है। जाँच से पहले कुछ नहीं भेजा जाता।',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'स्क्रीन पर कहाँ क्लिक करना है दिखाता है और अनुमति देने पर इस Mac पर आपके लिए काम करता है। नियंत्रण हमेशा आपके पास रहता है।',
    'Point and Ask': 'दिखाएँ और पूछें',
    'Bring focus to Skyberga': 'Skyberga पर फ़ोकस लाएँ',
    Shortcuts: 'शॉर्टकट',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Control + Option वाले संयोजन स्वीकार नहीं हैं: वे VoiceOver के हैं।',
    'Hold the keys, point, and release.': 'कुंजियाँ दबाए रखें, दिखाएँ और छोड़ें।',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'कीबोर्ड को पैनल में ले जाता है।',
    'Esc twice, from any app. This one is fixed.': 'किसी भी ऐप से दो बार Esc। यह तय है।',
    'I could not load these settings.': 'ये सेटिंग्स लोड नहीं हो सकीं।',
    'I could not save that. Nothing changed.': 'सहेजा नहीं जा सका। कुछ नहीं बदला।',
    'Loading…': 'लोड हो रहा है…',
    General: 'सामान्य',
    'Protected apps': 'सुरक्षित ऐप',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'इन ऐप में Skyberga स्क्रीन नहीं पढ़ता, नहीं दिखाता और काम नहीं करता।',
    'Quick decisions (Jev)': 'तेज़ निर्णय',
    'Helps Skyberga choose between similar buttons on the screen.':
      'स्क्रीन पर एक जैसे बटनों में से चुनने में Skyberga की मदद करता है।',
    'TypeSafe key': 'TypeSafe कुंजी',
    'Add the TypeSafe key': 'TypeSafe कुंजी जोड़ें',
    'Replace the TypeSafe key': 'TypeSafe कुंजी बदलें',
    'OpenRouter key': 'OpenRouter कुंजी',
    'Add the OpenRouter key': 'OpenRouter कुंजी जोड़ें',
    'Replace the OpenRouter key': 'OpenRouter कुंजी बदलें',
    'Gemini key': 'Google कुंजी',
    'Add the Gemini key': 'Google कुंजी जोड़ें',
    'Replace the Gemini key': 'Google कुंजी बदलें',
    'OpenAI key': 'OpenAI कुंजी',
    'Add the OpenAI key': 'OpenAI कुंजी जोड़ें',
    'Replace the OpenAI key': 'OpenAI कुंजी बदलें',
    'Saved in the macOS Keychain. It is never shown again.':
      'macOS कीचेन में सहेजी गई। यह फिर कभी नहीं दिखाई जाएगी।',
    'Using the key already saved in Mexerica.':
      'Mexerica में पहले से सहेजी कुंजी इस्तेमाल हो रही है।',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Mexerica में सहेजी कुंजी अब नहीं है। कोई अन्य कुंजी इस्तेमाल नहीं होगी।',
    'No key saved.': 'कोई कुंजी सहेजी नहीं है।',
    'Button “Send to Ana Souza”': 'बटन “Ana को भेजें”',
    'Button “Send to ▮▮▮▮”': 'बटन “▮▮▮▮ को भेजें”',
    'Button “Export PDF”': 'बटन “PDF निर्यात करें”',
    'Link “Contract 123.456.789-00”': 'लिंक “अनुबंध 123.456.789-00”',
    'Link “▮▮▮▮”': 'लिंक “▮▮▮▮”',
    'On this Mac': 'इस Mac पर',
    'What is sent': 'क्या भेजा जाता है',
    'Send screen labels to Jev': 'स्क्रीन बटन के नाम भेजें',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'केवल Mexerica की तय सूची के आम बटन और मेनू शब्द, हर कंट्रोल का प्रकार और माँगी गई क्रिया भेजी जाती है। नाम, संख्या और शीर्षक जैसा बाकी सारा टेक्स्ट पहले छिपा दिया जाता है।',
    'Allow sending screen labels to Jev?': 'स्क्रीन बटन के नाम भेजने की अनुमति दें?',
    Allow: 'अनुमति दें',
    'Not now': 'अभी नहीं',
    'Hide the example': 'उदाहरण छिपाएँ',
    'See an example of what is sent': 'भेजे जाने वाले डेटा का उदाहरण देखें',
    'No answer': 'कोई जवाब नहीं',
    'Key refused': 'कुंजी मना की गई',
    'Key missing': 'कुंजी नहीं है',
    'Monthly limit reached': 'मासिक सीमा पूरी हुई',
    'Your permission is missing': 'आपकी अनुमति नहीं है',
    'Connection working · {model} answered in {ms} ms':
      'कनेक्शन ठीक है · {model} ने {ms} ms में जवाब दिया',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'कनेक्शन ठीक है · {ms} ms में जवाब',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'जाँच हो रही है…',
    'Test connection': 'कनेक्शन जाँचें',
    'Always protected': 'हमेशा सुरक्षित',
    'They come with Mexerica and cannot be removed.':
      'ये Mexerica के साथ आती हैं और हटाई नहीं जा सकतीं।',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'सुरक्षित ऐप की सूची नहीं मिली। सेटिंग्स बंद करके फिर खोलें।',
    'Always protected, cannot be removed': 'हमेशा सुरक्षित, हटाया नहीं जा सकता',
    'Show fewer': 'कम दिखाएँ',
    'See all {n} apps': 'सभी {n} ऐप देखें',
    'It also applies to any password field, in any app.':
      'यह किसी भी ऐप के पासवर्ड फ़ील्ड पर भी लागू होता है।',
    'Learn more': 'और जानें',
    'Show less': 'कम दिखाएँ',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'केवल इस Mac पर',
    'Jev source: {source}, off. Only on this Mac.': 'तेज़ निर्णय: {source}, बंद। केवल इस Mac पर।',
    'Mexerica already has a Gemini key saved.': 'Mexerica में पहले से Gemini कुंजी सहेजी है।',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity सदस्यता लॉगिन यहाँ काम नहीं करता।',
    'Mexerica already has an OpenAI key saved.': 'Mexerica में पहले से OpenAI कुंजी सहेजी है।',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex सदस्यता लॉगिन यहाँ काम नहीं करता।',
    'no key is saved': 'कोई कुंजी सहेजी नहीं है',
    'the key saved in Mexerica is no longer there': 'Mexerica में सहेजी कुंजी अब नहीं है',
    'the key was refused': 'कुंजी मना कर दी गई',
    'the monthly limit was reached': 'मासिक सीमा पूरी हो गई',
    'there was no answer': 'कोई जवाब नहीं मिला',
    'In use now: only this Mac': 'अभी इस्तेमाल में: केवल यह Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'जब तक आप अनुमति नहीं देते, तेज़ निर्णय बंद हैं। चुना गया: {source}।',
    'You chose {source}, but {reason}. No other source steps in.':
      'आपने {source} चुना, पर {reason}। कोई दूसरा स्रोत नहीं लिया जाएगा।',
    'In use now: {source}': 'अभी इस्तेमाल में: {source}',
    'Missing: {missing}.': 'कमी: {missing}।',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'कुंजी नहीं है। बिना इसके Live शुरू नहीं होगा।',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'चुना गया, बिना अनुमति: {provider} {source}, {media}।',
    'Ready: {provider} {source}, with {media}.': 'तैयार: {provider} {source}, {media}।',
    Space: 'स्पेस',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option VoiceOver का है। कोई और संयोजन चुनें।',
    'Use at least two modifiers, or one modifier and a key.':
      'कम से कम दो मॉडिफ़ायर, या एक मॉडिफ़ायर और एक कुंजी इस्तेमाल करें।',
    'That key is reserved.': 'वह कुंजी आरक्षित है।',
    'macOS already uses that combination.': 'macOS पहले से उस संयोजन का उपयोग करता है।',
    'Already in use by “{name}”.': 'पहले से “{name}” में इस्तेमाल है।',
    'Nothing was changed.': 'कुछ नहीं बदला।',
    'Try again': 'फिर कोशिश करें',
    'Skyberga settings are not available here': 'Skyberga सेटिंग्स यहाँ उपलब्ध नहीं हैं',
    'Skyberga is not available here': 'Skyberga यहाँ उपलब्ध नहीं है',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'यह विंडो इस Mac पर Mexerica से जुड़ी नहीं है।',
    Close: 'बंद करें',
    'Shortcut for {name}: {keys}': '{name} के लिए शॉर्टकट: {keys}',
    Change: 'बदलें',
    'Protected by you': 'आपके द्वारा सुरक्षित',
    'You have not added any app yet.': 'आपने अभी तक कोई ऐप नहीं जोड़ा।',
    'Add app': 'ऐप जोड़ें',
    'I could not read this month’s spending.': 'इस महीने का खर्च पढ़ा नहीं जा सका।',
    'No silent switching.': 'चुपचाप कोई बदलाव नहीं।',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'यदि चुना गया स्रोत विफल हो, तो Skyberga बताएगा और बिना इसके आगे बढ़ेगा।',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'यह केवल एक जैसे बटनों में मदद करता है। अनुमति के बिना केवल यह Mac।',
    'Jev source': 'निर्णय स्रोत',
    'Included in your plan, with a spending limit per person.':
      'आपके प्लान में शामिल, प्रति व्यक्ति खर्च सीमा के साथ।',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'आपकी TypeSafe कुंजी macOS कीचेन में। बिल TypeSafe से आता है।',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'आपकी OpenRouter कुंजी macOS कीचेन में। बिल OpenRouter से आता है।',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'आपकी Google AI Studio कुंजी। मुफ़्त स्तर है और तेज़ जवाब देती है।',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'आपकी OpenAI Platform कुंजी। बिल OpenAI से आता है।',
    'Chosen, not in use': 'चुना गया, इस्तेमाल में नहीं',
    'the provider': 'प्रदाता',
    'where the credential comes from': 'कुंजी कहाँ से आती है',
    'voice or screen': 'आवाज़ या स्क्रीन',
    'Live mode': 'Live मोड',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'आपके चुने हुए प्रदाता के साथ रीयल टाइम में आवाज़ और स्क्रीन। सुरक्षित ऐप और पासवर्ड फ़ील्ड सब रोक देते हैं।',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'प्रदाता विफल होने पर Live रुकता है और बताता है। Skyberga खुद कभी नहीं बदलता।',
    'Voice|live': 'आवाज़',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live मोड चालू होने पर माइक्रोफ़ोन लाइव रहता है और जवाब बोला जाता है।',
    'Screen|live': 'स्क्रीन',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'स्क्रीन बदलाव होने पर 1 फ़्रेम प्रति सेकंड तक जाती है।',
    'Live provider': 'Live प्रदाता',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google की आवाज़ बातचीत, 1 फ़्रेम प्रति सेकंड तक स्क्रीन के साथ।',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI की आवाज़ बातचीत, 1 फ़्रेम प्रति सेकंड तक स्क्रीन के साथ।',
    'Live credential': 'Live कुंजी',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud अस्थायी पहुँच देता है। आपको कुंजी नहीं चाहिए।',
    'Own key|live': 'अपनी कुंजी',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'चुने हुए प्रदाता के लिए आपकी कुंजी, macOS कीचेन में सुरक्षित।',
    'Allow Live mode': 'Live मोड की अनुमति दें',
    'Choose the provider, the credential and what goes live first.':
      'पहले प्रदाता, कुंजी और क्या भेजना है चुनें।',
    'In use now': 'अभी इस्तेमाल में',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '{name} के लिए शॉर्टकट रिकॉर्ड हो रहा है। नया संयोजन दबाएँ या रद्द के लिए Esc।',
    'Press the new combination…': 'नया संयोजन दबाएँ…',
    Save: 'सहेजें',
    Cancel: 'रद्द करें',
    'Remove {app}': '{app} हटाएँ',
    '{app} is already on your list.': '{app} पहले से आपकी सूची में है।',
    '{app} is no longer protected by you.': '{app} अब आपके द्वारा सुरक्षित नहीं है।',
    Undo: 'पूर्ववत करें',
    '{app} is already always protected.': '{app} पहले से हमेशा सुरक्षित है।',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'कुंजी नहीं है। तब तक Skyberga केवल इसी Mac से निर्णय लेता है।',
    'Add key': 'कुंजी जोड़ें',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica कुंजी के लिए अलग विंडो खोलता है। यह सीधे कीचेन में जाती है।',
    Model: 'मॉडल',
    'Type the key in the Mexerica window that opened.':
      'खुली हुई Mexerica विंडो में कुंजी टाइप करें।',
    Replace: 'बदलें',
    '{spent} of {cap} this month': 'इस महीने {cap} में से {spent}',
    'Spending this month': 'इस महीने का खर्च',
    'OpenRouter model': 'OpenRouter मॉडल',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Mexerica में पहले से सहेजी कुंजी इस्तेमाल करें',
    'Stop using the key saved in Mexerica': 'Mexerica में सहेजी कुंजी बंद करें',
    'Stop using it': 'इस्तेमाल बंद करें',
    'Give the permission below first.': 'पहले नीचे की अनुमति दें।',
    'It is used only while the permission below is on.':
      'केवल तब तक उपयोग होती है जब तक अनुमति चालू है।',
    'Add a key of your own, or use Mexerica Cloud.':
      'अपनी कुंजी जोड़ें या Mexerica Cloud इस्तेमाल करें।',
    'Use Mexerica Cloud': 'Mexerica Cloud इस्तेमाल करें',
    'through Mexerica Cloud': 'Mexerica Cloud के माध्यम से',
    'microphone only': 'केवल माइक्रोफ़ोन',
    'At least one of the two stays on.': 'दोनों में से कम से कम एक चालू रहता है।',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'यह केवल ऊपर चुने गए पर लागू होता है। बदलाव पर फिर पूछा जाएगा।',
    'microphone and screen': 'माइक्रोफ़ोन और स्क्रीन',
    'Choose the provider to see its key.': 'कुंजी देखने के लिए प्रदाता चुनें।',
    'with your own key': 'अपनी कुंजी के साथ',
    'screen only': 'केवल स्क्रीन',
    'Allow sending live to {provider}?': '{provider} को लाइव भेजने की अनुमति दें?',
    'Goes live: {media}. To: {provider}, {source}.':
      'लाइव जा रहा है: {media}। किसे: {provider}, {source}।',
    'Protected apps and password fields pause everything.':
      'सुरक्षित ऐप और पासवर्ड फ़ील्ड सब रोक देते हैं।',
    'Jev source: {source}': 'तेज़ निर्णय: {source}',
  },
  it: {
    'Use Skyberga on this Mac': 'Usa Skyberga su questo Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Attiva il pannello mobile e la scorciatoia per indicare.',
    'Allow the modes that act': 'Consenti le modalità che agiscono',
    'Listen while you point': 'Ascolta mentre indichi',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Tenendo premuta la scorciatoia, ciò che dici diventa il testo della domanda. Nulla viene inviato prima del tuo controllo.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Mostra sullo schermo dove cliccare e, se lo consenti, agisce per te su questo Mac. Hai sempre il controllo.',
    'Point and Ask': 'Indica e chiedi',
    'Bring focus to Skyberga': 'Porta il focus su Skyberga',
    Shortcuts: 'Scorciatoie',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Le combinazioni con Control + Option non sono accettate: appartengono a VoiceOver.',
    'Hold the keys, point, and release.': 'Tieni premuti i tasti, indica e rilascia.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Sposta la tastiera nel pannello: sulla scheda di approvazione, se presente.',
    'Esc twice, from any app. This one is fixed.':
      'Esc due volte, da qualsiasi app. Questa è fissa.',
    'I could not load these settings.': 'Impossibile caricare queste impostazioni.',
    'I could not save that. Nothing changed.': 'Impossibile salvare. Non è cambiato nulla.',
    'Loading…': 'Caricamento…',
    General: 'Generale',
    'Protected apps': 'App protette',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'In queste app Skyberga non legge lo schermo, non indica e non agisce, in nessuna modalità.',
    'Quick decisions (Jev)': 'Decisioni rapide',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Aiuta Skyberga a scegliere tra pulsanti simili sullo schermo.',
    'TypeSafe key': 'Chiave TypeSafe',
    'Add the TypeSafe key': 'Aggiungi la chiave TypeSafe',
    'Replace the TypeSafe key': 'Sostituisci la chiave TypeSafe',
    'OpenRouter key': 'Chiave OpenRouter',
    'Add the OpenRouter key': 'Aggiungi la chiave OpenRouter',
    'Replace the OpenRouter key': 'Sostituisci la chiave OpenRouter',
    'Gemini key': 'Chiave Google',
    'Add the Gemini key': 'Aggiungi la chiave Google',
    'Replace the Gemini key': 'Sostituisci la chiave Google',
    'OpenAI key': 'Chiave OpenAI',
    'Add the OpenAI key': 'Aggiungi la chiave OpenAI',
    'Replace the OpenAI key': 'Sostituisci la chiave OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'Salvata nel Portachiavi di macOS. Non verrà più mostrata.',
    'Using the key already saved in Mexerica.': 'Uso della chiave già salvata in Mexerica.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'La chiave salvata in Mexerica non c’è più. Non viene usata nessun’altra chiave.',
    'No key saved.': 'Nessuna chiave salvata.',
    'Button “Send to Ana Souza”': 'Pulsante “Invia ad Ana Souza”',
    'Button “Send to ▮▮▮▮”': 'Pulsante “Invia ad ▮▮▮▮”',
    'Button “Export PDF”': 'Pulsante “Esporta PDF”',
    'Link “Contract 123.456.789-00”': 'Link “Contratto 123.456.789-00”',
    'Link “▮▮▮▮”': 'Link “▮▮▮▮”',
    'On this Mac': 'Su questo Mac',
    'What is sent': 'Cosa viene inviato',
    'Send screen labels to Jev': 'Invia i nomi dei pulsanti sullo schermo',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Escono solo parole comuni di pulsanti e menu da un elenco fisso di Mexerica, con il tipo di ogni controllo e l’azione richiesta. Qualsiasi altro testo, come nomi, numeri e titoli, viene prima coperto.',
    'Allow sending screen labels to Jev?':
      'Consentire l’invio dei nomi dei pulsanti sullo schermo?',
    Allow: 'Consenti',
    'Not now': 'Non ora',
    'Hide the example': 'Nascondi l’esempio',
    'See an example of what is sent': 'Vedi un esempio di ciò che viene inviato',
    'No answer': 'Nessuna risposta',
    'Key refused': 'Chiave rifiutata',
    'Key missing': 'Chiave mancante',
    'Monthly limit reached': 'Limite mensile raggiunto',
    'Your permission is missing': 'Manca la tua autorizzazione',
    'Connection working · {model} answered in {ms} ms':
      'Connessione attiva · {model} ha risposto in {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Connessione attiva · risposta in {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Test in corso…',
    'Test connection': 'Testa connessione',
    'Always protected': 'Sempre protette',
    'They come with Mexerica and cannot be removed.':
      'Arrivano con Mexerica e non possono essere rimosse.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'L’elenco delle app sempre protette non è arrivato da Mexerica. Chiudi Impostazioni e riaprile.',
    'Always protected, cannot be removed': 'Sempre protetta, non rimovibile',
    'Show fewer': 'Mostra meno',
    'See all {n} apps': 'Vedi tutte le {n} app',
    'It also applies to any password field, in any app.':
      'Si applica anche a qualsiasi campo password, in qualsiasi app.',
    'Learn more': 'Scopri di più',
    'Show less': 'Mostra meno',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Solo su questo Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Decisioni rapide: {source}, disattivate. Solo su questo Mac.',
    'Mexerica already has a Gemini key saved.': 'Mexerica ha già una chiave Gemini salvata.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'L’accesso all’abbonamento Antigravity non è utilizzabile qui.',
    'Mexerica already has an OpenAI key saved.': 'Mexerica ha già una chiave OpenAI salvata.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'L’accesso all’abbonamento Codex non è utilizzabile qui.',
    'no key is saved': 'nessuna chiave salvata',
    'the key saved in Mexerica is no longer there': 'la chiave salvata in Mexerica non c’è più',
    'the key was refused': 'la chiave è stata rifiutata',
    'the monthly limit was reached': 'è stato raggiunto il limite mensile',
    'there was no answer': 'non c’è stata risposta',
    'In use now: only this Mac': 'In uso ora: solo questo Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Le decisioni rapide sono disattivate finché non autorizzi l’invio dei nomi dei pulsanti. Hai scelto {source}.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Hai scelto {source}, ma {reason}. Nessun’altra opzione subentra.',
    'In use now: {source}': 'In uso ora: {source}',
    'Missing: {missing}.': 'Manca: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Chiave mancante. Live non si avvia senza e non usa altre credenziali.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Scelto, senza autorizzazione: {provider} {source}, con {media}.',
    'Ready: {provider} {source}, with {media}.': 'Pronto: {provider} {source}, con {media}.',
    Space: 'Spazio',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option appartiene a VoiceOver. Scegli un’altra combinazione.',
    'Use at least two modifiers, or one modifier and a key.':
      'Usa almeno due modificatori, oppure un modificatore e un tasto.',
    'That key is reserved.': 'Quel tasto è riservato.',
    'macOS already uses that combination.': 'macOS usa già quella combinazione.',
    'Already in use by “{name}”.': 'Già in uso da “{name}”.',
    'Nothing was changed.': 'Non è cambiato nulla.',
    'Try again': 'Riprova',
    'Skyberga settings are not available here':
      'Le impostazioni di Skyberga non sono disponibili qui',
    'Skyberga is not available here': 'Skyberga non è disponibile qui',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Questa finestra non è collegata a Mexerica su questo Mac. Nulla è in esecuzione.',
    Close: 'Chiudi',
    'Shortcut for {name}: {keys}': 'Scorciatoia per {name}: {keys}',
    Change: 'Cambia',
    'Protected by you': 'Protette da te',
    'You have not added any app yet.': 'Non hai ancora aggiunto alcuna app.',
    'Add app': 'Aggiungi app',
    'I could not read this month’s spending.': 'Impossibile leggere la spesa di questo mese.',
    'No silent switching.': 'Nessun cambio automatico.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Se l’opzione scelta fallisce, Skyberga lo segnala nel pannello e prosegue senza, fermandosi in caso di dubbio.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Questo aiuto sceglie solo tra pulsanti simili. Senza il tuo permesso, Skyberga decide solo con ciò che risolve questo Mac.',
    'Jev source': 'Chi aiuta a decidere',
    'Included in your plan, with a spending limit per person.':
      'Incluso nel piano, con limite di spesa per persona.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'La tua chiave TypeSafe nel Portachiavi di macOS. TypeSafe ti fattura direttamente.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'La tua chiave OpenRouter nel Portachiavi di macOS. OpenRouter ti fattura direttamente.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'La tua chiave Google AI Studio. Ha un livello gratuito e risponde velocemente.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'La tua chiave OpenAI Platform. OpenAI ti fattura direttamente.',
    'Chosen, not in use': 'Scelta, non in uso',
    'the provider': 'il provider',
    'where the credential comes from': 'da dove proviene la credenziale',
    'voice or screen': 'voce o schermo',
    'Live mode': 'Modalità Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Voce e schermo in tempo reale con il provider scelto. App protette e campi password mettono tutto in pausa.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Se il provider scelto fallisce, Live si ferma e lo segnala. Skyberga non cambia mai provider o chiave da solo.',
    'Voice|live': 'Voce',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Il microfono va in diretta mentre la modalità Live è attiva e la risposta è parlata.',
    'Screen|live': 'Schermo',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Lo schermo va fino a 1 fotogramma al secondo, solo quando cambia.',
    'Live provider': 'Provider Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Conversazione vocale di Google, con schermo fino a 1 fotogramma al secondo.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Conversazione vocale di OpenAI, con schermo fino a 1 fotogramma al secondo.',
    'Live credential': 'Credenziale Live',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud fornisce una credenziale temporanea. Non serve alcuna chiave.',
    'Own key|live': 'Chiave propria',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'La tua chiave per il provider scelto, salvata nel Portachiavi di macOS.',
    'Allow Live mode': 'Consenti modalità Live',
    'Choose the provider, the credential and what goes live first.':
      'Scegli prima provider, credenziale e cosa trasmettere.',
    'In use now': 'In uso ora',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Registrazione scorciatoia per {name}. Premi la nuova combinazione o Esc per annullare.',
    'Press the new combination…': 'Premi la nuova combinazione…',
    Save: 'Salva',
    Cancel: 'Annulla',
    'Remove {app}': 'Rimuovi {app}',
    '{app} is already on your list.': '{app} è già nel tuo elenco.',
    '{app} is no longer protected by you.': '{app} non è più protetta da te.',
    Undo: 'Annulla',
    '{app} is already always protected.': '{app} è già sempre protetta.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Manca la chiave. Finché non c’è, Skyberga decide solo con questo Mac.',
    'Add key': 'Aggiungi chiave',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica apre una finestra dedicata per la chiave. Va dritta nel Portachiavi.',
    Model: 'Modello',
    'Type the key in the Mexerica window that opened.':
      'Digita la chiave nella finestra di Mexerica appena aperta.',
    Replace: 'Sostituisci',
    '{spent} of {cap} this month': '{spent} di {cap} questo mese',
    'Spending this month': 'Spesa di questo mese',
    'OpenRouter model': 'Modello OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Usa la chiave già salvata in Mexerica',
    'Stop using the key saved in Mexerica': 'Smetti di usare la chiave salvata in Mexerica',
    'Stop using it': 'Smetti di usarla',
    'Give the permission below first.': 'Dai prima il permesso qui sotto.',
    'It is used only while the permission below is on.':
      'Viene usata solo mentre il permesso qui sotto è attivo.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Aggiungi una chiave tua o usa Mexerica Cloud.',
    'Use Mexerica Cloud': 'Usa Mexerica Cloud',
    'through Mexerica Cloud': 'tramite Mexerica Cloud',
    'microphone only': 'solo microfono',
    'At least one of the two stays on.': 'Almeno uno dei due resta attivo.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Vale solo per ciò che è scelto sopra. Se cambi provider, credenziale o media, ti chiederò di nuovo.',
    'microphone and screen': 'microfono e schermo',
    'Choose the provider to see its key.': 'Scegli il provider per vedere la sua chiave.',
    'with your own key': 'con la tua chiave',
    'screen only': 'solo schermo',
    'Allow sending live to {provider}?': 'Consentire la trasmissione in diretta a {provider}?',
    'Goes live: {media}. To: {provider}, {source}.':
      'In diretta: {media}. A: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'App protette e campi password mettono tutto in pausa.',
    'Jev source: {source}': 'Decisioni rapide: {source}',
  },
  bn: {
    'Use Skyberga on this Mac': 'এই Mac-এ Skyberga ব্যবহার করুন',
    'Turns on the floating panel and the pointing shortcut.':
      'ভাসমান প্যানেল ও দেখানোর শর্টকাট চালু করে।',
    'Allow the modes that act': 'কাজ করার মোডগুলোর অনুমতি দিন',
    'Listen while you point': 'দেখানোর সময় শুনুন',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'শর্টকাট চেপে ধরে রাখলে আপনার কথা প্রশ্ন হয়ে যায়। আপনার যাচাইয়ের আগে কিছু পাঠানো হয় না।',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'স্ক্রিনে কোথায় ক্লিক করতে হবে দেখায় এবং অনুমতি দিলে এই Mac-এ আপনার হয়ে কাজ করে। নিয়ন্ত্রণ সবসময় আপনার।',
    'Point and Ask': 'দেখিয়ে জিজ্ঞেস করুন',
    'Bring focus to Skyberga': 'Skyberga-তে ফোকাস আনুন',
    Shortcuts: 'শর্টকাট',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Control + Option দিয়ে তৈরি শর্টকাট গ্রহণ করা হয় না: এগুলো VoiceOver-এর।',
    'Hold the keys, point, and release.': 'কী চেপে ধরুন, দেখান এবং ছেড়ে দিন।',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'কীবোর্ডটি প্যানেলে নিয়ে যায়।',
    'Esc twice, from any app. This one is fixed.': 'যেকোনো অ্যাপ থেকে দুইবার Esc। এটি স্থির।',
    'I could not load these settings.': 'এই সেটিংস লোড করা যায়নি।',
    'I could not save that. Nothing changed.': 'সেভ করা যায়নি। কিছু বদলায়নি।',
    'Loading…': 'লোড হচ্ছে…',
    General: 'সাধারণ',
    'Protected apps': 'সুরক্ষিত অ্যাপ',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'এই অ্যাপগুলোতে Skyberga স্ক্রিন পড়ে না, দেখায় না এবং কাজ করে না।',
    'Quick decisions (Jev)': 'দ্রুত সিদ্ধান্ত',
    'Helps Skyberga choose between similar buttons on the screen.':
      'স্ক্রিনে একই রকম বাটনের মধ্যে বেছে নিতে Skyberga-কে সাহায্য করে।',
    'TypeSafe key': 'TypeSafe কী',
    'Add the TypeSafe key': 'TypeSafe কী যোগ করুন',
    'Replace the TypeSafe key': 'TypeSafe কী বদলান',
    'OpenRouter key': 'OpenRouter কী',
    'Add the OpenRouter key': 'OpenRouter কী যোগ করুন',
    'Replace the OpenRouter key': 'OpenRouter কী বদলান',
    'Gemini key': 'Google কী',
    'Add the Gemini key': 'Google কী যোগ করুন',
    'Replace the Gemini key': 'Google কী বদলান',
    'OpenAI key': 'OpenAI কী',
    'Add the OpenAI key': 'OpenAI কী যোগ করুন',
    'Replace the OpenAI key': 'OpenAI কী বদলান',
    'Saved in the macOS Keychain. It is never shown again.':
      'macOS কীচেইনে সেভ করা হয়েছে। আর কখনো দেখানো হবে না।',
    'Using the key already saved in Mexerica.': 'Mexerica-তে আগে থেকে সেভ করা কী ব্যবহৃত হচ্ছে।',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Mexerica-তে সেভ করা কী আর নেই। অন্য কোনো কী ব্যবহার করা হচ্ছে না।',
    'No key saved.': 'কোনো কী সেভ করা নেই।',
    'Button “Send to Ana Souza”': 'বাটন “Ana-কে পাঠান”',
    'Button “Send to ▮▮▮▮”': 'বাটন “▮▮▮▮-কে পাঠান”',
    'Button “Export PDF”': 'বাটন “PDF এক্সপোর্ট করুন”',
    'Link “Contract 123.456.789-00”': 'লিঙ্ক “চুক্তি 123.456.789-00”',
    'Link “▮▮▮▮”': 'লিঙ্ক “▮▮▮▮”',
    'On this Mac': 'এই Mac-এ',
    'What is sent': 'যা পাঠানো হয়',
    'Send screen labels to Jev': 'স্ক্রিন বাটনের নাম পাঠান',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'শুধু Mexerica-র নির্দিষ্ট তালিকার সাধারণ বাটন ও মেনুর শব্দ, প্রতিটি কন্ট্রোলের ধরন এবং অনুরোধ করা কাজ পাঠানো হয়। নাম, সংখ্যা ও শিরোনামের মতো বাকি সব লেখা আগে ঢেকে দেওয়া হয়।',
    'Allow sending screen labels to Jev?': 'স্ক্রিন বাটনের নাম পাঠানোর অনুমতি দেবেন?',
    Allow: 'অনুমতি দিন',
    'Not now': 'এখন নয়',
    'Hide the example': 'উদাহরণ লুকান',
    'See an example of what is sent': 'যা পাঠানো হয় তার উদাহরণ দেখুন',
    'No answer': 'কোনো উত্তর নেই',
    'Key refused': 'কী প্রত্যাখ্যাত',
    'Key missing': 'কী নেই',
    'Monthly limit reached': 'মাসিক সীমা পূর্ণ',
    'Your permission is missing': 'আপনার অনুমতি নেই',
    'Connection working · {model} answered in {ms} ms':
      'সংযোগ কাজ করছে · {model} {ms} ms-এ উত্তর দিয়েছে',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'সংযোগ কাজ করছে · {ms} ms-এ উত্তর',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'পরীক্ষা চলছে…',
    'Test connection': 'সংযোগ পরীক্ষা করুন',
    'Always protected': 'সবসময় সুরক্ষিত',
    'They come with Mexerica and cannot be removed.':
      'এগুলো Mexerica-র সাথে আসে এবং সরানো যায় না।',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'সুরক্ষিত অ্যাপের তালিকা আসেনি। সেটিংস বন্ধ করে আবার খুলুন।',
    'Always protected, cannot be removed': 'সবসময় সুরক্ষিত, সরানো যায় না',
    'Show fewer': 'কম দেখান',
    'See all {n} apps': 'সব {n}টি অ্যাপ দেখুন',
    'It also applies to any password field, in any app.':
      'যেকোনো অ্যাপের পাসওয়ার্ড ক্ষেত্রেও এটি প্রযোজ্য।',
    'Learn more': 'আরও জানুন',
    'Show less': 'কম দেখান',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'শুধু এই Mac-এ',
    'Jev source: {source}, off. Only on this Mac.':
      'দ্রুত সিদ্ধান্ত: {source}, বন্ধ। শুধু এই Mac-এ।',
    'Mexerica already has a Gemini key saved.': 'Mexerica-তে আগে থেকেই Gemini কী সেভ আছে।',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity সাবস্ক্রিপশন সাইন-ইন এখানে কাজ করে না।',
    'Mexerica already has an OpenAI key saved.': 'Mexerica-তে আগে থেকেই OpenAI কী সেভ আছে।',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex সাবস্ক্রিপশন সাইন-ইন এখানে কাজ করে না।',
    'no key is saved': 'কোনো কী সেভ নেই',
    'the key saved in Mexerica is no longer there': 'Mexerica-তে সেভ করা কী আর নেই',
    'the key was refused': 'কী প্রত্যাখ্যান করা হয়েছে',
    'the monthly limit was reached': 'মাসিক সীমা পূর্ণ হয়েছে',
    'there was no answer': 'কোনো উত্তর পাওয়া যায়নি',
    'In use now: only this Mac': 'এখন ব্যবহৃত হচ্ছে: শুধু এই Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'আপনি অনুমতি না দেওয়া পর্যন্ত দ্রুত সিদ্ধান্ত বন্ধ থাকবে। নির্বাচিত: {source}।',
    'You chose {source}, but {reason}. No other source steps in.':
      'আপনি {source} বেছে নিয়েছেন, কিন্তু {reason}। অন্য কোনো উৎস নেওয়া হবে না।',
    'In use now: {source}': 'এখন ব্যবহৃত হচ্ছে: {source}',
    'Missing: {missing}.': 'ঘাটতি: {missing}।',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'কী নেই। এটি ছাড়া Live শুরু হবে না।',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'নির্বাচিত, অনুমতি ছাড়া: {provider} {source}, {media}।',
    'Ready: {provider} {source}, with {media}.': 'প্রস্তুত: {provider} {source}, {media}।',
    Space: 'স্পেস',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option VoiceOver-এর। অন্য সমন্বয় বেছে নিন।',
    'Use at least two modifiers, or one modifier and a key.':
      'কমপক্ষে দুটি মডিফায়ার অথবা একটি মডিফায়ার ও একটি কী ব্যবহার করুন।',
    'That key is reserved.': 'ওই কীটি সংরক্ষিত।',
    'macOS already uses that combination.': 'macOS ইতিমধ্যেই ওই সমন্বয় ব্যবহার করে।',
    'Already in use by “{name}”.': 'ইতিমধ্যেই “{name}” ব্যবহার করছে।',
    'Nothing was changed.': 'কিছু পরিবর্তন হয়নি।',
    'Try again': 'আবার চেষ্টা করুন',
    'Skyberga settings are not available here': 'Skyberga সেটিংস এখানে নেই',
    'Skyberga is not available here': 'Skyberga এখানে নেই',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'এই উইন্ডোটি এই Mac-এ Mexerica-র সাথে যুক্ত নয়।',
    Close: 'বন্ধ করুন',
    'Shortcut for {name}: {keys}': '{name}-এর শর্টকাট: {keys}',
    Change: 'পরিবর্তন করুন',
    'Protected by you': 'আপনার দ্বারা সুরক্ষিত',
    'You have not added any app yet.': 'আপনি এখনো কোনো অ্যাপ যোগ করেননি।',
    'Add app': 'অ্যাপ যোগ করুন',
    'I could not read this month’s spending.': 'এই মাসের খরচ পড়া যায়নি।',
    'No silent switching.': 'নীরব পরিবর্তন নেই।',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'বেছে নেওয়া উৎস ব্যর্থ হলে Skyberga জানাবে এবং এটি ছাড়াই চলবে।',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'এটি শুধু একই রকম বাটনে সাহায্য করে। অনুমতি ছাড়া শুধু এই Mac।',
    'Jev source': 'সিদ্ধান্তের উৎস',
    'Included in your plan, with a spending limit per person.':
      'আপনার প্ল্যানে অন্তর্ভুক্ত, জনপ্রতি খরচের সীমাসহ।',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'macOS কীচেইনে রাখা আপনার TypeSafe কী। বিল TypeSafe করে।',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'macOS কীচেইনে রাখা আপনার OpenRouter কী। বিল OpenRouter করে।',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'আপনার Google AI Studio কী। ফ্রি টিয়ার আছে এবং দ্রুত উত্তর দেয়।',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'আপনার OpenAI Platform কী। বিল OpenAI করে।',
    'Chosen, not in use': 'নির্বাচিত, ব্যবহৃত নয়',
    'the provider': 'প্রদানকারী',
    'where the credential comes from': 'কী কোথা থেকে আসছে',
    'voice or screen': 'কণ্ঠ বা স্ক্রিন',
    'Live mode': 'Live মোড',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'আপনার বেছে নেওয়া প্রদানকারীর সাথে রিয়েল টাইমে কণ্ঠ ও স্ক্রিন। সুরক্ষিত অ্যাপ ও পাসওয়ার্ড ক্ষেত্র সব থামিয়ে দেয়।',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'প্রদানকারী ব্যর্থ হলে Live থেমে যায় ও জানায়। Skyberga নিজে কখনো বদলায় না।',
    'Voice|live': 'কণ্ঠ',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live মোড চালু থাকলে মাইক্রোফোন লাইভ থাকে এবং উত্তর শোনানো হয়।',
    'Screen|live': 'স্ক্রিন',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'বদল হলে প্রতি সেকেন্ডে সর্বোচ্চ ১ ফ্রেম করে স্ক্রিন পাঠানো হয়।',
    'Live provider': 'Live প্রদানকারী',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google-এর ভয়েস কথোপকথন, প্রতি সেকেন্ডে ১ ফ্রেম পর্যন্ত স্ক্রিনসহ।',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI-এর ভয়েস কথোপকথন, প্রতি সেকেন্ডে ১ ফ্রেম পর্যন্ত স্ক্রিনসহ।',
    'Live credential': 'Live কী',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud সাময়িক অ্যাক্সেস দেয়। আলাদা কী লাগবে না।',
    'Own key|live': 'নিজের কী',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'নির্বাচিত প্রদানকারীর জন্য আপনার নিজের কী, macOS কীচেইনে সংরক্ষিত।',
    'Allow Live mode': 'Live মোডের অনুমতি দিন',
    'Choose the provider, the credential and what goes live first.':
      'আগে প্রদানকারী, কী এবং কী পাঠানো হবে বেছে নিন।',
    'In use now': 'এখন ব্যবহৃত হচ্ছে',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '{name}-এর শর্টকাট রেকর্ড হচ্ছে। নতুন সমন্বয় চাপুন বা বাতিল করতে Esc।',
    'Press the new combination…': 'নতুন সমন্বয় চাপুন…',
    Save: 'সেভ করুন',
    Cancel: 'বাতিল করুন',
    'Remove {app}': '{app} সরান',
    '{app} is already on your list.': '{app} ইতিমধ্যেই আপনার তালিকায় আছে।',
    '{app} is no longer protected by you.': '{app} আর আপনার দ্বারা সুরক্ষিত নয়।',
    Undo: 'পূর্বাবস্থায় ফেরান',
    '{app} is already always protected.': '{app} ইতিমধ্যেই সবসময় সুরক্ষিত।',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'কী নেই। ততক্ষণ Skyberga শুধু এই Mac থেকেই সিদ্ধান্ত নেবে।',
    'Add key': 'কী যোগ করুন',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'কীর জন্য Mexerica আলাদা উইন্ডো খোলে। এটি সরাসরি কীচেইনে যায়।',
    Model: 'মডেল',
    'Type the key in the Mexerica window that opened.': 'খোলা Mexerica উইন্ডোতে কী লিখুন।',
    Replace: 'বদলান',
    '{spent} of {cap} this month': 'এই মাসে {cap}-এর মধ্যে {spent}',
    'Spending this month': 'এই মাসের খরচ',
    'OpenRouter model': 'OpenRouter মডেল',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Mexerica-তে আগে থেকে সেভ করা কী ব্যবহার করুন',
    'Stop using the key saved in Mexerica': 'Mexerica-তে সেভ করা কী ব্যবহার বন্ধ করুন',
    'Stop using it': 'ব্যবহার বন্ধ করুন',
    'Give the permission below first.': 'আগে নিচের অনুমতিটি দিন।',
    'It is used only while the permission below is on.':
      'শুধু নিচের অনুমতি চালু থাকাকালীন ব্যবহৃত হয়।',
    'Add a key of your own, or use Mexerica Cloud.':
      'নিজের কী যোগ করুন অথবা Mexerica Cloud ব্যবহার করুন।',
    'Use Mexerica Cloud': 'Mexerica Cloud ব্যবহার করুন',
    'through Mexerica Cloud': 'Mexerica Cloud-এর মাধ্যমে',
    'microphone only': 'শুধু মাইক্রোফোন',
    'At least one of the two stays on.': 'দুটির মধ্যে অন্তত একটি চালু থাকে।',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'এটি শুধু উপরের নির্বাচনের জন্য। বদলালে আমি আবার জিজ্ঞেস করব।',
    'microphone and screen': 'মাইক্রোফোন ও স্ক্রিন',
    'Choose the provider to see its key.': 'কী দেখতে প্রদানকারী বেছে নিন।',
    'with your own key': 'আপনার নিজের কী দিয়ে',
    'screen only': 'শুধু স্ক্রিন',
    'Allow sending live to {provider}?': '{provider}-এ লাইভ পাঠানোর অনুমতি দেবেন?',
    'Goes live: {media}. To: {provider}, {source}.':
      'লাইভ যাচ্ছে: {media}। প্রাপক: {provider}, {source}।',
    'Protected apps and password fields pause everything.':
      'সুরক্ষিত অ্যাপ ও পাসওয়ার্ড ক্ষেত্র সব থামিয়ে দেয়।',
    'Jev source: {source}': 'দ্রুত সিদ্ধান্ত: {source}',
  },
  ru: {
    'Use Skyberga on this Mac': 'Использовать Skyberga на этом Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Включает плавающую панель и горячую клавишу для указания.',
    'Allow the modes that act': 'Разрешить режимы с действиями',
    'Listen while you point': 'Слушать, пока вы указываете',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Пока зажата клавиша, сказанное превращается в вопрос. Ничего не отправляется до вашей проверки.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Показывает на экране, куда нажать, и с вашего разрешения действует за вас на этом Mac. Контроль всегда у вас.',
    'Point and Ask': 'Указать и спросить',
    'Bring focus to Skyberga': 'Перевести фокус на Skyberga',
    Shortcuts: 'Горячие клавиши',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Сочетания с Control + Option не принимаются: они заняты VoiceOver.',
    'Hold the keys, point, and release.': 'Удерживайте клавиши, укажите и отпустите.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Переносит клавиатуру в панель: на карточку подтверждения, если она есть.',
    'Esc twice, from any app. This one is fixed.':
      'Дважды Esc из любого приложения. Это сочетание фиксировано.',
    'I could not load these settings.': 'Не удалось загрузить эти настройки.',
    'I could not save that. Nothing changed.': 'Не удалось сохранить. Ничего не изменилось.',
    'Loading…': 'Загрузка…',
    General: 'Общие',
    'Protected apps': 'Защищённые приложения',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'В этих приложениях Skyberga не читает экран, не указывает и не действует.',
    'Quick decisions (Jev)': 'Быстрые решения',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Помогает Skyberga выбирать между похожими кнопками на экране.',
    'TypeSafe key': 'Ключ TypeSafe',
    'Add the TypeSafe key': 'Добавить ключ TypeSafe',
    'Replace the TypeSafe key': 'Заменить ключ TypeSafe',
    'OpenRouter key': 'Ключ OpenRouter',
    'Add the OpenRouter key': 'Добавить ключ OpenRouter',
    'Replace the OpenRouter key': 'Заменить ключ OpenRouter',
    'Gemini key': 'Ключ Google',
    'Add the Gemini key': 'Добавить ключ Google',
    'Replace the Gemini key': 'Заменить ключ Google',
    'OpenAI key': 'Ключ OpenAI',
    'Add the OpenAI key': 'Добавить ключ OpenAI',
    'Replace the OpenAI key': 'Заменить ключ OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'Сохранено в Связке ключей macOS. Больше никогда не показывается.',
    'Using the key already saved in Mexerica.': 'Используется ключ, уже сохранённый в Mexerica.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Ключа в Mexerica больше нет. Другой ключ вместо него не используется.',
    'No key saved.': 'Ключ не сохранён.',
    'Button “Send to Ana Souza”': 'Кнопка «Отправить Анне»',
    'Button “Send to ▮▮▮▮”': 'Кнопка «Отправить ▮▮▮▮»',
    'Button “Export PDF”': 'Кнопка «Экспортировать PDF»',
    'Link “Contract 123.456.789-00”': 'Ссылка «Договор 123.456.789-00»',
    'Link “▮▮▮▮”': 'Ссылка «▮▮▮▮»',
    'On this Mac': 'На этом Mac',
    'What is sent': 'Что отправляется',
    'Send screen labels to Jev': 'Отправлять названия кнопок с экрана',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Отправляются только обычные слова кнопок и меню из постоянного списка Mexerica, тип каждого элемента и запрошенное действие. Любой другой текст, например имена, числа и заголовки, сначала скрывается.',
    'Allow sending screen labels to Jev?': 'Разрешить отправку названий кнопок?',
    Allow: 'Разрешить',
    'Not now': 'Не сейчас',
    'Hide the example': 'Скрыть пример',
    'See an example of what is sent': 'Показать пример отправки',
    'No answer': 'Нет ответа',
    'Key refused': 'Ключ отклонён',
    'Key missing': 'Ключ отсутствует',
    'Monthly limit reached': 'Достигнут месячный лимит',
    'Your permission is missing': 'Нет вашего разрешения',
    'Connection working · {model} answered in {ms} ms':
      'Связь работает · {model} ответила за {ms} мс',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Связь работает · ответ за {ms} мс',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Проверка…',
    'Test connection': 'Проверить связь',
    'Always protected': 'Всегда защищены',
    'They come with Mexerica and cannot be removed.': 'Входят в Mexerica, удалить их нельзя.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'Список защищённых приложений не пришёл. Закройте и снова откройте Настройки.',
    'Always protected, cannot be removed': 'Всегда защищено, нельзя удалить',
    'Show fewer': 'Показать меньше',
    'See all {n} apps': 'Показать все {n} прил.',
    'It also applies to any password field, in any app.':
      'Также действует для любого поля пароля в любом приложении.',
    'Learn more': 'Подробнее',
    'Show less': 'Свернуть',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Только на этом Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Быстрые решения: {source}, выкл. Только на этом Mac.',
    'Mexerica already has a Gemini key saved.': 'В Mexerica уже сохранён ключ Gemini.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Вход по подписке Antigravity здесь не работает.',
    'Mexerica already has an OpenAI key saved.': 'В Mexerica уже сохранён ключ OpenAI.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Вход по подписке Codex здесь не работает.',
    'no key is saved': 'ключ не сохранён',
    'the key saved in Mexerica is no longer there': 'ключ в Mexerica больше не найден',
    'the key was refused': 'ключ отклонён',
    'the monthly limit was reached': 'достигнут месячный лимит',
    'there was no answer': 'не было ответа',
    'In use now: only this Mac': 'Сейчас используется: только этот Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Быстрые решения выключены, пока вы не разрешите отправку названий. Выбран {source}.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Вы выбрали {source}, но {reason}. Другой источник не подменяет его.',
    'In use now: {source}': 'Сейчас используется: {source}',
    'Missing: {missing}.': 'Не хватает: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Нет ключа. Live не запустится без него.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Выбрано, без разрешения: {provider} {source}, {media}.',
    'Ready: {provider} {source}, with {media}.': 'Готово: {provider} {source}, {media}.',
    Space: 'Пробел',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option принадлежит VoiceOver. Выберите другое сочетание.',
    'Use at least two modifiers, or one modifier and a key.':
      'Используйте хотя бы два модификатора или модификатор и клавишу.',
    'That key is reserved.': 'Эта клавиша зарезервирована.',
    'macOS already uses that combination.': 'macOS уже использует это сочетание.',
    'Already in use by “{name}”.': 'Уже занято: «{name}».',
    'Nothing was changed.': 'Ничего не изменилось.',
    'Try again': 'Повторить',
    'Skyberga settings are not available here': 'Настройки Skyberga здесь недоступны',
    'Skyberga is not available here': 'Skyberga здесь недоступен',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Это окно не подключено к Mexerica на этом Mac.',
    Close: 'Закрыть',
    'Shortcut for {name}: {keys}': 'Сочетание для «{name}»: {keys}',
    Change: 'Изменить',
    'Protected by you': 'Защищённые вами',
    'You have not added any app yet.': 'Вы ещё не добавили ни одного приложения.',
    'Add app': 'Добавить приложение',
    'I could not read this month’s spending.': 'Не удалось прочитать расходы за этот месяц.',
    'No silent switching.': 'Без скрытой подмены.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Если источник не сработает, Skyberga сообщит в панели и продолжит без него.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Помощник выбирает только между похожими кнопками. Без разрешения работает только этот Mac.',
    'Jev source': 'Источник решений',
    'Included in your plan, with a spending limit per person.':
      'Включено в ваш план, с лимитом расходов на человека.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Ваш ключ TypeSafe в Связке ключей macOS. Счёт выставляет TypeSafe.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Ваш ключ OpenRouter в Связке ключей macOS. Счёт выставляет OpenRouter.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Ваш ключ Google AI Studio. Есть бесплатный тариф и быстрый ответ.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Ваш ключ OpenAI Platform. Счёт выставляет OpenAI.',
    'Chosen, not in use': 'Выбран, не используется',
    'the provider': 'провайдер',
    'where the credential comes from': 'откуда берётся ключ',
    'voice or screen': 'голос или экран',
    'Live mode': 'Режим Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Голос и экран в реальном времени с выбранным провайдером. Защищённые приложения и поля паролей ставят всё на паузу.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Если провайдер недоступен, Live остановится и сообщит. Skyberga никогда не переключается сам.',
    'Voice|live': 'Голос',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Ваш микрофон работает в режиме Live, а ответ произносится вслух.',
    'Screen|live': 'Экран',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Экран передаётся до 1 кадра в секунду, только при изменениях.',
    'Live provider': 'Провайдер Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Голосовой разговор от Google, с экраном до 1 кадра в секунду.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Голосовой разговор от OpenAI, с экраном до 1 кадра в секунду.',
    'Live credential': 'Ключ Live',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud выдаёт временный доступ. Свой ключ не нужен.',
    'Own key|live': 'Свой ключ',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Ваш собственный ключ для выбранного провайдера в Связке ключей macOS.',
    'Allow Live mode': 'Разрешить режим Live',
    'Choose the provider, the credential and what goes live first.':
      'Сначала выберите провайдера, ключ и что передавать.',
    'In use now': 'Сейчас используется',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Запись сочетания для «{name}». Нажмите новое сочетание или Esc для отмены.',
    'Press the new combination…': 'Нажмите новое сочетание…',
    Save: 'Сохранить',
    Cancel: 'Отмена',
    'Remove {app}': 'Удалить {app}',
    '{app} is already on your list.': '{app} уже в вашем списке.',
    '{app} is no longer protected by you.': '{app} больше не защищено вами.',
    Undo: 'Отменить',
    '{app} is already always protected.': '{app} уже всегда защищено.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Нет ключа. Пока Skyberga решает только локально.',
    'Add key': 'Добавить ключ',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica откроет отдельное окно для ключа. Он попадёт прямо в Связку ключей.',
    Model: 'Модель',
    'Type the key in the Mexerica window that opened.': 'Введите ключ в открывшемся окне Mexerica.',
    Replace: 'Заменить',
    '{spent} of {cap} this month': '{spent} из {cap} в этом месяце',
    'Spending this month': 'Расходы в этом месяце',
    'OpenRouter model': 'Модель OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Использовать ключ из Mexerica',
    'Stop using the key saved in Mexerica': 'Не использовать ключ из Mexerica',
    'Stop using it': 'Перестать использовать',
    'Give the permission below first.': 'Сначала дайте разрешение ниже.',
    'It is used only while the permission below is on.':
      'Используется, только пока разрешение ниже включено.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Добавьте свой ключ или используйте Mexerica Cloud.',
    'Use Mexerica Cloud': 'Использовать Mexerica Cloud',
    'through Mexerica Cloud': 'через Mexerica Cloud',
    'microphone only': 'только микрофон',
    'At least one of the two stays on.': 'Хотя бы одно из двух остаётся включённым.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Действует только для выбранного выше. При изменениях я спрошу снова.',
    'microphone and screen': 'микрофон и экран',
    'Choose the provider to see its key.': 'Выберите провайдера, чтобы увидеть его ключ.',
    'with your own key': 'со своим ключом',
    'screen only': 'только экран',
    'Allow sending live to {provider}?': 'Разрешить прямую отправку в {provider}?',
    'Goes live: {media}. To: {provider}, {source}.':
      'В эфире: {media}. Куда: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Защищённые приложения и поля паролей ставят всё на паузу.',
    'Jev source: {source}': 'Быстрые решения: {source}',
  },
  ur: {
    'Use Skyberga on this Mac': 'اس Mac پر Skyberga استعمال کریں',
    'Turns on the floating panel and the pointing shortcut.':
      'فلوٹنگ پینل اور اشارہ کرنے کا شارٹ کٹ آن کرتا ہے۔',
    'Allow the modes that act': 'عمل کرنے والے موڈز کی اجازت دیں',
    'Listen while you point': 'اشارہ کرتے ہوئے سنیں',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'شارٹ کٹ دبا کر رکھنے سے آپ کی بات سوال بن جاتی ہے۔ جانچ سے پہلے کچھ نہیں بھیجا جاتا۔',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'اسکرین پر دکھاتا ہے کہ کہاں کلک کرنا ہے اور اجازت دینے پر اس Mac پر آپ کے لیے کام کرتا ہے۔ کنٹرول ہمیشہ آپ کے پاس رہتا ہے۔',
    'Point and Ask': 'اشارہ کریں اور پوچھیں',
    'Bring focus to Skyberga': 'Skyberga پر فوکس لائیں',
    Shortcuts: 'شارٹ کٹس',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Control + Option والے امتزاج قبول نہیں: وہ VoiceOver کے ہیں۔',
    'Hold the keys, point, and release.': 'کلیدیں دبائے رکھیں، اشارہ کریں اور چھوڑ دیں۔',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'کی بورڈ کو پینل میں لاتا ہے۔',
    'Esc twice, from any app. This one is fixed.': 'کسی بھی ایپ سے دو بار Esc۔ یہ مقرر ہے۔',
    'I could not load these settings.': 'یہ ترتیبات لوڈ نہیں ہو سکیں۔',
    'I could not save that. Nothing changed.': 'محفوظ نہیں ہو سکا۔ کچھ نہیں بدلا۔',
    'Loading…': 'لوڈ ہو رہا ہے…',
    General: 'عمومی',
    'Protected apps': 'محفوظ ایپس',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'ان ایپس میں Skyberga اسکرین نہیں پڑھتا، اشارہ نہیں کرتا اور کام نہیں کرتا۔',
    'Quick decisions (Jev)': 'فوری فیصلے',
    'Helps Skyberga choose between similar buttons on the screen.':
      'اسکرین پر ملتے جلتے بٹنوں میں انتخاب میں Skyberga کی مدد کرتا ہے۔',
    'TypeSafe key': 'TypeSafe کلید',
    'Add the TypeSafe key': 'TypeSafe کلید شامل کریں',
    'Replace the TypeSafe key': 'TypeSafe کلید تبدیل کریں',
    'OpenRouter key': 'OpenRouter کلید',
    'Add the OpenRouter key': 'OpenRouter کلید شامل کریں',
    'Replace the OpenRouter key': 'OpenRouter کلید تبدیل کریں',
    'Gemini key': 'Google کلید',
    'Add the Gemini key': 'Google کلید شامل کریں',
    'Replace the Gemini key': 'Google کلید تبدیل کریں',
    'OpenAI key': 'OpenAI کلید',
    'Add the OpenAI key': 'OpenAI کلید شامل کریں',
    'Replace the OpenAI key': 'OpenAI کلید تبدیل کریں',
    'Saved in the macOS Keychain. It is never shown again.':
      'macOS کی چین میں محفوظ ہے۔ دوبارہ نہیں دکھائی جائے گی۔',
    'Using the key already saved in Mexerica.':
      'Mexerica میں پہلے سے محفوظ کلید استعمال ہو رہی ہے۔',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Mexerica میں محفوظ کلید اب موجود نہیں۔ کوئی دوسری کلید استعمال نہیں ہو رہی۔',
    'No key saved.': 'کوئی کلید محفوظ نہیں۔',
    'Button “Send to Ana Souza”': 'بٹن “Ana کو بھیجیں”',
    'Button “Send to ▮▮▮▮”': 'بٹن “▮▮▮▮ کو بھیجیں”',
    'Button “Export PDF”': 'بٹن “PDF ایکسپورٹ کریں”',
    'Link “Contract 123.456.789-00”': 'لنک “معاہدہ 123.456.789-00”',
    'Link “▮▮▮▮”': 'لنک “▮▮▮▮”',
    'On this Mac': 'اس Mac پر',
    'What is sent': 'کیا بھیجا جاتا ہے',
    'Send screen labels to Jev': 'اسکرین بٹن کے نام بھیجیں',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'صرف Mexerica کی مقررہ فہرست میں موجود بٹنوں اور مینو کے عام الفاظ، ہر کنٹرول کی قسم اور مانگا گیا عمل بھیجا جاتا ہے۔ نام، نمبر اور عنوان جیسا باقی تمام متن پہلے چھپا دیا جاتا ہے۔',
    'Allow sending screen labels to Jev?': 'اسکرین بٹن کے نام بھیجنے کی اجازت دیں؟',
    Allow: 'اجازت دیں',
    'Not now': 'ابھی نہیں',
    'Hide the example': 'مثال چھپائیں',
    'See an example of what is sent': 'بھیجے جانے والے ڈیٹا کی مثال دیکھیں',
    'No answer': 'کوئی جواب نہیں',
    'Key refused': 'کلید مسترد',
    'Key missing': 'کلید موجود نہیں',
    'Monthly limit reached': 'ماہانہ حد پوری ہو گئی',
    'Your permission is missing': 'آپ کی اجازت نہیں ہے',
    'Connection working · {model} answered in {ms} ms':
      'کنکشن کام کر رہا ہے · {model} نے {ms} ms میں جواب دیا',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'کنکشن کام کر رہا ہے · {ms} ms میں جواب',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'جانچ ہو رہی ہے…',
    'Test connection': 'کنکشن جانچیں',
    'Always protected': 'ہمیشہ محفوظ',
    'They come with Mexerica and cannot be removed.':
      'یہ Mexerica کے ساتھ آتی ہیں اور ہٹائی نہیں جا سکتیں۔',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'محفوظ ایپس کی فہرست نہیں پہنچی۔ ترتیبات بند کر کے دوبارہ کھولیں۔',
    'Always protected, cannot be removed': 'ہمیشہ محفوظ، ہٹائی نہیں جا سکتی',
    'Show fewer': 'کم دکھائیں',
    'See all {n} apps': 'تمام {n} ایپس دیکھیں',
    'It also applies to any password field, in any app.':
      'یہ کسی بھی ایپ کے پاس ورڈ فیلڈ پر بھی لاگو ہوتا ہے۔',
    'Learn more': 'مزید جانیں',
    'Show less': 'کم دکھائیں',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'صرف اس Mac پر',
    'Jev source: {source}, off. Only on this Mac.': 'فوری فیصلے: {source}، بند۔ صرف اس Mac پر۔',
    'Mexerica already has a Gemini key saved.': 'Mexerica میں پہلے سے Gemini کلید محفوظ ہے۔',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity سبسکرپشن لاگ ان یہاں کام نہیں کرتا۔',
    'Mexerica already has an OpenAI key saved.': 'Mexerica میں پہلے سے OpenAI کلید محفوظ ہے۔',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex سبسکرپشن لاگ ان یہاں کام نہیں کرتا۔',
    'no key is saved': 'کوئی کلید محفوظ نہیں ہے',
    'the key saved in Mexerica is no longer there': 'Mexerica میں محفوظ کلید اب موجود نہیں',
    'the key was refused': 'کلید مسترد کر دی گئی',
    'the monthly limit was reached': 'ماہانہ حد پوری ہو گئی',
    'there was no answer': 'کوئی جواب نہیں ملا',
    'In use now: only this Mac': 'ابھی استعمال میں: صرف یہ Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'جب تک آپ اجازت نہ دیں، فوری فیصلے بند ہیں۔ منتخب: {source}۔',
    'You chose {source}, but {reason}. No other source steps in.':
      'آپ نے {source} منتخب کیا، لیکن {reason}۔ کوئی اور ذریعہ استعمال نہیں ہوگا۔',
    'In use now: {source}': 'ابھی استعمال میں: {source}',
    'Missing: {missing}.': 'کمی: {missing}۔',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'کلید موجود نہیں۔ اس کے بغیر Live شروع نہیں ہوگا۔',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'منتخب کردہ، بغیر اجازت: {provider} {source}، {media}۔',
    'Ready: {provider} {source}, with {media}.': 'تیار: {provider} {source}، {media}۔',
    Space: 'اسپیس',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option VoiceOver کا ہے۔ دوسرا امتزاج منتخب کریں۔',
    'Use at least two modifiers, or one modifier and a key.':
      'کم از کم دو موڈیفائر، یا ایک موڈیفائر اور ایک کلید استعمال کریں۔',
    'That key is reserved.': 'وہ کلید مخصوص ہے۔',
    'macOS already uses that combination.': 'macOS پہلے ہی یہ امتزاج استعمال کرتا ہے۔',
    'Already in use by “{name}”.': 'پہلے سے “{name}” میں استعمال ہے۔',
    'Nothing was changed.': 'کچھ نہیں بدلا۔',
    'Try again': 'دوبارہ کوشش کریں',
    'Skyberga settings are not available here': 'Skyberga ترتیبات یہاں دستیاب نہیں',
    'Skyberga is not available here': 'Skyberga یہاں دستیاب نہیں',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'یہ ونڈو اس Mac پر Mexerica سے منسلک نہیں ہے۔',
    Close: 'بند کریں',
    'Shortcut for {name}: {keys}': '{name} کا شارٹ کٹ: {keys}',
    Change: 'تبدیل کریں',
    'Protected by you': 'آپ کی محفوظ کردہ',
    'You have not added any app yet.': 'آپ نے ابھی تک کوئی ایپ شامل نہیں کی۔',
    'Add app': 'ایپ شامل کریں',
    'I could not read this month’s spending.': 'اس مہینے کا خرچ پڑھا نہیں جا سکا۔',
    'No silent switching.': 'خاموش تبدیلی نہیں۔',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'اگر منتخب ذریعہ ناکام ہو، تو Skyberga پینل میں بتائے گا اور اس کے بغیر آگے بڑھے گا۔',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'یہ صرف ملتے جلتے بٹنوں میں مدد کرتا ہے۔ اجازت کے بغیر صرف یہ Mac۔',
    'Jev source': 'فیصلہ ذریعہ',
    'Included in your plan, with a spending limit per person.':
      'آپ کے پلان میں شامل، فی فرد خرچ کی حد کے ساتھ۔',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'macOS کی چین میں آپ کی TypeSafe کلید۔ بل TypeSafe سے آتا ہے۔',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'macOS کی چین میں آپ کی OpenRouter کلید۔ بل OpenRouter سے آتا ہے۔',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'آپ کی Google AI Studio کلید۔ مفت درجہ ہے اور تیز جواب دیتی ہے۔',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'آپ کی OpenAI Platform کلید۔ بل OpenAI سے آتا ہے۔',
    'Chosen, not in use': 'منتخب کردہ، استعمال میں نہیں',
    'the provider': 'فراہم کنندہ',
    'where the credential comes from': 'کلید کہاں سے آتی ہے',
    'voice or screen': 'آواز یا اسکرین',
    'Live mode': 'Live موڈ',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'آپ کے منتخب کردہ فراہم کنندہ کے ساتھ ریئل ٹائم آواز اور اسکرین۔ محفوظ ایپس اور پاس ورڈ فیلڈز سب روک دیتے ہیں۔',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'اگر فراہم کنندہ ناکام ہو تو Live رکتا ہے اور بتاتا ہے۔ Skyberga خود کبھی نہیں بدلتا۔',
    'Voice|live': 'آواز',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Live موڈ آن ہونے پر مائیکروفون لائیو رہتا ہے اور جواب بولا جاتا ہے۔',
    'Screen|live': 'اسکرین',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'تبدیلی پر اسکرین فی سیکنڈ 1 فریم تک بھیجی جاتی ہے۔',
    'Live provider': 'Live فراہم کنندہ',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google کی صوتی گفتگو، فی سیکنڈ 1 فریم تک اسکرین کے ساتھ۔',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI کی صوتی گفتگو، فی سیکنڈ 1 فریم تک اسکرین کے ساتھ۔',
    'Live credential': 'Live کلید',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud عارضی رسائی دیتا ہے۔ آپ کو کلید کی ضرورت نہیں۔',
    'Own key|live': 'اپنی کلید',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'منتخب فراہم کنندہ کے لیے آپ کی اپنی کلید، macOS کی چین میں محفوظ۔',
    'Allow Live mode': 'Live موڈ کی اجازت دیں',
    'Choose the provider, the credential and what goes live first.':
      'پہلے فراہم کنندہ، کلید اور میڈیا منتخب کریں۔',
    'In use now': 'ابھی استعمال میں',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      '{name} کا شارٹ کٹ ریکارڈ ہو رہا ہے۔ نیا امتزاج دبائیں یا منسوخ کے لیے Esc۔',
    'Press the new combination…': 'نیا امتزاج دبائیں…',
    Save: 'محفوظ کریں',
    Cancel: 'منسوخ کریں',
    'Remove {app}': '{app} ہٹائیں',
    '{app} is already on your list.': '{app} پہلے سے آپ کی فہرست میں ہے۔',
    '{app} is no longer protected by you.': '{app} اب آپ کی طرف سے محفوظ نہیں۔',
    Undo: 'واپس لائیں',
    '{app} is already always protected.': '{app} پہلے سے ہمیشہ محفوظ ہے۔',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'کلید نہیں ہے۔ تب تک Skyberga صرف اسی Mac سے فیصلہ کرتا ہے۔',
    'Add key': 'کلید شامل کریں',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica کلید کے لیے الگ ونڈو کھولتا ہے۔ یہ سیدھی کی چین میں جاتی ہے۔',
    Model: 'ماڈل',
    'Type the key in the Mexerica window that opened.':
      'کھلی ہوئی Mexerica ونڈو میں کلید ٹائپ کریں۔',
    Replace: 'تبدیل کریں',
    '{spent} of {cap} this month': 'اس مہینے {cap} میں سے {spent}',
    'Spending this month': 'اس مہینے کا خرچ',
    'OpenRouter model': 'OpenRouter ماڈل',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Mexerica میں محفوظ کلید استعمال کریں',
    'Stop using the key saved in Mexerica': 'Mexerica میں محفوظ کلید استعمال کرنا بند کریں',
    'Stop using it': 'استعمال بند کریں',
    'Give the permission below first.': 'پہلے نیچے کی اجازت دیں۔',
    'It is used only while the permission below is on.':
      'صرف اس وقت استعمال ہوتی ہے جب نیچے اجازت آن ہو۔',
    'Add a key of your own, or use Mexerica Cloud.':
      'اپنی کلید شامل کریں یا Mexerica Cloud استعمال کریں۔',
    'Use Mexerica Cloud': 'Mexerica Cloud استعمال کریں',
    'through Mexerica Cloud': 'Mexerica Cloud کے ذریعے',
    'microphone only': 'صرف مائیکروفون',
    'At least one of the two stays on.': 'دونوں میں سے کم از کم ایک آن رہتا ہے۔',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'یہ صرف اوپر منتخب کردہ پر لاگو ہوتا ہے۔ تبدیلی پر دوبارہ پوچھا جائے گا۔',
    'microphone and screen': 'مائیکروفون اور اسکرین',
    'Choose the provider to see its key.': 'اس کی کلید دیکھنے کے لیے فراہم کنندہ منتخب کریں۔',
    'with your own key': 'اپنی کلید کے ساتھ',
    'screen only': 'صرف اسکرین',
    'Allow sending live to {provider}?': '{provider} کو لائیو بھیجنے کی اجازت دیں؟',
    'Goes live: {media}. To: {provider}, {source}.':
      'لائیو جا رہا ہے: {media}۔ کسے: {provider}، {source}۔',
    'Protected apps and password fields pause everything.':
      'محفوظ ایپس اور پاس ورڈ فیلڈز سب روک دیتے ہیں۔',
    'Jev source: {source}': 'فوری فیصلے: {source}',
  },
  gn: {
    'Use Skyberga on this Mac': 'Eipuru Skyberga ko Mac-pe',
    'Turns on the floating panel and the pointing shortcut.':
      'Omyendy panel ha atajo ojehechauka haguã.',
    'Allow the modes that act': 'Emoneĩ módo ojapóva',
    'Listen while you point': 'Ehendu ehechaukahína aja',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Atajo ojejopy aja, ereva oiko porandu. Ndoñemondói mba’eve rehecha mboyve.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Ohechauka pantállape moõpa oklika ha emoneĩ ramo ojapo nderehehápe ko Mac-pe.',
    'Point and Ask': 'Ehechauka ha eporandu',
    'Bring focus to Skyberga': 'Egueraha foco Skyberga-pe',
    Shortcuts: 'Atajo',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Control + Option ndojeaceptái: VoiceOver mba’e.',
    'Hold the keys, point, and release.': 'Ejopy tekla, ehechauka ha epoi.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Ogueraha teklado panel-pe.',
    'Esc twice, from any app. This one is fixed.': 'Esc mokõi jey, opa app gui. Kóva fijo.',
    'I could not load these settings.': 'Ndaikatúi akarga ko ñemohenda.',
    'I could not save that. Nothing changed.': 'Ndaikatúi añongatu. Mba’eve noñemoambuéi.',
    'Loading…': 'Ojekargahína…',
    General: 'Jepigua',
    'Protected apps': 'App oñangarekóva',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'Ko’ã app-pe Skyberga nomoñe’ẽi pantálla ha nomba’apói.',
    'Quick decisions (Jev)': 'Jehovasa pya’e',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Oipytyvõ Skyberga-pe oiporavo haguã botón ojoguáva apytépe.',
    'TypeSafe key': 'TypeSafe llave',
    'Add the TypeSafe key': 'Emoĩ TypeSafe llave',
    'Replace the TypeSafe key': 'Emoambue TypeSafe llave',
    'OpenRouter key': 'OpenRouter llave',
    'Add the OpenRouter key': 'Emoĩ OpenRouter llave',
    'Replace the OpenRouter key': 'Emoambue OpenRouter llave',
    'Gemini key': 'Google llave',
    'Add the Gemini key': 'Emoĩ Google llave',
    'Replace the Gemini key': 'Emoambue Google llave',
    'OpenAI key': 'OpenAI llave',
    'Add the OpenAI key': 'Emoĩ OpenAI llave',
    'Replace the OpenAI key': 'Emoambue OpenAI llave',
    'Saved in the macOS Keychain. It is never shown again.':
      'Oñeñongatu macOS Keychain-pe. Ndojehechaukavéima.',
    'Using the key already saved in Mexerica.': 'Oipuru llave oñeñongatúmava Mexerica-pe.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Llave oĩva’ekue Mexerica-pe ndaiporivéima.',
    'No key saved.': 'Ndaipóri llave ñongatupyréva.',
    'Button “Send to Ana Souza”': 'Botón “Emondo Ana-pe”',
    'Button “Send to ▮▮▮▮”': 'Botón “Emondo ▮▮▮▮-pe”',
    'Button “Export PDF”': 'Botón “PDF”',
    'Link “Contract 123.456.789-00”': 'Enlace “Kuatia 123.456.789-00”',
    'Link “▮▮▮▮”': 'Enlace “▮▮▮▮”',
    'On this Mac': 'Ko Mac-pe',
    'What is sent': 'Mba’épa oñemondo',
    'Send screen labels to Jev': 'Emondo botón réra pantállagui',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Osẽ añoite umi ñe’ẽ jepigua botón ha menú pegua, peteĩ lista fija Mexerica mba’évagui, mba’eichagua control ha pe acción ojejeruréva ndive. Opa ambue jehaipyre, téra, papapy ha título-icha, oñemo’ã raẽ.',
    'Allow sending screen labels to Jev?': 'Emoneĩ oñemondo botón réra?',
    Allow: 'Emoneĩ',
    'Not now': 'Ko’ágã nahániri',
    'Hide the example': 'Emboty techapyrã',
    'See an example of what is sent': 'Ehecha techapyrã',
    'No answer': 'Ndaipóri mbohovái',
    'Key refused': 'Llave oñembotove',
    'Key missing': 'Ndaipóri llave',
    'Monthly limit reached': 'Oñeguahẽ límite mes pegua',
    'Your permission is missing': 'Oikotevẽ ne ñemoneĩ',
    'Connection working · {model} answered in {ms} ms': 'Oiko porã · {model} ombohovái {ms} ms-pe',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Oiko porã · {ms} ms-pe',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Ojehechahína…',
    'Test connection': 'Ehechajey conexión',
    'Always protected': 'Oñangareko meme',
    'They come with Mexerica and cannot be removed.': 'Ou Mexerica ndive ha ndaikatúi ojepe’a.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'Lista ndoguahẽi. Emboty ha eipe’a jey Ñemohenda.',
    'Always protected, cannot be removed': 'Oñangareko meme, ndaikatúi ojepe’a',
    'Show fewer': 'Ehechauka sa’ive',
    'See all {n} apps': 'Ehecha opaite {n} app',
    'It also applies to any password field, in any app.': 'Oiko avei opa ñe’ẽñemi rendápe.',
    'Learn more': 'Eikuaave',
    'Show less': 'Ehechauka sa’ive',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Ko Mac-pe añoite',
    'Jev source: {source}, off. Only on this Mac.':
      'Jehovasa pya’e: {source}, ogue. Ko Mac-pe añoite.',
    'Mexerica already has a Gemini key saved.': 'Mexerica orekóma Gemini llave ñongatupyréva.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Antigravity suscripción jeike ndoikói ápe.',
    'Mexerica already has an OpenAI key saved.': 'Mexerica orekóma OpenAI llave ñongatupyréva.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Codex suscripción jeike ndoikói ápe.',
    'no key is saved': 'ndaipóri llave ñongatupyréva',
    'the key saved in Mexerica is no longer there': 'llave oĩva Mexerica-pe ndaiporivéima',
    'the key was refused': 'llave oñembotove',
    'the monthly limit was reached': 'oñeguahẽ límite mes pegua',
    'there was no answer': 'ndaipóri mbohovái',
    'In use now: only this Mac': 'Oipurúva ko’ágã: ko Mac añoite',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Jehovasa pya’e ogue emoneĩ meve. Eiporavo: {source}.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Eiporavo {source}, hákatu {reason}. Ndaipóri ambue.',
    'In use now: {source}': 'Oipurúva ko’ágã: {source}',
    'Missing: {missing}.': 'Ofalta: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Ndaipóri llave. Live noñepyrũi hese’ỹ.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Eiporavo, ñemoneĩ’ỹre: {provider} {source}, {media}.',
    'Ready: {provider} {source}, with {media}.': 'Oĩma: {provider} {source}, {media}.',
    Space: 'Espacio',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option VoiceOver mba’e. Eiporavo ambue.',
    'Use at least two modifiers, or one modifier and a key.':
      'Eipuru mokõi modificador térã peteĩ ha peteĩ tekla.',
    'That key is reserved.': 'Upe tekla oñereseerva.',
    'macOS already uses that combination.': 'macOS oipurúma upe combinación.',
    'Already in use by “{name}”.': 'Oipurúma “{name}”.',
    'Nothing was changed.': 'Mba’eve noñemoambuéi.',
    'Try again': 'Eñeha’ã jey',
    'Skyberga settings are not available here': 'Skyberga ñemohenda ndaipóri ápe',
    'Skyberga is not available here': 'Skyberga ndaipóri ápe',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Ko ventana ndojokupytýi Mexerica ndive ko Mac-pe.',
    Close: 'Emboty',
    'Shortcut for {name}: {keys}': 'Atajo {name}-pe: {keys}',
    Change: 'Emoambue',
    'Protected by you': 'Nde reñangarekóva',
    'You have not added any app yet.': 'Nemoĩri gueteri app.',
    'Add app': 'Emoĩ app',
    'I could not read this month’s spending.': 'Ndaikatúi amoñe’ẽ gásto ko mes pegua.',
    'No silent switching.': 'Ndaipóri ñemoambue kirirĩ.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Oñembyai ramo, Skyberga omombe’u ha oguata hese’ỹ.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Oipytyvõ botón ojoguávape añoite. Ñemoneĩ’ỹre ko Mac añoite.',
    'Jev source': 'Mba’épa oipytyvõ',
    'Included in your plan, with a spending limit per person.': 'Oĩ ne plánpe, gásto límite ndive.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Ne TypeSafe llave macOS Keychain-pe. TypeSafe okovra ndéve.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Ne OpenRouter llave macOS Keychain-pe. OpenRouter okovra ndéve.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Ne Google AI Studio llave. Ikatu reipuru gratis ha pya’e.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Ne OpenAI Platform llave. OpenAI okovra ndéve.',
    'Chosen, not in use': 'Eiporavo, ndojeipurúi',
    'the provider': 'ome’ẽva',
    'where the credential comes from': 'moõguipa ou llave',
    'voice or screen': 'ñe’ẽ térã pantálla',
    'Live mode': 'Live módo',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Ñe’ẽ ha pantálla oikóva ára pukukue. App oñangarekóva opyta.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Oñembyai ramo, Live opyta ha omombe’u.',
    'Voice|live': 'Ñe’ẽ',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Ne mikrofóno oiko Live aja ha mbohovái oñehendu.',
    'Screen|live': 'Pantálla',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Pantálla oho 1 cuadro por segundo, oñemoambue vove.',
    'Live provider': 'Live ome’ẽva',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Google ñemongeta ñe’ẽme, pantálla ndive.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'OpenAI ñemongeta ñe’ẽme, pantálla ndive.',
    'Live credential': 'Live llave',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud ome’ẽ acceso temporal. Nereikotevẽi llave.',
    'Own key|live': 'Ne llave tee',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Ne llave tee ome’ẽvape guarã, macOS Keychain-pe.',
    'Allow Live mode': 'Emoneĩ Live módo',
    'Choose the provider, the credential and what goes live first.':
      'Eiporavo raẽ ome’ẽva, llave ha media.',
    'In use now': 'Oipurúva ko’ágã',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Oñegravahína atajo {name}-pe. Ejopy combinación pyahu térã Esc.',
    'Press the new combination…': 'Ejopy combinación pyahu…',
    Save: 'Eñongatu',
    Cancel: 'Ejoko',
    'Remove {app}': 'Eipe’a {app}',
    '{app} is already on your list.': '{app} oĩma ne lístape.',
    '{app} is no longer protected by you.': '{app} ndoñangarekovéi.',
    Undo: 'Embojevy',
    '{app} is already always protected.': '{app} oñangareko meme.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Ndaipóri llave. Ko’ágã Skyberga oipuru ko Mac añoite.',
    'Add key': 'Emoĩ llave',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica oipe’a ventana llave-pe guarã.',
    Model: 'Modelo',
    'Type the key in the Mexerica window that opened.': 'Ehai llave Mexerica ventana-pe.',
    Replace: 'Emoambue',
    '{spent} of {cap} this month': '{spent} {cap}-gui ko mes-pe',
    'Spending this month': 'Gásto ko mes-pe',
    'OpenRouter model': 'OpenRouter modelo',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Eipuru llave oĩva Mexerica-pe',
    'Stop using the key saved in Mexerica': 'Ani reipuru llave Mexerica-pe',
    'Stop using it': 'Anive reipuru',
    'Give the permission below first.': 'Eme’ẽ raẽ ñemoneĩ yvy gotyo.',
    'It is used only while the permission below is on.': 'Ojeipuru ñemoneĩ omyendy aja añoite.',
    'Add a key of your own, or use Mexerica Cloud.': 'Emoĩ ne llave térã eipuru Mexerica Cloud.',
    'Use Mexerica Cloud': 'Eipuru Mexerica Cloud',
    'through Mexerica Cloud': 'Mexerica Cloud rupi',
    'microphone only': 'mikrofóno añoite',
    'At least one of the two stays on.': 'Peteĩ omyendy mante va’erã.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Oiko eiporavova’ekuépe añoite. Oñemoambue ramo aporandujeýta.',
    'microphone and screen': 'mikrofóno ha pantálla',
    'Choose the provider to see its key.': 'Eiporavo ome’ẽva ehecha haguã llave.',
    'with your own key': 'ne llave ndive',
    'screen only': 'pantálla añoite',
    'Allow sending live to {provider}?': 'Emoneĩ oñemondo en vivo {provider}-pe?',
    'Goes live: {media}. To: {provider}, {source}.':
      'Oho en vivo: {media}. {provider}-pe, {source}.',
    'Protected apps and password fields pause everything.':
      'App oñangarekóva ha ñe’ẽñemi renda opyta opaite.',
    'Jev source: {source}': 'Jehovasa pya’e: {source}',
  },
  de: {
    'Use Skyberga on this Mac': 'Skyberga auf diesem Mac verwenden',
    'Turns on the floating panel and the pointing shortcut.':
      'Aktiviert das schwebende Panel und den Zeige-Kurzbefehl.',
    'Allow the modes that act': 'Handelnde Modi erlauben',
    'Listen while you point': 'Beim Zeigen zuhören',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Solange der Kurzbefehl gedrückt ist, wird deine Sprache zur Frage. Nichts wird vor deiner Prüfung gesendet.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Zeigt auf deinem Bildschirm, wo du klicken sollst, und handelt auf Wunsch für dich auf diesem Mac. Du behältst immer die Kontrolle.',
    'Point and Ask': 'Zeigen und fragen',
    'Bring focus to Skyberga': 'Fokus auf Skyberga legen',
    Shortcuts: 'Kurzbefehle',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Kombinationen mit Control + Option sind nicht erlaubt: Sie gehören zu VoiceOver.',
    'Hold the keys, point, and release.': 'Tasten halten, zeigen und loslassen.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Setzt die Tastatur ins Panel: bei Bedarf auf die Freigabekarte.',
    'Esc twice, from any app. This one is fixed.': 'Esc zweimal, aus jeder App. Dieser ist fest.',
    'I could not load these settings.': 'Diese Einstellungen konnten nicht geladen werden.',
    'I could not save that. Nothing changed.':
      'Konnte nicht gespeichert werden. Nichts wurde geändert.',
    'Loading…': 'Wird geladen…',
    General: 'Allgemein',
    'Protected apps': 'Geschützte Apps',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'In diesen Apps liest Skyberga den Bildschirm nicht, zeigt nicht und handelt nicht.',
    'Quick decisions (Jev)': 'Schnellentscheidungen',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Hilft Skyberga, zwischen ähnlichen Schaltflächen zu wählen.',
    'TypeSafe key': 'TypeSafe-Schlüssel',
    'Add the TypeSafe key': 'TypeSafe-Schlüssel hinzufügen',
    'Replace the TypeSafe key': 'TypeSafe-Schlüssel ersetzen',
    'OpenRouter key': 'OpenRouter-Schlüssel',
    'Add the OpenRouter key': 'OpenRouter-Schlüssel hinzufügen',
    'Replace the OpenRouter key': 'OpenRouter-Schlüssel ersetzen',
    'Gemini key': 'Google-Schlüssel',
    'Add the Gemini key': 'Google-Schlüssel hinzufügen',
    'Replace the Gemini key': 'Google-Schlüssel ersetzen',
    'OpenAI key': 'OpenAI-Schlüssel',
    'Add the OpenAI key': 'OpenAI-Schlüssel hinzufügen',
    'Replace the OpenAI key': 'OpenAI-Schlüssel ersetzen',
    'Saved in the macOS Keychain. It is never shown again.':
      'Im macOS-Schlüsselbund gespeichert. Wird nie wieder angezeigt.',
    'Using the key already saved in Mexerica.':
      'Verwendet den bereits in Mexerica gespeicherten Schlüssel.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Der in Mexerica gespeicherte Schlüssel ist nicht mehr da. Es wird kein anderer verwendet.',
    'No key saved.': 'Kein Schlüssel gespeichert.',
    'Button “Send to Ana Souza”': 'Schaltfläche „An Ana Souza senden“',
    'Button “Send to ▮▮▮▮”': 'Schaltfläche „An ▮▮▮▮ senden“',
    'Button “Export PDF”': 'Schaltfläche „PDF exportieren“',
    'Link “Contract 123.456.789-00”': 'Link „Vertrag 123.456.789-00“',
    'Link “▮▮▮▮”': 'Link „▮▮▮▮“',
    'On this Mac': 'Auf diesem Mac',
    'What is sent': 'Was gesendet wird',
    'Send screen labels to Jev': 'Bildschirmbeschriftungen senden',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Gesendet werden nur gängige Wörter von Schaltflächen und Menüs aus einer festen Mexerica-Liste, dazu die Art jedes Elements und die gewünschte Aktion. Jeder andere Text, etwa Namen, Zahlen und Titel, wird vorher verdeckt.',
    'Allow sending screen labels to Jev?': 'Senden von Bildschirmbeschriftungen erlauben?',
    Allow: 'Erlauben',
    'Not now': 'Nicht jetzt',
    'Hide the example': 'Beispiel ausblenden',
    'See an example of what is sent': 'Beispiel ansehen',
    'No answer': 'Keine Antwort',
    'Key refused': 'Schlüssel abgelehnt',
    'Key missing': 'Schlüssel fehlt',
    'Monthly limit reached': 'Monatslimit erreicht',
    'Your permission is missing': 'Deine Erlaubnis fehlt',
    'Connection working · {model} answered in {ms} ms':
      'Verbindung läuft · {model} antwortete in {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Verbindung läuft · Antwort in {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Wird getestet…',
    'Test connection': 'Verbindung testen',
    'Always protected': 'Immer geschützt',
    'They come with Mexerica and cannot be removed.':
      'Sie gehören zu Mexerica und können nicht entfernt werden.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'Die Liste der immer geschützten Apps kam nicht an. Schließe Einstellungen und öffne sie erneut.',
    'Always protected, cannot be removed': 'Immer geschützt, nicht entfernbar',
    'Show fewer': 'Weniger anzeigen',
    'See all {n} apps': 'Alle {n} Apps anzeigen',
    'It also applies to any password field, in any app.':
      'Gilt auch für jedes Passwortfeld in jeder App.',
    'Learn more': 'Mehr erfahren',
    'Show less': 'Weniger anzeigen',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Nur auf diesem Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Schnellentscheidungen: {source}, aus. Nur auf diesem Mac.',
    'Mexerica already has a Gemini key saved.':
      'Mexerica hat bereits einen Gemini-Schlüssel gespeichert.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Die Antigravity-Abo-Anmeldung funktioniert hier nicht.',
    'Mexerica already has an OpenAI key saved.':
      'Mexerica hat bereits einen OpenAI-Schlüssel gespeichert.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Die Codex-Abo-Anmeldung funktioniert hier nicht.',
    'no key is saved': 'kein Schlüssel gespeichert ist',
    'the key saved in Mexerica is no longer there': 'der gespeicherte Schlüssel nicht mehr da ist',
    'the key was refused': 'der Schlüssel abgelehnt wurde',
    'the monthly limit was reached': 'das Monatslimit erreicht wurde',
    'there was no answer': 'keine Antwort kam',
    'In use now: only this Mac': 'Aktuell genutzt: nur dieser Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Schnellentscheidungen sind aus, bis du das Senden von Beschriftungen erlaubst. Gewählt: {source}.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Du hast {source} gewählt, aber {reason}. Keine andere Quelle springt ein.',
    'In use now: {source}': 'Aktuell genutzt: {source}',
    'Missing: {missing}.': 'Fehlt: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Der Schlüssel fehlt. Live startet ohne ihn nicht.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Gewählt, ohne Erlaubnis: {provider} {source}, mit {media}.',
    'Ready: {provider} {source}, with {media}.': 'Bereit: {provider} {source}, mit {media}.',
    Space: 'Leertaste',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option gehört zu VoiceOver. Wähle eine andere Kombination.',
    'Use at least two modifiers, or one modifier and a key.':
      'Nutze mindestens zwei Sondertasten oder eine Sondertaste und eine Taste.',
    'That key is reserved.': 'Diese Taste ist reserviert.',
    'macOS already uses that combination.': 'macOS nutzt diese Kombination bereits.',
    'Already in use by “{name}”.': 'Bereits verwendet von „{name}“.',
    'Nothing was changed.': 'Nichts wurde geändert.',
    'Try again': 'Erneut versuchen',
    'Skyberga settings are not available here': 'Skyberga-Einstellungen sind hier nicht verfügbar',
    'Skyberga is not available here': 'Skyberga ist hier nicht verfügbar',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Dieses Fenster ist nicht mit Mexerica auf diesem Mac verbunden.',
    Close: 'Schließen',
    'Shortcut for {name}: {keys}': 'Kurzbefehl für {name}: {keys}',
    Change: 'Ändern',
    'Protected by you': 'Von dir geschützt',
    'You have not added any app yet.': 'Du hast noch keine App hinzugefügt.',
    'Add app': 'App hinzufügen',
    'I could not read this month’s spending.':
      'Die Ausgaben dieses Monats konnten nicht gelesen werden.',
    'No silent switching.': 'Kein stiller Wechsel.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Fällt die gewählte Quelle aus, meldet Skyberga das im Panel und macht ohne sie weiter.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Diese Hilfe entscheidet nur zwischen ähnlichen Schaltflächen. Ohne Erlaubnis nutzt Skyberga nur diesen Mac.',
    'Jev source': 'Entscheidungshilfe',
    'Included in your plan, with a spending limit per person.':
      'In deinem Tarif enthalten, mit Ausgabenlimit pro Person.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Dein TypeSafe-Schlüssel im macOS-Schlüsselbund. TypeSafe rechnet direkt mit dir ab.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Dein OpenRouter-Schlüssel im macOS-Schlüsselbund. OpenRouter rechnet direkt mit dir ab.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Dein Google AI Studio-Schlüssel. Hat ein kostenloses Kontingent und antwortet schnell.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Dein OpenAI Platform-Schlüssel. OpenAI rechnet direkt mit dir ab.',
    'Chosen, not in use': 'Gewählt, nicht genutzt',
    'the provider': 'der Anbieter',
    'where the credential comes from': 'woher der Schlüssel kommt',
    'voice or screen': 'Sprache oder Bildschirm',
    'Live mode': 'Live-Modus',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Sprache und Bildschirm in Echtzeit mit deinem gewählten Anbieter. Geschützte Apps und Passwortfelder pausieren alles.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Fällt der Anbieter aus, stoppt Live und meldet es. Skyberga wechselt nie von selbst.',
    'Voice|live': 'Sprache',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Dein Mikrofon ist live, solange der Live-Modus aktiv ist, und die Antwort wird gesprochen.',
    'Screen|live': 'Bildschirm',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Dein Bildschirm geht mit bis zu 1 Bild pro Sekunde raus, nur bei Änderungen.',
    'Live provider': 'Live-Anbieter',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Sprachgespräch von Google, mit Bildschirm bis zu 1 Bild pro Sekunde.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Sprachgespräch von OpenAI, mit Bildschirm bis zu 1 Bild pro Sekunde.',
    'Live credential': 'Live-Schlüssel',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud stellt einen temporären Schlüssel bereit. Du brauchst keinen eigenen.',
    'Own key|live': 'Eigener Schlüssel',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Dein eigener Schlüssel für den gewählten Anbieter, im macOS-Schlüsselbund gespeichert.',
    'Allow Live mode': 'Live-Modus erlauben',
    'Choose the provider, the credential and what goes live first.':
      'Wähle zuerst Anbieter, Schlüssel und Medien aus.',
    'In use now': 'Aktuell genutzt',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Nehme Kurzbefehl für {name} auf. Drücke die neue Kombination oder Esc zum Abbrechen.',
    'Press the new combination…': 'Neue Kombination drücken…',
    Save: 'Speichern',
    Cancel: 'Abbrechen',
    'Remove {app}': '{app} entfernen',
    '{app} is already on your list.': '{app} steht schon auf deiner Liste.',
    '{app} is no longer protected by you.': '{app} wird nicht mehr von dir geschützt.',
    Undo: 'Rückgängig',
    '{app} is already always protected.': '{app} ist bereits immer geschützt.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Der Schlüssel fehlt. Bis dahin nutzt Skyberga nur diesen Mac.',
    'Add key': 'Schlüssel hinzufügen',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica öffnet ein eigenes Fenster für den Schlüssel. Er geht direkt in den Schlüsselbund.',
    Model: 'Modell',
    'Type the key in the Mexerica window that opened.':
      'Gib den Schlüssel im geöffneten Mexerica-Fenster ein.',
    Replace: 'Ersetzen',
    '{spent} of {cap} this month': '{spent} von {cap} diesen Monat',
    'Spending this month': 'Ausgaben diesen Monat',
    'OpenRouter model': 'OpenRouter-Modell',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Bereits in Mexerica gespeicherten Schlüssel nutzen',
    'Stop using the key saved in Mexerica': 'Gespeicherten Schlüssel nicht mehr nutzen',
    'Stop using it': 'Nicht mehr nutzen',
    'Give the permission below first.': 'Erteile zuerst die Erlaubnis unten.',
    'It is used only while the permission below is on.':
      'Wird nur genutzt, solange die Erlaubnis unten aktiv ist.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Füge einen eigenen Schlüssel hinzu oder nutze Mexerica Cloud.',
    'Use Mexerica Cloud': 'Mexerica Cloud nutzen',
    'through Mexerica Cloud': 'über Mexerica Cloud',
    'microphone only': 'nur Mikrofon',
    'At least one of the two stays on.': 'Mindestens eines von beiden bleibt an.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Gilt nur für die Auswahl oben. Bei Änderungen frage ich erneut.',
    'microphone and screen': 'Mikrofon und Bildschirm',
    'Choose the provider to see its key.': 'Wähle den Anbieter, um seinen Schlüssel zu sehen.',
    'with your own key': 'mit eigenem Schlüssel',
    'screen only': 'nur Bildschirm',
    'Allow sending live to {provider}?': 'Live-Senden an {provider} erlauben?',
    'Goes live: {media}. To: {provider}, {source}.':
      'Geht live: {media}. An: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Geschützte Apps und Passwortfelder pausieren alles.',
    'Jev source: {source}': 'Schnellentscheidungen: {source}',
  },
  pl: {
    'Use Skyberga on this Mac': 'Używaj Skyberga na tym Macu',
    'Turns on the floating panel and the pointing shortcut.':
      'Włącza pływający panel i skrót do wskazywania.',
    'Allow the modes that act': 'Zezwól na tryby działania',
    'Listen while you point': 'Słuchaj podczas wskazywania',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Gdy trzymasz skrót, twoja mowa zamienia się w pytanie. Nic nie jest wysyłane, zanim to sprawdzisz.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Pokazuje na ekranie, gdzie kliknąć, a jeśli pozwolisz, działa za ciebie na tym Macu. Zawsze masz kontrolę.',
    'Point and Ask': 'Wskaż i zapytaj',
    'Bring focus to Skyberga': 'Przenieś fokus na Skyberga',
    Shortcuts: 'Skróty',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Kombinacje z Control + Option nie są akceptowane: należą do VoiceOver.',
    'Hold the keys, point, and release.': 'Przytrzymaj klawisze, wskaż i puść.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Przenosi klawiaturę do panelu: na kartę zgody, jeśli jest.',
    'Esc twice, from any app. This one is fixed.':
      'Esc dwa razy, z dowolnej aplikacji. Ten jest stały.',
    'I could not load these settings.': 'Nie udało się wczytać tych ustawień.',
    'I could not save that. Nothing changed.': 'Nie udało się zapisać. Nic się nie zmieniło.',
    'Loading…': 'Ładowanie…',
    General: 'Ogólne',
    'Protected apps': 'Chronione aplikacje',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'W tych aplikacjach Skyberga nie czyta ekranu, nie wskazuje i nie działa.',
    'Quick decisions (Jev)': 'Szybkie decyzje',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Pomaga Skyberga wybierać między podobnymi przyciskami na ekranie.',
    'TypeSafe key': 'Klucz TypeSafe',
    'Add the TypeSafe key': 'Dodaj klucz TypeSafe',
    'Replace the TypeSafe key': 'Zastąp klucz TypeSafe',
    'OpenRouter key': 'Klucz OpenRouter',
    'Add the OpenRouter key': 'Dodaj klucz OpenRouter',
    'Replace the OpenRouter key': 'Zastąp klucz OpenRouter',
    'Gemini key': 'Klucz Google',
    'Add the Gemini key': 'Dodaj klucz Google',
    'Replace the Gemini key': 'Zastąp klucz Google',
    'OpenAI key': 'Klucz OpenAI',
    'Add the OpenAI key': 'Dodaj klucz OpenAI',
    'Replace the OpenAI key': 'Zastąp klucz OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'Zapisano w pęku kluczy macOS. Nigdy nie będzie ponownie pokazany.',
    'Using the key already saved in Mexerica.': 'Używa klucza zapisanego już w Mexerica.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Klucz zapisany w Mexerica już nie istnieje. Nie używa się żadnego innego.',
    'No key saved.': 'Brak zapisanego klucza.',
    'Button “Send to Ana Souza”': 'Przycisk „Wyślij do Anny Nowak”',
    'Button “Send to ▮▮▮▮”': 'Przycisk „Wyślij do ▮▮▮▮”',
    'Button “Export PDF”': 'Przycisk „Eksportuj PDF”',
    'Link “Contract 123.456.789-00”': 'Link „Umowa 123.456.789-00”',
    'Link “▮▮▮▮”': 'Link „▮▮▮▮”',
    'On this Mac': 'Na tym Macu',
    'What is sent': 'Co jest wysyłane',
    'Send screen labels to Jev': 'Wysyłaj nazwy przycisków z ekranu',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Wysyłane są tylko typowe słowa z przycisków i menu ze stałej listy Mexerica, rodzaj każdego elementu i żądana czynność. Każdy inny tekst, na przykład imiona, liczby i tytuły, jest najpierw zakrywany.',
    'Allow sending screen labels to Jev?': 'Zezwolić na wysyłanie nazw przycisków?',
    Allow: 'Zezwól',
    'Not now': 'Nie teraz',
    'Hide the example': 'Ukryj przykład',
    'See an example of what is sent': 'Zobacz przykład wysyłanych danych',
    'No answer': 'Brak odpowiedzi',
    'Key refused': 'Klucz odrzucony',
    'Key missing': 'Brak klucza',
    'Monthly limit reached': 'Osiągnięto limit miesięczny',
    'Your permission is missing': 'Brak twojej zgody',
    'Connection working · {model} answered in {ms} ms':
      'Połączenie działa · {model} odpowiedział w {ms} ms',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'Połączenie działa · odpowiedź w {ms} ms',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Testowanie…',
    'Test connection': 'Testuj połączenie',
    'Always protected': 'Zawsze chronione',
    'They come with Mexerica and cannot be removed.': 'Są częścią Mexerica i nie można ich usunąć.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'Lista zawsze chronionych aplikacji nie dotarła. Zamknij i otwórz Ustawienia ponownie.',
    'Always protected, cannot be removed': 'Zawsze chroniona, nie można usunąć',
    'Show fewer': 'Pokaż mniej',
    'See all {n} apps': 'Zobacz wszystkie {n} aplikacje',
    'It also applies to any password field, in any app.':
      'Dotyczy także każdego pola hasła w dowolnej aplikacji.',
    'Learn more': 'Dowiedz się więcej',
    'Show less': 'Pokaż mniej',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Tylko na tym Macu',
    'Jev source: {source}, off. Only on this Mac.':
      'Szybkie decyzje: {source}, wył. Tylko na tym Macu.',
    'Mexerica already has a Gemini key saved.': 'Mexerica ma już zapisany klucz Gemini.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Logowanie subskrypcji Antigravity nie działa tutaj.',
    'Mexerica already has an OpenAI key saved.': 'Mexerica ma już zapisany klucz OpenAI.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Logowanie subskrypcji Codex nie działa tutaj.',
    'no key is saved': 'brak zapisanego klucza',
    'the key saved in Mexerica is no longer there': 'zapisany klucz już nie istnieje',
    'the key was refused': 'klucz został odrzucony',
    'the monthly limit was reached': 'osiągnięto limit miesięczny',
    'there was no answer': 'nie było odpowiedzi',
    'In use now: only this Mac': 'W użyciu teraz: tylko ten Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Szybkie decyzje są wyłączone, dopóki nie wyrazisz zgody. Wybrano {source}.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Wybrano {source}, ale {reason}. Żadne inne źródło nie wchodzi w jego miejsce.',
    'In use now: {source}': 'W użyciu teraz: {source}',
    'Missing: {missing}.': 'Brakuje: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Brakuje klucza. Live nie wystartuje bez niego.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Wybrano, bez zgody: {provider} {source}, z {media}.',
    'Ready: {provider} {source}, with {media}.': 'Gotowe: {provider} {source}, z {media}.',
    Space: 'Spacja',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option należy do VoiceOver. Wybierz inną kombinację.',
    'Use at least two modifiers, or one modifier and a key.':
      'Użyj co najmniej dwóch modyfikatorów albo modyfikatora i klawisza.',
    'That key is reserved.': 'Ten klawisz jest zarezerwowany.',
    'macOS already uses that combination.': 'macOS używa już tej kombinacji.',
    'Already in use by “{name}”.': 'Już używane przez „{name}”.',
    'Nothing was changed.': 'Nic nie zostało zmienione.',
    'Try again': 'Spróbuj ponownie',
    'Skyberga settings are not available here': 'Ustawienia Skyberga nie są tu dostępne',
    'Skyberga is not available here': 'Skyberga nie jest tu dostępny',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'To okno nie jest połączone z Mexerica na tym Macu.',
    Close: 'Zamknij',
    'Shortcut for {name}: {keys}': 'Skrót dla {name}: {keys}',
    Change: 'Zmień',
    'Protected by you': 'Chronione przez ciebie',
    'You have not added any app yet.': 'Nie dodałeś jeszcze żadnej aplikacji.',
    'Add app': 'Dodaj aplikację',
    'I could not read this month’s spending.': 'Nie udało się odczytać wydatków z tego miesiąca.',
    'No silent switching.': 'Bez cichego przełączania.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Jeśli wybrane źródło zawiedzie, Skyberga zgłosi to w panelu i będzie działać bez niego.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Ta pomoc rozstrzyga tylko między podobnymi przyciskami. Bez zgody Skyberga używa tylko tego Maca.',
    'Jev source': 'Źródło decyzji',
    'Included in your plan, with a spending limit per person.':
      'Wliczone w twój plan, z limitem wydatków na osobę.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Twój klucz TypeSafe w pęku kluczy macOS. TypeSafe rozlicza się bezpośrednio z tobą.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Twój klucz OpenRouter w pęku kluczy macOS. OpenRouter rozlicza się bezpośrednio z tobą.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Twój klucz Google AI Studio. Ma darmowy plan i odpowiada szybko.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Twój klucz OpenAI Platform. OpenAI rozlicza się bezpośrednio z tobą.',
    'Chosen, not in use': 'Wybrany, nieużywany',
    'the provider': 'dostawca',
    'where the credential comes from': 'skąd pochodzi klucz',
    'voice or screen': 'głos lub ekran',
    'Live mode': 'Tryb Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Głos i ekran na żywo z wybranym dostawcą. Chronione aplikacje i pola haseł wszystko wstrzymują.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Jeśli dostawca zawiedzie, Live zatrzymuje się i informuje. Skyberga nigdy nie przełącza się sam.',
    'Voice|live': 'Głos',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Twój mikrofon jest na żywo w trybie Live, a odpowiedź jest wypowiadana.',
    'Screen|live': 'Ekran',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Twój ekran idzie do 1 klatki na sekundę, tylko gdy się zmienia.',
    'Live provider': 'Dostawca Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Rozmowa głosowa Google, z ekranem do 1 klatki na sekundę.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Rozmowa głosowa OpenAI, z ekranem do 1 klatki na sekundę.',
    'Live credential': 'Klucz Live',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud wydaje tymczasowe poświadczenie. Nie potrzebujesz klucza.',
    'Own key|live': 'Własny klucz',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Twój własny klucz dla wybranego dostawcy, zapisany w pęku kluczy macOS.',
    'Allow Live mode': 'Zezwól na tryb Live',
    'Choose the provider, the credential and what goes live first.':
      'Wybierz najpierw dostawcę, klucz i media.',
    'In use now': 'W użyciu teraz',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Nagrywanie skrótu dla {name}. Naciśnij nową kombinację lub Esc, aby anulować.',
    'Press the new combination…': 'Naciśnij nową kombinację…',
    Save: 'Zapisz',
    Cancel: 'Anuluj',
    'Remove {app}': 'Usuń {app}',
    '{app} is already on your list.': '{app} jest już na twojej liście.',
    '{app} is no longer protected by you.': '{app} nie jest już przez ciebie chroniona.',
    Undo: 'Cofnij',
    '{app} is already always protected.': '{app} jest już zawsze chroniona.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Brakuje klucza. Do tego czasu Skyberga decyduje tylko lokalnie.',
    'Add key': 'Dodaj klucz',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica otwiera osobne okno dla klucza. Trafia prosto do pęku kluczy.',
    Model: 'Model',
    'Type the key in the Mexerica window that opened.': 'Wpisz klucz w otwartym oknie Mexerica.',
    Replace: 'Zastąp',
    '{spent} of {cap} this month': '{spent} z {cap} w tym miesiącu',
    'Spending this month': 'Wydatki w tym miesiącu',
    'OpenRouter model': 'Model OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Użyj klucza już zapisanego w Mexerica',
    'Stop using the key saved in Mexerica': 'Przestań używać klucza zapisanego w Mexerica',
    'Stop using it': 'Przestań używać',
    'Give the permission below first.': 'Najpierw udziel zgody poniżej.',
    'It is used only while the permission below is on.':
      'Używane tylko, gdy zgoda poniżej jest włączona.',
    'Add a key of your own, or use Mexerica Cloud.': 'Dodaj własny klucz albo użyj Mexerica Cloud.',
    'Use Mexerica Cloud': 'Użyj Mexerica Cloud',
    'through Mexerica Cloud': 'przez Mexerica Cloud',
    'microphone only': 'tylko mikrofon',
    'At least one of the two stays on.': 'Przynajmniej jedno z nich pozostaje włączone.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Dotyczy tylko powyższego wyboru. Przy zmianach zapytam ponownie.',
    'microphone and screen': 'mikrofon i ekran',
    'Choose the provider to see its key.': 'Wybierz dostawcę, aby zobaczyć jego klucz.',
    'with your own key': 'z własnym kluczem',
    'screen only': 'tylko ekran',
    'Allow sending live to {provider}?': 'Zezwolić na wysyłanie na żywo do {provider}?',
    'Goes live: {media}. To: {provider}, {source}.': 'Na żywo: {media}. Do: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Chronione aplikacje i pola haseł wszystko wstrzymują.',
    'Jev source: {source}': 'Szybkie decyzje: {source}',
  },
  uk: {
    'Use Skyberga on this Mac': 'Використовувати Skyberga на цьому Mac',
    'Turns on the floating panel and the pointing shortcut.':
      'Вмикає плаваючу панель і клавішу для вказування.',
    'Allow the modes that act': 'Дозволити режими з діями',
    'Listen while you point': 'Слухати, поки ви вказуєте',
    'With the shortcut held, what you say becomes the text of the question. Nothing is sent before you check it.':
      'Поки утримуєте клавішу, сказане стає питанням. Нічого не надсилається до вашої перевірки.',
    Skyberga: 'Skyberga',
    'Shows on your screen where to click and, if you allow it, acts for you on this Mac. You are always in control.':
      'Показує на екрані, куди натиснути, і за вашим дозволом діє за вас на цьому Mac. Контроль завжди у вас.',
    'Point and Ask': 'Вказати й запитати',
    'Bring focus to Skyberga': 'Перенести фокус на Skyberga',
    Shortcuts: 'Клавіші швидкого доступу',
    'Combinations with Control + Option are not accepted: they belong to VoiceOver.':
      'Комбінації з Control + Option не приймаються: вони належать VoiceOver.',
    'Hold the keys, point, and release.': 'Утримуйте клавіші, вкажіть і відпустіть.',
    'Puts the keyboard in the panel: on the approval card, if there is one.':
      'Переносить клавіатуру в панель: на картку схвалення, якщо вона є.',
    'Esc twice, from any app. This one is fixed.':
      'Двічі Esc із будь-якого застосунку. Це фіксоване поєднання.',
    'I could not load these settings.': 'Не вдалося завантажити ці налаштування.',
    'I could not save that. Nothing changed.': 'Не вдалося зберегти. Нічого не змінилося.',
    'Loading…': 'Завантаження…',
    General: 'Загальні',
    'Protected apps': 'Захищені застосунки',
    'In these apps Skyberga does not read the screen, point or act, in any mode.':
      'У цих застосунках Skyberga не читає екран, не вказує і не діє.',
    'Quick decisions (Jev)': 'Швидкі рішення',
    'Helps Skyberga choose between similar buttons on the screen.':
      'Допомагає Skyberga вибирати між схожими кнопками на екрані.',
    'TypeSafe key': 'Ключ TypeSafe',
    'Add the TypeSafe key': 'Додати ключ TypeSafe',
    'Replace the TypeSafe key': 'Замінити ключ TypeSafe',
    'OpenRouter key': 'Ключ OpenRouter',
    'Add the OpenRouter key': 'Додати ключ OpenRouter',
    'Replace the OpenRouter key': 'Замінити ключ OpenRouter',
    'Gemini key': 'Ключ Google',
    'Add the Gemini key': 'Додати ключ Google',
    'Replace the Gemini key': 'Замінити ключ Google',
    'OpenAI key': 'Ключ OpenAI',
    'Add the OpenAI key': 'Додати ключ OpenAI',
    'Replace the OpenAI key': 'Замінити ключ OpenAI',
    'Saved in the macOS Keychain. It is never shown again.':
      'Збережено у В’язці ключів macOS. Більше ніколи не показується.',
    'Using the key already saved in Mexerica.': 'Використовується ключ, уже збережений у Mexerica.',
    'The key saved in Mexerica is no longer there. No other key is used in its place.':
      'Ключа в Mexerica більше немає. Інший ключ не використовується.',
    'No key saved.': 'Ключ не збережено.',
    'Button “Send to Ana Souza”': 'Кнопка «Надіслати Анні»',
    'Button “Send to ▮▮▮▮”': 'Кнопка «Надіслати ▮▮▮▮»',
    'Button “Export PDF”': 'Кнопка «Експортувати PDF»',
    'Link “Contract 123.456.789-00”': 'Посилання «Договір 123.456.789-00»',
    'Link “▮▮▮▮”': 'Посилання «▮▮▮▮»',
    'On this Mac': 'На цьому Mac',
    'What is sent': 'Що надсилається',
    'Send screen labels to Jev': 'Надсилати назви кнопок з екрана',
    'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.':
      'Надсилаються лише звичайні слова кнопок і меню зі сталого списку Mexerica, тип кожного елемента та запитана дія. Будь-який інший текст, як-от імена, числа й заголовки, спершу приховується.',
    'Allow sending screen labels to Jev?': 'Дозволити надсилання назв кнопок?',
    Allow: 'Дозволити',
    'Not now': 'Не зараз',
    'Hide the example': 'Сховати приклад',
    'See an example of what is sent': 'Показати приклад надсилання',
    'No answer': 'Немає відповіді',
    'Key refused': 'Ключ відхилено',
    'Key missing': 'Ключ відсутній',
    'Monthly limit reached': 'Досягнуто місячний ліміт',
    'Your permission is missing': 'Немає вашого дозволу',
    'Connection working · {model} answered in {ms} ms':
      'З’єднання працює · {model} відповіла за {ms} мс',
    'Gemini Decision 2': 'Gemini Decision 2',
    'Connection working · answered in {ms} ms': 'З’єднання працює · відповідь за {ms} мс',
    '{reason} · {code}': '{reason} · {code}',
    'Testing…': 'Перевірка…',
    'Test connection': 'Перевірити з’єднання',
    'Always protected': 'Завжди захищені',
    'They come with Mexerica and cannot be removed.':
      'Вони входять у Mexerica, видалити їх не можна.',
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.':
      'Список захищених застосунків не надійшов. Закрийте й відкрийте Налаштування знову.',
    'Always protected, cannot be removed': 'Завжди захищено, не можна видалити',
    'Show fewer': 'Показати менше',
    'See all {n} apps': 'Показати всі {n} застосунків',
    'It also applies to any password field, in any app.':
      'Також діє для будь-якого поля пароля в будь-якому застосунку.',
    'Learn more': 'Докладніше',
    'Show less': 'Згорнути',
    'Mexerica Cloud': 'Mexerica Cloud',
    TypeSafe: 'TypeSafe',
    OpenRouter: 'OpenRouter',
    'Gemini Decisions': 'Google Gemini',
    Gemini: 'Gemini',
    'OpenAI Decisions': 'OpenAI',
    OpenAI: 'OpenAI',
    'Only on this Mac': 'Лише на цьому Mac',
    'Jev source: {source}, off. Only on this Mac.':
      'Швидкі рішення: {source}, вимк. Лише на цьому Mac.',
    'Mexerica already has a Gemini key saved.': 'У Mexerica вже збережено ключ Gemini.',
    'The Antigravity subscription sign-in does not include the Decisions API.':
      'Вхід за підпискою Antigravity тут не працює.',
    'Mexerica already has an OpenAI key saved.': 'У Mexerica вже збережено ключ OpenAI.',
    'The Codex subscription sign-in does not include the Decisions API.':
      'Вхід за підпискою Codex тут не працює.',
    'no key is saved': 'ключ не збережено',
    'the key saved in Mexerica is no longer there': 'ключ у Mexerica більше не знайдено',
    'the key was refused': 'ключ відхилено',
    'the monthly limit was reached': 'досягнуто місячний ліміт',
    'there was no answer': 'не було відповіді',
    'In use now: only this Mac': 'Зараз використовується: лише цей Mac',
    'Jev is off until you allow sending screen labels. You chose {source} for when you do.':
      'Швидкі рішення вимкнено, доки ви не дозволите надсилати назви. Вибрано {source}.',
    'You chose {source}, but {reason}. No other source steps in.':
      'Ви вибрали {source}, але {reason}. Інше джерело не підміняє його.',
    'In use now: {source}': 'Зараз використовується: {source}',
    'Missing: {missing}.': 'Бракує: {missing}.',
    'The key is missing. Live does not start without it, and no other credential is used.':
      'Немає ключа. Live не запуститься без нього.',
    'Chosen, without permission: {provider} {source}, with {media}.':
      'Вибрано, без дозволу: {provider} {source}, {media}.',
    'Ready: {provider} {source}, with {media}.': 'Готово: {provider} {source}, {media}.',
    Space: 'Пробіл',
    'Control + Option belongs to VoiceOver. Choose another combination.':
      'Control + Option належить VoiceOver. Виберіть іншу комбінацію.',
    'Use at least two modifiers, or one modifier and a key.':
      'Використайте щонайменше два модифікатори або модифікатор і клавішу.',
    'That key is reserved.': 'Ця клавіша зарезервована.',
    'macOS already uses that combination.': 'macOS уже використовує цю комбінацію.',
    'Already in use by “{name}”.': 'Уже використовується: «{name}».',
    'Nothing was changed.': 'Нічого не змінилося.',
    'Try again': 'Спробувати ще раз',
    'Skyberga settings are not available here': 'Налаштування Skyberga тут недоступні',
    'Skyberga is not available here': 'Skyberga тут недоступний',
    'This window is not connected to Mexerica on this Mac. Nothing is running.':
      'Це вікно не підключено до Mexerica на цьому Mac.',
    Close: 'Закрити',
    'Shortcut for {name}: {keys}': 'Поєднання для «{name}»: {keys}',
    Change: 'Змінити',
    'Protected by you': 'Захищені вами',
    'You have not added any app yet.': 'Ви ще не додали жодного застосунку.',
    'Add app': 'Додати застосунок',
    'I could not read this month’s spending.': 'Не вдалося прочитати витрати цього місяця.',
    'No silent switching.': 'Без прихованої підміни.',
    'If the chosen source fails, Skyberga says so in the panel and carries on without Jev, stopping when in doubt. It never uses another source on its own.':
      'Якщо джерело не спрацює, Skyberga повідомить у панелі та продовжить без нього.',
    'Jev only breaks ties between similar targets. It can ask for more care or abstain, but never allow what is forbidden. Without your permission above, Skyberga decides only with what this Mac resolves.':
      'Помічник вибирає лише між схожими кнопками. Без дозволу працює лише цей Mac.',
    'Jev source': 'Джерело рішень',
    'Included in your plan, with a spending limit per person.':
      'Включено у ваш план, з лімітом витрат на людину.',
    'Your TypeSafe key, kept in the macOS Keychain. TypeSafe bills you, and the key never reaches the Bots or the chat.':
      'Ваш ключ TypeSafe у В’язці ключів macOS. Рахунок виставляє TypeSafe.',
    'Your OpenRouter key, kept in the macOS Keychain apart from the TypeSafe one. OpenRouter bills you, and the key never reaches the Bots or the chat.':
      'Ваш ключ OpenRouter у В’язці ключів macOS. Рахунок виставляє OpenRouter.',
    'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Bots or the chat.':
      'Ваш ключ Google AI Studio. Має безкоштовний тариф і відповідає швидко.',
    'Your OpenAI Platform key. OpenAI bills you, and the key never reaches the Bots or the chat.':
      'Ваш ключ OpenAI Platform. Рахунок виставляє OpenAI.',
    'Chosen, not in use': 'Вибрано, не використовується',
    'the provider': 'постачальник',
    'where the credential comes from': 'звідки береться ключ',
    'voice or screen': 'голос або екран',
    'Live mode': 'Режим Live',
    'Voice and screen in real time, with one provider you choose. Protected apps and password fields pause everything.':
      'Голос і екран у реальному часі з вибраним постачальником. Захищені застосунки та поля паролів ставлять усе на паузу.',
    'If the chosen provider fails, Live stops and says so. Skyberga never switches providers or credentials on its own, and never uses a subscription sign-in.':
      'Якщо постачальник недоступний, Live зупиняється й повідомляє. Skyberga ніколи не перемикається сам.',
    'Voice|live': 'Голос',
    'Your microphone goes live while Live mode is on, and the answer is spoken.':
      'Ваш мікрофон працює в режимі Live, а відповідь звучить уголос.',
    'Screen|live': 'Екран',
    'Your screen goes at up to 1 frame per second, only when it changes.':
      'Екран передається до 1 кадру на секунду, лише при змінах.',
    'Live provider': 'Постачальник Live',
    'Gemini Live': 'Gemini Live',
    'Voice conversation by Google, with the screen at up to 1 frame per second.':
      'Голосова розмова від Google, з екраном до 1 кадру на секунду.',
    'OpenAI Realtime': 'OpenAI',
    'Voice conversation by OpenAI, with the screen at up to 1 frame per second.':
      'Голосова розмова від OpenAI, з екраном до 1 кадру на секунду.',
    'Live credential': 'Ключ Live',
    'Mexerica Cloud|live': 'Mexerica Cloud',
    'Mexerica Cloud issues a temporary credential. You need no key.':
      'Mexerica Cloud видає тимчасовий доступ. Власний ключ не потрібен.',
    'Own key|live': 'Власний ключ',
    'Your own key for the chosen provider, kept in the macOS Keychain. The provider bills you.':
      'Ваш власний ключ для вибраного постачальника у В’язці ключів macOS.',
    'Allow Live mode': 'Дозволити режим Live',
    'Choose the provider, the credential and what goes live first.':
      'Спочатку виберіть постачальника, ключ і що передавати.',
    'In use now': 'Зараз використовується',
    'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.':
      'Запис комбінації для «{name}». Натисніть нову або Esc для скасування.',
    'Press the new combination…': 'Натисніть нову комбінацію…',
    Save: 'Зберегти',
    Cancel: 'Скасувати',
    'Remove {app}': 'Видалити {app}',
    '{app} is already on your list.': '{app} уже у вашому списку.',
    '{app} is no longer protected by you.': '{app} більше не захищено вами.',
    Undo: 'Скасувати',
    '{app} is already always protected.': '{app} уже завжди захищено.',
    'The key is missing. Until then Skyberga decides only with what this Mac resolves.':
      'Немає ключа. Поки Skyberga вирішує лише локально.',
    'Add key': 'Додати ключ',
    'Mexerica opens a window of its own for the key. It goes straight to the Keychain and never passes through this page.':
      'Mexerica відкриє окреме вікно для ключа. Він потрапить прямо у В’язку ключів.',
    Model: 'Модель',
    'Type the key in the Mexerica window that opened.': 'Введіть ключ у відкритому вікні Mexerica.',
    Replace: 'Замінити',
    '{spent} of {cap} this month': '{spent} із {cap} цього місяця',
    'Spending this month': 'Витрати цього місяця',
    'OpenRouter model': 'Модель OpenRouter',
    'Jev (TypeSafe)': 'TypeSafe',
    'Use the key already saved in Mexerica': 'Використовувати ключ із Mexerica',
    'Stop using the key saved in Mexerica': 'Перестати використовувати ключ із Mexerica',
    'Stop using it': 'Перестати використовувати',
    'Give the permission below first.': 'Спочатку надайте дозвіл нижче.',
    'It is used only while the permission below is on.':
      'Використовується лише поки дозвіл нижче ввімкнено.',
    'Add a key of your own, or use Mexerica Cloud.':
      'Додайте власний ключ або використайте Mexerica Cloud.',
    'Use Mexerica Cloud': 'Використовувати Mexerica Cloud',
    'through Mexerica Cloud': 'через Mexerica Cloud',
    'microphone only': 'лише мікрофон',
    'At least one of the two stays on.': 'Щонайменше одне з двох лишається ввімкненим.',
    'It covers only what is chosen above. If you change the provider, the credential or what goes live, I ask again. The permission for Jev does not count here.':
      'Діє лише для вибраного вище. При змінах я запитаю знову.',
    'microphone and screen': 'мікрофон і екран',
    'Choose the provider to see its key.': 'Виберіть постачальника, щоб побачити його ключ.',
    'with your own key': 'із власним ключем',
    'screen only': 'лише екран',
    'Allow sending live to {provider}?': 'Дозволити пряме надсилання до {provider}?',
    'Goes live: {media}. To: {provider}, {source}.': 'Наживо: {media}. Куди: {provider}, {source}.',
    'Protected apps and password fields pause everything.':
      'Захищені застосунки та поля паролів ставлять усе на паузу.',
    'Jev source: {source}': 'Швидкі рішення: {source}',
  },
}

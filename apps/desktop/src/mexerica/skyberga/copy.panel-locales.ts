/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords -- One table per app language; interface text, not secrets. */
// What the panel says while it works, points, answers and stops, in the other app locales.
// Portuguese is beside each key in the other copy files.
import type { Locale } from '../../i18n/languages.ts'

const ES = {
  'Ready to help': 'Listo para ayudar',
  'Looking at the screen': 'Mirando la pantalla',
  'Finding what you asked for.': 'Buscando lo que pediste.',
  'Showing where to click': 'Mostrando dónde hacer clic',
  '{app} · the next step is “{target}”. You do it.':
    '{app} · el siguiente paso es “{target}”. Lo haces tú.',
  'Acting in {app}': 'Actuando en {app}',
  'Getting ready: {action}.': 'Preparando: {action}.',
  'Doing now: {action}.': 'Haciendo ahora: {action}.',
  'Checking the result: {action}.': 'Comprobando el resultado: {action}.',
  'Waiting for your approval': 'Esperando tu aprobación',
  'Nothing happens without your yes.': 'No pasa nada sin tu sí.',
  'Nothing has left this Mac yet.': 'Todavía no ha salido nada de este Mac.',
  'Session ended': 'Sesión terminada',
  'Nothing else will be done.': 'No se hará nada más.',
  'You paused.': 'Lo pausaste.',
  'You took over.': 'Tomaste el control.',
  'You moved the mouse.': 'Moviste el ratón.',
  'You used the keyboard.': 'Usaste el teclado.',
  'You started pointing.': 'Empezaste a señalar.',
  'You finished pointing. I did not pick up where I left off.':
    'Terminaste de señalar. No seguí donde lo dejé.',
  'You pressed Esc.': 'Pulsaste Esc.',
  'Declined. Nothing was done.': 'Rechazado. No se hizo nada.',
  'Password field in focus': 'Campo de contraseña activo',
  'I do not look or type here.': 'Aquí no miro ni escribo.',
  'Waiting for the Mac to be ready.': 'Esperando a que el Mac esté listo.',
  'Leave the password field to resume.': 'Sal del campo de contraseña para reanudar.',
  'I lost the safety signal': 'Perdí la señal de seguridad',
  'Without it I cannot tell when you take over, so I stopped.':
    'Sin ella no sé cuándo tomas el control, así que paré.',
  'Resume comes back when the signal does.': 'Reanudar vuelve cuando vuelva la señal.',
  'I lost the connection to the Mac': 'Perdí la conexión con el Mac',
  'I stopped to be safe. If something was under way, check it in the app.':
    'Paré por seguridad. Si había algo en curso, compruébalo en la app.',
  'Resume comes back when the connection does.': 'Reanudar vuelve cuando vuelva la conexión.',
  'This Mac is already in use': 'Este Mac ya está en uso',
  'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
    'Otra conversación está usando Skyberga en este Mac. No le quito el turno a nadie.',
  'You are using the Mac': 'Estás usando el Mac',
  'I wait for you to finish. Ask again whenever you like.':
    'Espero a que termines. Vuelve a pedirlo cuando quieras.',
  'I do not act in this app': 'No actúo en esta app',
  'This app is protected. Here I do not read the screen, point or act.':
    'Esta app está protegida. Aquí no leo la pantalla, no señalo ni actúo.',
  'I captured nothing. You can still ask with text.':
    'No capturé nada. Aún puedes preguntar por texto.',
  'Your own key is not responding': 'Tu clave propia no responde',
  'The key is missing.': 'Falta la clave.',
  'TypeSafe refused the key.': 'TypeSafe rechazó la clave.',
  'TypeSafe did not answer.': 'TypeSafe no respondió.',
  'I did not switch to Mexerica Cloud: that choice is yours alone.':
    'No cambié a Mexerica Cloud: esa elección es solo tuya.',
  'Mexerica Cloud is not responding': 'Mexerica Cloud no responde',
  'I did not use your own key: that choice is yours alone.':
    'No usé tu clave propia: esa elección es solo tuya.',
  'I carry on without Jev and stop when in doubt.': 'Sigo sin esa ayuda y paro si tengo dudas.',
  'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
    'Para elegir entre botones parecidos necesito enviar los nombres de los botones de la pantalla. Sin eso, decido solo con lo que resuelve este Mac.',
  'The approval expired': 'La aprobación caducó',
  'The approval is no longer valid': 'La aprobación ya no es válida',
  'I could not go on': 'No pude seguir',
  'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
    'En este paso la ventana no estaba como esperaba, así que me detuve ahí. Compruébalo en la app antes de pedirlo de nuevo.',
  'Action cancelled': 'Acción cancelada',
  'I stopped before finishing. Check in the app whether something was left half done.':
    'Paré antes de terminar. Comprueba en la app si algo quedó a medias.',
  'I could not act': 'No pude actuar',
  'Controlling the Mac failed. Check in the app whether something was left half done.':
    'Falló el control del Mac. Comprueba en la app si algo quedó a medias.',
  'I could not confirm': 'No pude confirmarlo',
  'I acted, but could not confirm the result. Check in the app before going on.':
    'Actué, pero no pude confirmar el resultado. Compruébalo en la app antes de seguir.',
  'That request is no longer valid': 'Esa petición ya no es válida',
  'The session changed while the request was on its way. Nothing was done.':
    'La sesión cambió mientras llegaba la petición. No se hizo nada.',
  '1 shown': '1 mostrado',
  '{n} shown': '{n} mostrados',
  '1 done': '1 hecho',
  '{n} done': '{n} hechos',
  '1 approved': '1 aprobado',
  '{n} approved': '{n} aprobados',
  '1 cancelled': '1 cancelado',
  '{n} cancelled': '{n} cancelados',
  'What happened in this session': 'Qué pasó en esta sesión',
  '1 action may have been left half done. Check it in the app.':
    '1 acción pudo quedar a medias. Compruébala en la app.',
  '{n} actions may have been left half done. Check them in the app.':
    '{n} acciones pudieron quedar a medias. Compruébalas en la app.',
  'Jev source: {source}, not responding': 'Decisiones rápidas: {source}, sin respuesta',
  'Hold to talk': 'Mantén pulsado para hablar',
  'Turn voice on in Settings › Voice': 'Activa la voz en Configuración › Voz',
  'Turn it on in Settings › Skyberga': 'Actívalo en Configuración › Skyberga',
  Send: 'Enviar',
  'Ask or tell Skyberga what to do': 'Pide o dile a Skyberga qué hacer',
  'Message to Skyberga': 'Mensaje para Skyberga',
  'Crop expired': 'Recorte caducado',
  'Crop · {target}': 'Recorte · {target}',
  'Crop of the screen': 'Recorte de la pantalla',
  Review: 'Revisar',
  'Remove the crop': 'Quitar el recorte',
  'Pending: review it before sending.': 'Pendiente: revísalo antes de enviar.',
  'Protected · nothing here is captured': 'Protegido · aquí no se captura nada',
  Protected: 'Protegido',
  'Pinned targets': 'Objetivos fijados',
  '{n} of {max}': '{n} de {max}',
  '{n} of {max} targets pinned': '{n} de {max} objetivos fijados',
  'Remove target {n}: {label}, in {app}': 'Quitar el objetivo {n}: {label}, en {app}',
  'Clear the pinned targets': 'Borrar los objetivos fijados',
  Clear: 'Borrar',
  'Crop of target {n}': 'Recorte del objetivo {n}',
  'That is the limit of {max} targets. Remove one to pin another.':
    'Ese es el límite de {max} objetivos. Quita uno para fijar otro.',
  'Dragging an area · {w} × {h} pt': 'Arrastrando un área · {w} × {h} pt',
  'That target was already gone.': 'Ese objetivo ya no estaba fijado.',
  'I could not change the pinned targets. Nothing was changed.':
    'No pude cambiar los objetivos fijados. No se cambió nada.',
  'Answer from Skyberga': 'Respuesta de Skyberga',
  'About what you pointed at.': 'Sobre lo que señalaste.',
  Copy: 'Copiar',
  Copied: 'Copiado',
  'Paste into the app': 'Pegar en la app',
  Pasted: 'Pegado',
  'Open in the conversation': 'Abrir en la conversación',
  'I do not paste here: this app is protected.': 'No pego aquí: esta app está protegida.',
  'I do not paste: the window changed since your question.':
    'No pego: la ventana cambió desde tu pregunta.',
  'I do not paste: a password field is in focus.': 'No pego: hay un campo de contraseña activo.',
  'I do not paste: the place it was meant for is gone.': 'No pego: el lugar de destino ya no está.',
  'I do not paste: pasting is not allowed in this place.':
    'No pego: no se permite pegar en este lugar.',
  'Nothing was pasted.': 'No se pegó nada.',
  'This is no longer the current answer. Nothing was done.':
    'Esta ya no es la respuesta actual. No se hizo nada.',
  'Mexerica does not allow this here. Nothing was done.':
    'Mexerica no permite esto aquí. No se hizo nada.',
  'I could not reach Mexerica. Nothing was done.':
    'No pude contactar con Mexerica. No se hizo nada.',
  'Acting in the background in {app}': 'Actuando en segundo plano en {app}',
  'the focus moved': 'el foco cambió de lugar',
  'the value changed': 'el valor cambió',
  'the selection changed': 'la selección cambió',
  'the state changed': 'el estado cambió',
  'the window changed': 'la ventana cambió',
  'the content changed': 'el contenido cambió',
  'nothing changed': 'nada cambió',
  'the result could not be confirmed': 'no se pudo confirmar el resultado',
  'I pressed the control directly, without the mouse.':
    'Accioné el control directamente, sin el ratón.',
  'I put the focus on the control directly, without the mouse.':
    'Puse el foco en el control directamente, sin el ratón.',
  'I put the text in the field directly, without the keyboard.':
    'Puse el texto en el campo directamente, sin el teclado.',
  'I set the value of the field directly, without the keyboard.':
    'Definí el valor del campo directamente, sin el teclado.',
  'I confirmed on the control directly, without the keyboard.':
    'Confirmé en el control directamente, sin el teclado.',
  'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
    'Envié clics, teclas o desplazamiento solo a esa app, sin tu ratón.',
  'I used the mouse and the keyboard of this Mac.': 'Usé el ratón y el teclado de este Mac.',
  'I pasted into the app.': 'Pegué en la app.',
  'Checked: {seen}.': 'Comprobado: {seen}.',
  'Checked.': 'Comprobado.',
  'Nothing changed after the action.': 'Nada cambió después de la acción.',
  'I could not confirm the result.': 'No pude confirmar el resultado.',
  'Not confirmed: {seen}.': 'Sin confirmar: {seen}.',
  'Check it in the app before going on.': 'Compruébalo en la app antes de seguir.',
  'I did not switch to another source: that choice is yours alone.':
    'No cambié a otro origen: esa elección es solo tuya.',
  'Gemini Decisions has no key': 'Falta la clave de Google',
  'Google refused the Gemini key': 'Google rechazó la clave de Gemini',
  'Gemini Decisions is not responding': 'Google Gemini no responde',
  'Gemini Decisions could not decide': 'Google Gemini no pudo decidir',
  'OpenAI Decisions has no key': 'Falta la clave de OpenAI',
  'OpenAI refused the key': 'OpenAI rechazó la clave',
  'OpenAI Decisions is not responding': 'OpenAI no responde',
  'OpenAI Decisions could not decide': 'OpenAI no pudo decidir',
  'Add a key in Settings, or choose another source there.':
    'Añade una clave en Configuración o elige allí otro origen.',
  'Check the key in Settings.': 'Comprueba la clave en Configuración.',
  'The answer did not come in a form I can trust, so I did not use it.':
    'La respuesta no llegó de una forma en la que pueda confiar, así que no la usé.',
}

export const PANEL_LOCALES: Record<
  Exclude<Locale, 'en' | 'pt-BR'>,
  Record<keyof typeof ES, string>
> = {
  es: ES,
  'es-AR': {
    'Ready to help': 'Listo para ayudar',
    'Looking at the screen': 'Mirando la pantalla',
    'Finding what you asked for.': 'Buscando lo que pediste.',
    'Showing where to click': 'Mostrando dónde hacer clic',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · el próximo paso es “{target}”. Lo hacés vos.',
    'Acting in {app}': 'Actuando en {app}',
    'Getting ready: {action}.': 'Preparando: {action}.',
    'Doing now: {action}.': 'Haciendo ahora: {action}.',
    'Checking the result: {action}.': 'Revisando el resultado: {action}.',
    'Waiting for your approval': 'Esperando tu aprobación',
    'Nothing happens without your yes.': 'No pasa nada sin tu sí.',
    'Nothing has left this Mac yet.': 'Todavía no salió nada de esta Mac.',
    'Session ended': 'Sesión terminada',
    'Nothing else will be done.': 'No se va a hacer nada más.',
    'You paused.': 'Lo pausaste.',
    'You took over.': 'Tomaste el control.',
    'You moved the mouse.': 'Moviste el mouse.',
    'You used the keyboard.': 'Usaste el teclado.',
    'You started pointing.': 'Empezaste a señalar.',
    'You finished pointing. I did not pick up where I left off.':
      'Terminaste de señalar. No seguí desde donde había quedado.',
    'You pressed Esc.': 'Apretaste Esc.',
    'Declined. Nothing was done.': 'Rechazado. No se hizo nada.',
    'Password field in focus': 'Campo de contraseña activo',
    'I do not look or type here.': 'Acá no miro ni escribo.',
    'Waiting for the Mac to be ready.': 'Esperando a que la Mac esté lista.',
    'Leave the password field to resume.': 'Salí del campo de contraseña para reanudar.',
    'I lost the safety signal': 'Perdí la señal de seguridad',
    'Without it I cannot tell when you take over, so I stopped.':
      'Sin ella no sé cuándo tomás el control, así que paré.',
    'Resume comes back when the signal does.': 'Reanudar vuelve cuando vuelva la señal.',
    'I lost the connection to the Mac': 'Perdí la conexión con la Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Paré por seguridad. Si había algo en curso, revisalo en la app.',
    'Resume comes back when the connection does.': 'Reanudar vuelve cuando vuelva la conexión.',
    'This Mac is already in use': 'Esta Mac ya está en uso',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Otra conversación está usando Skyberga en esta Mac. No le saco el turno a nadie.',
    'You are using the Mac': 'Estás usando la Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Espero a que termines. Volvé a pedirlo cuando quieras.',
    'I do not act in this app': 'No actúo en esta app',
    'This app is protected. Here I do not read the screen, point or act.':
      'Esta app está protegida. Acá no leo la pantalla, no señalo ni actúo.',
    'I captured nothing. You can still ask with text.':
      'No capturé nada. Igual podés preguntar por texto.',
    'Your own key is not responding': 'Tu clave propia no responde',
    'The key is missing.': 'Falta la clave.',
    'TypeSafe refused the key.': 'TypeSafe rechazó la clave.',
    'TypeSafe did not answer.': 'TypeSafe no respondió.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'No cambié a Mexerica Cloud: esa elección es solo tuya.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud no responde',
    'I did not use your own key: that choice is yours alone.':
      'No usé tu clave propia: esa elección es solo tuya.',
    'I carry on without Jev and stop when in doubt.': 'Sigo sin esa ayuda y paro si tengo dudas.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Para elegir entre botones parecidos necesito enviar los nombres de los botones de la pantalla. Sin eso, decido solo con lo que resuelve esta Mac.',
    'The approval expired': 'La aprobación venció',
    'The approval is no longer valid': 'La aprobación ya no es válida',
    'I could not go on': 'No pude seguir',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'En este paso la ventana no estaba como esperaba, así que me detuve ahí. Revisalo en la app antes de pedirlo de nuevo.',
    'Action cancelled': 'Acción cancelada',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Paré antes de terminar. Revisá en la app si algo quedó a medias.',
    'I could not act': 'No pude actuar',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Falló el control de la Mac. Revisá en la app si algo quedó a medias.',
    'I could not confirm': 'No pude confirmarlo',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Actué, pero no pude confirmar el resultado. Revisalo en la app antes de seguir.',
    'That request is no longer valid': 'Ese pedido ya no es válido',
    'The session changed while the request was on its way. Nothing was done.':
      'La sesión cambió mientras llegaba el pedido. No se hizo nada.',
    '1 shown': '1 mostrado',
    '{n} shown': '{n} mostrados',
    '1 done': '1 hecho',
    '{n} done': '{n} hechos',
    '1 approved': '1 aprobado',
    '{n} approved': '{n} aprobados',
    '1 cancelled': '1 cancelado',
    '{n} cancelled': '{n} cancelados',
    'What happened in this session': 'Qué pasó en esta sesión',
    '1 action may have been left half done. Check it in the app.':
      '1 acción pudo quedar a medias. Revisala en la app.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} acciones pudieron quedar a medias. Revisalas en la app.',
    'Jev source: {source}, not responding': 'Decisiones rápidas: {source}, sin respuesta',
    'Hold to talk': 'Mantené apretado para hablar',
    'Turn voice on in Settings › Voice': 'Activá la voz en Configuración › Voz',
    'Turn it on in Settings › Skyberga': 'Activalo en Configuración › Skyberga',
    Send: 'Enviar',
    'Ask or tell Skyberga what to do': 'Pedile o decile a Skyberga qué hacer',
    'Message to Skyberga': 'Mensaje para Skyberga',
    'Crop expired': 'Recorte vencido',
    'Crop · {target}': 'Recorte · {target}',
    'Crop of the screen': 'Recorte de la pantalla',
    Review: 'Revisar',
    'Remove the crop': 'Sacar el recorte',
    'Pending: review it before sending.': 'Pendiente: revisalo antes de enviar.',
    'Protected · nothing here is captured': 'Protegido · acá no se captura nada',
    Protected: 'Protegido',
    'Pinned targets': 'Objetivos fijados',
    '{n} of {max}': '{n} de {max}',
    '{n} of {max} targets pinned': '{n} de {max} objetivos fijados',
    'Remove target {n}: {label}, in {app}': 'Sacar el objetivo {n}: {label}, en {app}',
    'Clear the pinned targets': 'Borrar los objetivos fijados',
    Clear: 'Borrar',
    'Crop of target {n}': 'Recorte del objetivo {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Ese es el límite de {max} objetivos. Sacá uno para fijar otro.',
    'Dragging an area · {w} × {h} pt': 'Arrastrando un área · {w} × {h} pt',
    'That target was already gone.': 'Ese objetivo ya no estaba fijado.',
    'I could not change the pinned targets. Nothing was changed.':
      'No pude cambiar los objetivos fijados. No se cambió nada.',
    'Answer from Skyberga': 'Respuesta de Skyberga',
    'About what you pointed at.': 'Sobre lo que señalaste.',
    Copy: 'Copiar',
    Copied: 'Copiado',
    'Paste into the app': 'Pegar en la app',
    Pasted: 'Pegado',
    'Open in the conversation': 'Abrir en la conversación',
    'I do not paste here: this app is protected.': 'No pego acá: esta app está protegida.',
    'I do not paste: the window changed since your question.':
      'No pego: la ventana cambió desde tu pregunta.',
    'I do not paste: a password field is in focus.': 'No pego: hay un campo de contraseña activo.',
    'I do not paste: the place it was meant for is gone.':
      'No pego: el lugar de destino ya no está.',
    'I do not paste: pasting is not allowed in this place.':
      'No pego: no se permite pegar en este lugar.',
    'Nothing was pasted.': 'No se pegó nada.',
    'This is no longer the current answer. Nothing was done.':
      'Esta ya no es la respuesta actual. No se hizo nada.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica no permite esto acá. No se hizo nada.',
    'I could not reach Mexerica. Nothing was done.':
      'No pude comunicarme con Mexerica. No se hizo nada.',
    'Acting in the background in {app}': 'Actuando en segundo plano en {app}',
    'the focus moved': 'el foco cambió de lugar',
    'the value changed': 'el valor cambió',
    'the selection changed': 'la selección cambió',
    'the state changed': 'el estado cambió',
    'the window changed': 'la ventana cambió',
    'the content changed': 'el contenido cambió',
    'nothing changed': 'nada cambió',
    'the result could not be confirmed': 'no se pudo confirmar el resultado',
    'I pressed the control directly, without the mouse.':
      'Accioné el control directamente, sin el mouse.',
    'I put the focus on the control directly, without the mouse.':
      'Puse el foco en el control directamente, sin el mouse.',
    'I put the text in the field directly, without the keyboard.':
      'Puse el texto en el campo directamente, sin el teclado.',
    'I set the value of the field directly, without the keyboard.':
      'Definí el valor del campo directamente, sin el teclado.',
    'I confirmed on the control directly, without the keyboard.':
      'Confirmé en el control directamente, sin el teclado.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Mandé clics, teclas o desplazamiento solo a esa app, sin tu mouse.',
    'I used the mouse and the keyboard of this Mac.': 'Usé el mouse y el teclado de esta Mac.',
    'I pasted into the app.': 'Pegué en la app.',
    'Checked: {seen}.': 'Revisado: {seen}.',
    'Checked.': 'Revisado.',
    'Nothing changed after the action.': 'Nada cambió después de la acción.',
    'I could not confirm the result.': 'No pude confirmar el resultado.',
    'Not confirmed: {seen}.': 'Sin confirmar: {seen}.',
    'Check it in the app before going on.': 'Revisalo en la app antes de seguir.',
    'I did not switch to another source: that choice is yours alone.':
      'No cambié a otro origen: esa elección es solo tuya.',
    'Gemini Decisions has no key': 'Falta la clave de Google',
    'Google refused the Gemini key': 'Google rechazó la clave de Gemini',
    'Gemini Decisions is not responding': 'Google Gemini no responde',
    'Gemini Decisions could not decide': 'Google Gemini no pudo decidir',
    'OpenAI Decisions has no key': 'Falta la clave de OpenAI',
    'OpenAI refused the key': 'OpenAI rechazó la clave',
    'OpenAI Decisions is not responding': 'OpenAI no responde',
    'OpenAI Decisions could not decide': 'OpenAI no pudo decidir',
    'Add a key in Settings, or choose another source there.':
      'Agregá una clave en Configuración o elegí otro origen ahí.',
    'Check the key in Settings.': 'Revisá la clave en Configuración.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'La respuesta no llegó de una forma en la que pueda confiar, así que no la usé.',
  },
  'pt-PT': {
    'Ready to help': 'Pronto para ajudar',
    'Looking at the screen': 'A olhar para o ecrã',
    'Finding what you asked for.': 'A procurar o que pediu.',
    'Showing where to click': 'A mostrar onde clicar',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · o próximo passo é “{target}”. Quem o faz é você.',
    'Acting in {app}': 'A agir em {app}',
    'Getting ready: {action}.': 'A preparar: {action}.',
    'Doing now: {action}.': 'A fazer agora: {action}.',
    'Checking the result: {action}.': 'A confirmar o resultado: {action}.',
    'Waiting for your approval': 'A aguardar a sua aprovação',
    'Nothing happens without your yes.': 'Nada acontece sem o seu sim.',
    'Nothing has left this Mac yet.': 'Ainda nada saiu deste Mac.',
    'Session ended': 'Sessão terminada',
    'Nothing else will be done.': 'Nada mais será feito.',
    'You paused.': 'Colocou em pausa.',
    'You took over.': 'Assumiu o controlo.',
    'You moved the mouse.': 'Mexeu no rato.',
    'You used the keyboard.': 'Usou o teclado.',
    'You started pointing.': 'Começou a apontar.',
    'You finished pointing. I did not pick up where I left off.':
      'Terminou de apontar. Não continuei de onde parei.',
    'You pressed Esc.': 'Premiu Esc.',
    'Declined. Nothing was done.': 'Recusado. Nada foi feito.',
    'Password field in focus': 'Campo de palavra-passe em foco',
    'I do not look or type here.': 'Aqui não olho nem escrevo.',
    'Waiting for the Mac to be ready.': 'A aguardar que o Mac fique pronto.',
    'Leave the password field to resume.': 'Saia do campo de palavra-passe para retomar.',
    'I lost the safety signal': 'Perdi o sinal de segurança',
    'Without it I cannot tell when you take over, so I stopped.':
      'Sem ele não sei quando assume o controlo, por isso parei.',
    'Resume comes back when the signal does.': 'Retomar volta quando o sinal voltar.',
    'I lost the connection to the Mac': 'Perdi a ligação ao Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Parei por segurança. Se algo estava em curso, confirme na app.',
    'Resume comes back when the connection does.': 'Retomar volta quando a ligação voltar.',
    'This Mac is already in use': 'Este Mac já está a ser usado',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Outra conversa está a usar o Skyberga neste Mac. Não tiro a vez a ninguém.',
    'You are using the Mac': 'Está a usar o Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Espero que termine. Peça de novo quando quiser.',
    'I do not act in this app': 'Não ajo nesta app',
    'This app is protected. Here I do not read the screen, point or act.':
      'Esta app está protegida. Aqui não leio o ecrã, não aponto nem ajo.',
    'I captured nothing. You can still ask with text.':
      'Não capturei nada. Ainda pode perguntar por texto.',
    'Your own key is not responding': 'A sua chave própria não responde',
    'The key is missing.': 'Falta a chave.',
    'TypeSafe refused the key.': 'A TypeSafe recusou a chave.',
    'TypeSafe did not answer.': 'A TypeSafe não respondeu.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Não mudei para o Mexerica Cloud: essa escolha é só sua.',
    'Mexerica Cloud is not responding': 'O Mexerica Cloud não responde',
    'I did not use your own key: that choice is yours alone.':
      'Não usei a sua chave própria: essa escolha é só sua.',
    'I carry on without Jev and stop when in doubt.':
      'Continuo sem essa ajuda e paro em caso de dúvida.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Para escolher entre botões parecidos, preciso de enviar os nomes dos botões do ecrã. Sem isso, decido só com o que este Mac resolve.',
    'The approval expired': 'A aprovação expirou',
    'The approval is no longer valid': 'A aprovação já não é válida',
    'I could not go on': 'Não consegui continuar',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'Neste passo a janela não estava como eu esperava, por isso parei aí. Confirme na app antes de pedir de novo.',
    'Action cancelled': 'Ação cancelada',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Parei antes de terminar. Confirme na app se algo ficou a meio.',
    'I could not act': 'Não consegui agir',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'O controlo do Mac falhou. Confirme na app se algo ficou a meio.',
    'I could not confirm': 'Não consegui confirmar',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Agi, mas não consegui confirmar o resultado. Confirme na app antes de continuar.',
    'That request is no longer valid': 'Esse pedido já não é válido',
    'The session changed while the request was on its way. Nothing was done.':
      'A sessão mudou enquanto o pedido ia a caminho. Nada foi feito.',
    '1 shown': '1 mostrado',
    '{n} shown': '{n} mostrados',
    '1 done': '1 feito',
    '{n} done': '{n} feitos',
    '1 approved': '1 aprovado',
    '{n} approved': '{n} aprovados',
    '1 cancelled': '1 cancelado',
    '{n} cancelled': '{n} cancelados',
    'What happened in this session': 'O que aconteceu nesta sessão',
    '1 action may have been left half done. Check it in the app.':
      '1 ação pode ter ficado a meio. Confirme na app.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} ações podem ter ficado a meio. Confirme na app.',
    'Jev source: {source}, not responding': 'Decisões rápidas: {source}, sem resposta',
    'Hold to talk': 'Mantenha premido para falar',
    'Turn voice on in Settings › Voice': 'Ligue a voz em Definições › Voz',
    'Turn it on in Settings › Skyberga': 'Ligue em Definições › Skyberga',
    Send: 'Enviar',
    'Ask or tell Skyberga what to do': 'Peça ou diga ao Skyberga o que fazer',
    'Message to Skyberga': 'Mensagem para o Skyberga',
    'Crop expired': 'Recorte expirado',
    'Crop · {target}': 'Recorte · {target}',
    'Crop of the screen': 'Recorte do ecrã',
    Review: 'Rever',
    'Remove the crop': 'Retirar o recorte',
    'Pending: review it before sending.': 'Pendente: reveja antes de enviar.',
    'Protected · nothing here is captured': 'Protegido · nada daqui é capturado',
    Protected: 'Protegido',
    'Pinned targets': 'Alvos afixados',
    '{n} of {max}': '{n} de {max}',
    '{n} of {max} targets pinned': '{n} de {max} alvos afixados',
    'Remove target {n}: {label}, in {app}': 'Retirar o alvo {n}: {label}, em {app}',
    'Clear the pinned targets': 'Limpar os alvos afixados',
    Clear: 'Limpar',
    'Crop of target {n}': 'Recorte do alvo {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Este é o limite de {max} alvos. Retire um para afixar outro.',
    'Dragging an area · {w} × {h} pt': 'A arrastar uma área · {w} × {h} pt',
    'That target was already gone.': 'Esse alvo já não estava afixado.',
    'I could not change the pinned targets. Nothing was changed.':
      'Não consegui alterar os alvos afixados. Nada foi alterado.',
    'Answer from Skyberga': 'Resposta do Skyberga',
    'About what you pointed at.': 'Sobre o que apontou.',
    Copy: 'Copiar',
    Copied: 'Copiado',
    'Paste into the app': 'Colar na app',
    Pasted: 'Colado',
    'Open in the conversation': 'Abrir na conversa',
    'I do not paste here: this app is protected.': 'Não colo aqui: esta app está protegida.',
    'I do not paste: the window changed since your question.':
      'Não colo: a janela mudou desde a sua pergunta.',
    'I do not paste: a password field is in focus.':
      'Não colo: há um campo de palavra-passe em foco.',
    'I do not paste: the place it was meant for is gone.':
      'Não colo: o lugar de destino já não existe.',
    'I do not paste: pasting is not allowed in this place.':
      'Não colo: não é permitido colar neste lugar.',
    'Nothing was pasted.': 'Nada foi colado.',
    'This is no longer the current answer. Nothing was done.':
      'Esta já não é a resposta atual. Nada foi feito.',
    'Mexerica does not allow this here. Nothing was done.':
      'O Mexerica não permite isto aqui. Nada foi feito.',
    'I could not reach Mexerica. Nothing was done.':
      'Não consegui contactar o Mexerica. Nada foi feito.',
    'Acting in the background in {app}': 'A agir em segundo plano em {app}',
    'the focus moved': 'o foco mudou de lugar',
    'the value changed': 'o valor mudou',
    'the selection changed': 'a seleção mudou',
    'the state changed': 'o estado mudou',
    'the window changed': 'a janela mudou',
    'the content changed': 'o conteúdo mudou',
    'nothing changed': 'nada mudou',
    'the result could not be confirmed': 'não foi possível confirmar o resultado',
    'I pressed the control directly, without the mouse.':
      'Acionei o controlo diretamente, sem o rato.',
    'I put the focus on the control directly, without the mouse.':
      'Pus o foco no controlo diretamente, sem o rato.',
    'I put the text in the field directly, without the keyboard.':
      'Pus o texto no campo diretamente, sem o teclado.',
    'I set the value of the field directly, without the keyboard.':
      'Defini o valor do campo diretamente, sem o teclado.',
    'I confirmed on the control directly, without the keyboard.':
      'Confirmei no controlo diretamente, sem o teclado.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Enviei cliques, teclas ou deslocamento só para essa app, sem o seu rato.',
    'I used the mouse and the keyboard of this Mac.': 'Usei o rato e o teclado deste Mac.',
    'I pasted into the app.': 'Colei na app.',
    'Checked: {seen}.': 'Confirmado: {seen}.',
    'Checked.': 'Confirmado.',
    'Nothing changed after the action.': 'Nada mudou depois da ação.',
    'I could not confirm the result.': 'Não consegui confirmar o resultado.',
    'Not confirmed: {seen}.': 'Sem confirmação: {seen}.',
    'Check it in the app before going on.': 'Confirme na app antes de continuar.',
    'I did not switch to another source: that choice is yours alone.':
      'Não mudei para outra origem: essa escolha é só sua.',
    'Gemini Decisions has no key': 'Falta a chave do Google',
    'Google refused the Gemini key': 'O Google recusou a chave do Gemini',
    'Gemini Decisions is not responding': 'O Google Gemini não está a responder',
    'Gemini Decisions could not decide': 'O Google Gemini não conseguiu decidir',
    'OpenAI Decisions has no key': 'Falta a chave da OpenAI',
    'OpenAI refused the key': 'A OpenAI recusou a chave',
    'OpenAI Decisions is not responding': 'A OpenAI não está a responder',
    'OpenAI Decisions could not decide': 'A OpenAI não conseguiu decidir',
    'Add a key in Settings, or choose another source there.':
      'Adicione uma chave em Definições, ou escolha lá outra origem.',
    'Check the key in Settings.': 'Confirme a chave em Definições.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'A resposta não veio de uma forma em que eu possa confiar, por isso não a usei.',
  },
  fr: {
    'Ready to help': 'Prêt à aider',
    'Looking at the screen': 'Regarde l’écran',
    'Finding what you asked for.': 'Recherche de ce que vous avez demandé.',
    'Showing where to click': 'Montre où cliquer',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · la prochaine étape est « {target} ». C’est vous qui la faites.',
    'Acting in {app}': 'Agit dans {app}',
    'Getting ready: {action}.': 'Préparation : {action}.',
    'Doing now: {action}.': 'En cours : {action}.',
    'Checking the result: {action}.': 'Vérification du résultat : {action}.',
    'Waiting for your approval': 'En attente de votre accord',
    'Nothing happens without your yes.': 'Rien ne se passe sans votre accord.',
    'Nothing has left this Mac yet.': 'Rien n’a encore quitté ce Mac.',
    'Session ended': 'Session terminée',
    'Nothing else will be done.': 'Rien d’autre ne sera fait.',
    'You paused.': 'Vous avez mis en pause.',
    'You took over.': 'Vous avez repris la main.',
    'You moved the mouse.': 'Vous avez bougé la souris.',
    'You used the keyboard.': 'Vous avez utilisé le clavier.',
    'You started pointing.': 'Vous avez commencé à pointer.',
    'You finished pointing. I did not pick up where I left off.':
      'Vous avez fini de pointer. Je n’ai pas repris là où j’en étais.',
    'You pressed Esc.': 'Vous avez appuyé sur Échap.',
    'Declined. Nothing was done.': 'Refusé. Rien n’a été fait.',
    'Password field in focus': 'Champ de mot de passe actif',
    'I do not look or type here.': 'Ici, je ne regarde pas et je n’écris pas.',
    'Waiting for the Mac to be ready.': 'En attente que le Mac soit prêt.',
    'Leave the password field to resume.': 'Quittez le champ de mot de passe pour reprendre.',
    'I lost the safety signal': 'J’ai perdu le signal de sécurité',
    'Without it I cannot tell when you take over, so I stopped.':
      'Sans lui, je ne sais pas quand vous reprenez la main, donc je me suis arrêté.',
    'Resume comes back when the signal does.': 'Reprendre reviendra avec le signal.',
    'I lost the connection to the Mac': 'J’ai perdu la connexion au Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Je me suis arrêté par sécurité. Si quelque chose était en cours, vérifiez dans l’app.',
    'Resume comes back when the connection does.': 'Reprendre reviendra avec la connexion.',
    'This Mac is already in use': 'Ce Mac est déjà utilisé',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Une autre conversation utilise Skyberga sur ce Mac. Je ne prends le tour de personne.',
    'You are using the Mac': 'Vous utilisez le Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'J’attends que vous ayez fini. Redemandez quand vous voulez.',
    'I do not act in this app': 'Je n’agis pas dans cette app',
    'This app is protected. Here I do not read the screen, point or act.':
      'Cette app est protégée. Ici, je ne lis pas l’écran, je ne pointe pas et je n’agis pas.',
    'I captured nothing. You can still ask with text.':
      'Je n’ai rien capturé. Vous pouvez toujours poser votre question par écrit.',
    'Your own key is not responding': 'Votre propre clé ne répond pas',
    'The key is missing.': 'La clé manque.',
    'TypeSafe refused the key.': 'TypeSafe a refusé la clé.',
    'TypeSafe did not answer.': 'TypeSafe n’a pas répondu.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Je ne suis pas passé à Mexerica Cloud : ce choix n’appartient qu’à vous.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud ne répond pas',
    'I did not use your own key: that choice is yours alone.':
      'Je n’ai pas utilisé votre propre clé : ce choix n’appartient qu’à vous.',
    'I carry on without Jev and stop when in doubt.':
      'Je continue sans cette aide et je m’arrête en cas de doute.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Pour choisir entre des boutons semblables, je dois envoyer les noms des boutons de l’écran. Sinon, je décide seulement avec ce que ce Mac sait résoudre.',
    'The approval expired': 'L’accord a expiré',
    'The approval is no longer valid': 'L’accord n’est plus valable',
    'I could not go on': 'Je n’ai pas pu continuer',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'À cette étape, la fenêtre n’était pas comme je l’attendais, je me suis donc arrêté là. Vérifiez dans l’app avant de redemander.',
    'Action cancelled': 'Action annulée',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Je me suis arrêté avant la fin. Vérifiez dans l’app si quelque chose est resté à moitié fait.',
    'I could not act': 'Je n’ai pas pu agir',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Le contrôle du Mac a échoué. Vérifiez dans l’app si quelque chose est resté à moitié fait.',
    'I could not confirm': 'Je n’ai pas pu confirmer',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'J’ai agi, mais je n’ai pas pu confirmer le résultat. Vérifiez dans l’app avant de continuer.',
    'That request is no longer valid': 'Cette demande n’est plus valable',
    'The session changed while the request was on its way. Nothing was done.':
      'La session a changé pendant l’envoi de la demande. Rien n’a été fait.',
    '1 shown': '1 montré',
    '{n} shown': '{n} montrés',
    '1 done': '1 fait',
    '{n} done': '{n} faits',
    '1 approved': '1 approuvé',
    '{n} approved': '{n} approuvés',
    '1 cancelled': '1 annulé',
    '{n} cancelled': '{n} annulés',
    'What happened in this session': 'Ce qui s’est passé pendant cette session',
    '1 action may have been left half done. Check it in the app.':
      '1 action est peut-être restée à moitié faite. Vérifiez-la dans l’app.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} actions sont peut-être restées à moitié faites. Vérifiez-les dans l’app.',
    'Jev source: {source}, not responding': 'Décisions rapides : {source}, pas de réponse',
    'Hold to talk': 'Maintenez pour parler',
    'Turn voice on in Settings › Voice': 'Activez la voix dans Paramètres › Voix',
    'Turn it on in Settings › Skyberga': 'Activez-le dans Paramètres › Skyberga',
    Send: 'Envoyer',
    'Ask or tell Skyberga what to do': 'Demandez ou dites à Skyberga quoi faire',
    'Message to Skyberga': 'Message à Skyberga',
    'Crop expired': 'Extrait expiré',
    'Crop · {target}': 'Extrait · {target}',
    'Crop of the screen': 'Extrait de l’écran',
    Review: 'Vérifier',
    'Remove the crop': 'Retirer l’extrait',
    'Pending: review it before sending.': 'En attente : vérifiez-le avant l’envoi.',
    'Protected · nothing here is captured': 'Protégé · rien n’est capturé ici',
    Protected: 'Protégé',
    'Pinned targets': 'Cibles épinglées',
    '{n} of {max}': '{n} sur {max}',
    '{n} of {max} targets pinned': '{n} cibles épinglées sur {max}',
    'Remove target {n}: {label}, in {app}': 'Retirer la cible {n} : {label}, dans {app}',
    'Clear the pinned targets': 'Effacer les cibles épinglées',
    Clear: 'Effacer',
    'Crop of target {n}': 'Extrait de la cible {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'La limite est de {max} cibles. Retirez-en une pour en épingler une autre.',
    'Dragging an area · {w} × {h} pt': 'Sélection d’une zone · {w} × {h} pt',
    'That target was already gone.': 'Cette cible n’était déjà plus épinglée.',
    'I could not change the pinned targets. Nothing was changed.':
      'Je n’ai pas pu modifier les cibles épinglées. Rien n’a changé.',
    'Answer from Skyberga': 'Réponse de Skyberga',
    'About what you pointed at.': 'À propos de ce que vous avez montré.',
    Copy: 'Copier',
    Copied: 'Copié',
    'Paste into the app': 'Coller dans l’app',
    Pasted: 'Collé',
    'Open in the conversation': 'Ouvrir dans la conversation',
    'I do not paste here: this app is protected.': 'Je ne colle pas ici : cette app est protégée.',
    'I do not paste: the window changed since your question.':
      'Je ne colle pas : la fenêtre a changé depuis votre question.',
    'I do not paste: a password field is in focus.':
      'Je ne colle pas : un champ de mot de passe est actif.',
    'I do not paste: the place it was meant for is gone.':
      'Je ne colle pas : l’emplacement prévu n’existe plus.',
    'I do not paste: pasting is not allowed in this place.':
      'Je ne colle pas : le collage n’est pas autorisé à cet endroit.',
    'Nothing was pasted.': 'Rien n’a été collé.',
    'This is no longer the current answer. Nothing was done.':
      'Ce n’est plus la réponse actuelle. Rien n’a été fait.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica ne le permet pas ici. Rien n’a été fait.',
    'I could not reach Mexerica. Nothing was done.':
      'Je n’ai pas pu joindre Mexerica. Rien n’a été fait.',
    'Acting in the background in {app}': 'Agit en arrière-plan dans {app}',
    'the focus moved': 'le focus a changé de place',
    'the value changed': 'la valeur a changé',
    'the selection changed': 'la sélection a changé',
    'the state changed': 'l’état a changé',
    'the window changed': 'la fenêtre a changé',
    'the content changed': 'le contenu a changé',
    'nothing changed': 'rien n’a changé',
    'the result could not be confirmed': 'le résultat n’a pas pu être confirmé',
    'I pressed the control directly, without the mouse.':
      'J’ai actionné la commande directement, sans la souris.',
    'I put the focus on the control directly, without the mouse.':
      'J’ai placé le focus sur la commande directement, sans la souris.',
    'I put the text in the field directly, without the keyboard.':
      'J’ai mis le texte dans le champ directement, sans le clavier.',
    'I set the value of the field directly, without the keyboard.':
      'J’ai défini la valeur du champ directement, sans le clavier.',
    'I confirmed on the control directly, without the keyboard.':
      'J’ai confirmé sur la commande directement, sans le clavier.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'J’ai envoyé clics, touches ou défilement à cette app seulement, sans votre souris.',
    'I used the mouse and the keyboard of this Mac.':
      'J’ai utilisé la souris et le clavier de ce Mac.',
    'I pasted into the app.': 'J’ai collé dans l’app.',
    'Checked: {seen}.': 'Vérifié : {seen}.',
    'Checked.': 'Vérifié.',
    'Nothing changed after the action.': 'Rien n’a changé après l’action.',
    'I could not confirm the result.': 'Je n’ai pas pu confirmer le résultat.',
    'Not confirmed: {seen}.': 'Non confirmé : {seen}.',
    'Check it in the app before going on.': 'Vérifiez dans l’app avant de continuer.',
    'I did not switch to another source: that choice is yours alone.':
      'Je ne suis pas passé à une autre source : ce choix n’appartient qu’à vous.',
    'Gemini Decisions has no key': 'La clé Google manque',
    'Google refused the Gemini key': 'Google a refusé la clé Gemini',
    'Gemini Decisions is not responding': 'Google Gemini ne répond pas',
    'Gemini Decisions could not decide': 'Google Gemini n’a pas pu décider',
    'OpenAI Decisions has no key': 'La clé OpenAI manque',
    'OpenAI refused the key': 'OpenAI a refusé la clé',
    'OpenAI Decisions is not responding': 'OpenAI ne répond pas',
    'OpenAI Decisions could not decide': 'OpenAI n’a pas pu décider',
    'Add a key in Settings, or choose another source there.':
      'Ajoutez une clé dans Paramètres, ou choisissez-y une autre source.',
    'Check the key in Settings.': 'Vérifiez la clé dans Paramètres.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'La réponse n’est pas arrivée sous une forme fiable, donc je ne l’ai pas utilisée.',
  },
  it: {
    'Ready to help': 'Pronto ad aiutare',
    'Looking at the screen': 'Guarda lo schermo',
    'Finding what you asked for.': 'Cerca ciò che hai chiesto.',
    'Showing where to click': 'Mostra dove fare clic',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · il prossimo passo è “{target}”. Lo fai tu.',
    'Acting in {app}': 'Agisce in {app}',
    'Getting ready: {action}.': 'Preparazione: {action}.',
    'Doing now: {action}.': 'In corso: {action}.',
    'Checking the result: {action}.': 'Controllo del risultato: {action}.',
    'Waiting for your approval': 'In attesa della tua approvazione',
    'Nothing happens without your yes.': 'Non succede nulla senza il tuo sì.',
    'Nothing has left this Mac yet.': 'Nulla ha ancora lasciato questo Mac.',
    'Session ended': 'Sessione terminata',
    'Nothing else will be done.': 'Non verrà fatto altro.',
    'You paused.': 'Hai messo in pausa.',
    'You took over.': 'Hai preso il controllo.',
    'You moved the mouse.': 'Hai mosso il mouse.',
    'You used the keyboard.': 'Hai usato la tastiera.',
    'You started pointing.': 'Hai iniziato a indicare.',
    'You finished pointing. I did not pick up where I left off.':
      'Hai finito di indicare. Non ho ripreso da dove ero rimasto.',
    'You pressed Esc.': 'Hai premuto Esc.',
    'Declined. Nothing was done.': 'Rifiutato. Non è stato fatto nulla.',
    'Password field in focus': 'Campo password attivo',
    'I do not look or type here.': 'Qui non guardo e non scrivo.',
    'Waiting for the Mac to be ready.': 'In attesa che il Mac sia pronto.',
    'Leave the password field to resume.': 'Esci dal campo password per riprendere.',
    'I lost the safety signal': 'Ho perso il segnale di sicurezza',
    'Without it I cannot tell when you take over, so I stopped.':
      'Senza, non so quando prendi il controllo, quindi mi sono fermato.',
    'Resume comes back when the signal does.': 'Riprendi torna quando torna il segnale.',
    'I lost the connection to the Mac': 'Ho perso la connessione al Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Mi sono fermato per sicurezza. Se c’era qualcosa in corso, controlla nell’app.',
    'Resume comes back when the connection does.': 'Riprendi torna quando torna la connessione.',
    'This Mac is already in use': 'Questo Mac è già in uso',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Un’altra conversazione sta usando Skyberga su questo Mac. Non tolgo il turno a nessuno.',
    'You are using the Mac': 'Stai usando il Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Aspetto che tu finisca. Chiedi di nuovo quando vuoi.',
    'I do not act in this app': 'Non agisco in questa app',
    'This app is protected. Here I do not read the screen, point or act.':
      'Questa app è protetta. Qui non leggo lo schermo, non indico e non agisco.',
    'I captured nothing. You can still ask with text.':
      'Non ho catturato nulla. Puoi comunque chiedere per iscritto.',
    'Your own key is not responding': 'La tua chiave non risponde',
    'The key is missing.': 'Manca la chiave.',
    'TypeSafe refused the key.': 'TypeSafe ha rifiutato la chiave.',
    'TypeSafe did not answer.': 'TypeSafe non ha risposto.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Non sono passato a Mexerica Cloud: la scelta è solo tua.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud non risponde',
    'I did not use your own key: that choice is yours alone.':
      'Non ho usato la tua chiave: la scelta è solo tua.',
    'I carry on without Jev and stop when in doubt.':
      'Continuo senza questo aiuto e mi fermo in caso di dubbio.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Per scegliere tra pulsanti simili devo inviare i nomi dei pulsanti sullo schermo. Senza, decido solo con ciò che risolve questo Mac.',
    'The approval expired': 'L’approvazione è scaduta',
    'The approval is no longer valid': 'L’approvazione non è più valida',
    'I could not go on': 'Non sono riuscito a continuare',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'In questo passaggio la finestra non era come mi aspettavo, quindi mi sono fermato lì. Controlla nell’app prima di chiedere di nuovo.',
    'Action cancelled': 'Azione annullata',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Mi sono fermato prima di finire. Controlla nell’app se qualcosa è rimasto a metà.',
    'I could not act': 'Non sono riuscito ad agire',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Il controllo del Mac non è riuscito. Controlla nell’app se qualcosa è rimasto a metà.',
    'I could not confirm': 'Non sono riuscito a confermare',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Ho agito, ma non sono riuscito a confermare il risultato. Controlla nell’app prima di continuare.',
    'That request is no longer valid': 'Quella richiesta non è più valida',
    'The session changed while the request was on its way. Nothing was done.':
      'La sessione è cambiata mentre arrivava la richiesta. Non è stato fatto nulla.',
    '1 shown': '1 mostrato',
    '{n} shown': '{n} mostrati',
    '1 done': '1 fatto',
    '{n} done': '{n} fatti',
    '1 approved': '1 approvato',
    '{n} approved': '{n} approvati',
    '1 cancelled': '1 annullato',
    '{n} cancelled': '{n} annullati',
    'What happened in this session': 'Cosa è successo in questa sessione',
    '1 action may have been left half done. Check it in the app.':
      '1 azione potrebbe essere rimasta a metà. Controllala nell’app.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} azioni potrebbero essere rimaste a metà. Controllale nell’app.',
    'Jev source: {source}, not responding': 'Decisioni rapide: {source}, nessuna risposta',
    'Hold to talk': 'Tieni premuto per parlare',
    'Turn voice on in Settings › Voice': 'Attiva la voce in Impostazioni › Voce',
    'Turn it on in Settings › Skyberga': 'Attivalo in Impostazioni › Skyberga',
    Send: 'Invia',
    'Ask or tell Skyberga what to do': 'Chiedi o di’ a Skyberga cosa fare',
    'Message to Skyberga': 'Messaggio per Skyberga',
    'Crop expired': 'Ritaglio scaduto',
    'Crop · {target}': 'Ritaglio · {target}',
    'Crop of the screen': 'Ritaglio dello schermo',
    Review: 'Controlla',
    'Remove the crop': 'Rimuovi il ritaglio',
    'Pending: review it before sending.': 'In sospeso: controllalo prima di inviare.',
    'Protected · nothing here is captured': 'Protetto · qui non viene catturato nulla',
    Protected: 'Protetto',
    'Pinned targets': 'Elementi fissati',
    '{n} of {max}': '{n} di {max}',
    '{n} of {max} targets pinned': '{n} di {max} elementi fissati',
    'Remove target {n}: {label}, in {app}': 'Rimuovi l’elemento {n}: {label}, in {app}',
    'Clear the pinned targets': 'Cancella gli elementi fissati',
    Clear: 'Cancella',
    'Crop of target {n}': 'Ritaglio dell’elemento {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Il limite è di {max} elementi. Rimuovine uno per fissarne un altro.',
    'Dragging an area · {w} × {h} pt': 'Selezione di un’area · {w} × {h} pt',
    'That target was already gone.': 'Quell’elemento non era più fissato.',
    'I could not change the pinned targets. Nothing was changed.':
      'Non sono riuscito a cambiare gli elementi fissati. Non è cambiato nulla.',
    'Answer from Skyberga': 'Risposta di Skyberga',
    'About what you pointed at.': 'Su ciò che hai indicato.',
    Copy: 'Copia',
    Copied: 'Copiato',
    'Paste into the app': 'Incolla nell’app',
    Pasted: 'Incollato',
    'Open in the conversation': 'Apri nella conversazione',
    'I do not paste here: this app is protected.': 'Non incollo qui: questa app è protetta.',
    'I do not paste: the window changed since your question.':
      'Non incollo: la finestra è cambiata dopo la tua domanda.',
    'I do not paste: a password field is in focus.': 'Non incollo: è attivo un campo password.',
    'I do not paste: the place it was meant for is gone.':
      'Non incollo: il punto di destinazione non c’è più.',
    'I do not paste: pasting is not allowed in this place.':
      'Non incollo: qui non è consentito incollare.',
    'Nothing was pasted.': 'Non è stato incollato nulla.',
    'This is no longer the current answer. Nothing was done.':
      'Questa non è più la risposta attuale. Non è stato fatto nulla.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica qui non lo consente. Non è stato fatto nulla.',
    'I could not reach Mexerica. Nothing was done.':
      'Non sono riuscito a contattare Mexerica. Non è stato fatto nulla.',
    'Acting in the background in {app}': 'Agisce in background in {app}',
    'the focus moved': 'il focus si è spostato',
    'the value changed': 'il valore è cambiato',
    'the selection changed': 'la selezione è cambiata',
    'the state changed': 'lo stato è cambiato',
    'the window changed': 'la finestra è cambiata',
    'the content changed': 'il contenuto è cambiato',
    'nothing changed': 'non è cambiato nulla',
    'the result could not be confirmed': 'non è stato possibile confermare il risultato',
    'I pressed the control directly, without the mouse.':
      'Ho azionato il controllo direttamente, senza il mouse.',
    'I put the focus on the control directly, without the mouse.':
      'Ho messo il focus sul controllo direttamente, senza il mouse.',
    'I put the text in the field directly, without the keyboard.':
      'Ho inserito il testo nel campo direttamente, senza la tastiera.',
    'I set the value of the field directly, without the keyboard.':
      'Ho impostato il valore del campo direttamente, senza la tastiera.',
    'I confirmed on the control directly, without the keyboard.':
      'Ho confermato sul controllo direttamente, senza la tastiera.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Ho inviato clic, tasti o scorrimento solo a quell’app, senza il tuo mouse.',
    'I used the mouse and the keyboard of this Mac.':
      'Ho usato il mouse e la tastiera di questo Mac.',
    'I pasted into the app.': 'Ho incollato nell’app.',
    'Checked: {seen}.': 'Controllato: {seen}.',
    'Checked.': 'Controllato.',
    'Nothing changed after the action.': 'Non è cambiato nulla dopo l’azione.',
    'I could not confirm the result.': 'Non sono riuscito a confermare il risultato.',
    'Not confirmed: {seen}.': 'Non confermato: {seen}.',
    'Check it in the app before going on.': 'Controlla nell’app prima di continuare.',
    'I did not switch to another source: that choice is yours alone.':
      'Non sono passato a un’altra origine: la scelta è solo tua.',
    'Gemini Decisions has no key': 'Manca la chiave di Google',
    'Google refused the Gemini key': 'Google ha rifiutato la chiave Gemini',
    'Gemini Decisions is not responding': 'Google Gemini non risponde',
    'Gemini Decisions could not decide': 'Google Gemini non è riuscito a decidere',
    'OpenAI Decisions has no key': 'Manca la chiave di OpenAI',
    'OpenAI refused the key': 'OpenAI ha rifiutato la chiave',
    'OpenAI Decisions is not responding': 'OpenAI non risponde',
    'OpenAI Decisions could not decide': 'OpenAI non è riuscito a decidere',
    'Add a key in Settings, or choose another source there.':
      'Aggiungi una chiave in Impostazioni o scegli lì un’altra origine.',
    'Check the key in Settings.': 'Controlla la chiave in Impostazioni.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'La risposta non è arrivata in una forma affidabile, quindi non l’ho usata.',
  },
  de: {
    'Ready to help': 'Bereit zu helfen',
    'Looking at the screen': 'Sieht sich den Bildschirm an',
    'Finding what you asked for.': 'Sucht, worum du gebeten hast.',
    'Showing where to click': 'Zeigt, wo du klicken musst',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · der nächste Schritt ist „{target}“. Den machst du.',
    'Acting in {app}': 'Handelt in {app}',
    'Getting ready: {action}.': 'Vorbereitung: {action}.',
    'Doing now: {action}.': 'Läuft gerade: {action}.',
    'Checking the result: {action}.': 'Ergebnis wird geprüft: {action}.',
    'Waiting for your approval': 'Wartet auf deine Zustimmung',
    'Nothing happens without your yes.': 'Ohne dein Ja passiert nichts.',
    'Nothing has left this Mac yet.': 'Noch hat nichts diesen Mac verlassen.',
    'Session ended': 'Sitzung beendet',
    'Nothing else will be done.': 'Es wird nichts weiter getan.',
    'You paused.': 'Du hast pausiert.',
    'You took over.': 'Du hast übernommen.',
    'You moved the mouse.': 'Du hast die Maus bewegt.',
    'You used the keyboard.': 'Du hast die Tastatur benutzt.',
    'You started pointing.': 'Du hast angefangen zu zeigen.',
    'You finished pointing. I did not pick up where I left off.':
      'Du bist mit dem Zeigen fertig. Ich habe nicht dort weitergemacht, wo ich war.',
    'You pressed Esc.': 'Du hast Esc gedrückt.',
    'Declined. Nothing was done.': 'Abgelehnt. Es wurde nichts getan.',
    'Password field in focus': 'Passwortfeld aktiv',
    'I do not look or type here.': 'Hier schaue ich nicht hin und tippe nicht.',
    'Waiting for the Mac to be ready.': 'Wartet, bis der Mac bereit ist.',
    'Leave the password field to resume.': 'Verlasse das Passwortfeld, um fortzusetzen.',
    'I lost the safety signal': 'Ich habe das Sicherheitssignal verloren',
    'Without it I cannot tell when you take over, so I stopped.':
      'Ohne es weiß ich nicht, wann du übernimmst, also habe ich angehalten.',
    'Resume comes back when the signal does.':
      'Fortsetzen ist wieder da, sobald das Signal zurück ist.',
    'I lost the connection to the Mac': 'Ich habe die Verbindung zum Mac verloren',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Ich habe sicherheitshalber angehalten. Falls gerade etwas lief, prüfe es in der App.',
    'Resume comes back when the connection does.':
      'Fortsetzen ist wieder da, sobald die Verbindung zurück ist.',
    'This Mac is already in use': 'Dieser Mac wird schon benutzt',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Eine andere Unterhaltung nutzt Skyberga auf diesem Mac. Ich dränge mich nicht vor.',
    'You are using the Mac': 'Du benutzt gerade den Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Ich warte, bis du fertig bist. Frag einfach noch einmal, wann du willst.',
    'I do not act in this app': 'In dieser App handle ich nicht',
    'This app is protected. Here I do not read the screen, point or act.':
      'Diese App ist geschützt. Hier lese ich den Bildschirm nicht, zeige nicht und handle nicht.',
    'I captured nothing. You can still ask with text.':
      'Ich habe nichts aufgenommen. Du kannst trotzdem per Text fragen.',
    'Your own key is not responding': 'Dein eigener Schlüssel antwortet nicht',
    'The key is missing.': 'Der Schlüssel fehlt.',
    'TypeSafe refused the key.': 'TypeSafe hat den Schlüssel abgelehnt.',
    'TypeSafe did not answer.': 'TypeSafe hat nicht geantwortet.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Ich habe nicht zu Mexerica Cloud gewechselt: Das entscheidest nur du.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud antwortet nicht',
    'I did not use your own key: that choice is yours alone.':
      'Ich habe deinen eigenen Schlüssel nicht benutzt: Das entscheidest nur du.',
    'I carry on without Jev and stop when in doubt.':
      'Ich mache ohne diese Hilfe weiter und halte im Zweifel an.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Um zwischen ähnlichen Schaltflächen zu wählen, muss ich die Namen der Schaltflächen auf dem Bildschirm senden. Sonst entscheide ich nur mit dem, was dieser Mac selbst erkennt.',
    'The approval expired': 'Die Zustimmung ist abgelaufen',
    'The approval is no longer valid': 'Die Zustimmung gilt nicht mehr',
    'I could not go on': 'Ich konnte nicht weitermachen',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'Bei diesem Schritt war das Fenster nicht so, wie ich es erwartet hatte, deshalb habe ich dort aufgehört. Prüfe es in der App, bevor du erneut fragst.',
    'Action cancelled': 'Aktion abgebrochen',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Ich habe vor dem Ende angehalten. Prüfe in der App, ob etwas halb fertig geblieben ist.',
    'I could not act': 'Ich konnte nicht handeln',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Die Steuerung des Mac ist fehlgeschlagen. Prüfe in der App, ob etwas halb fertig geblieben ist.',
    'I could not confirm': 'Ich konnte es nicht bestätigen',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Ich habe gehandelt, konnte das Ergebnis aber nicht bestätigen. Prüfe es in der App, bevor du weitermachst.',
    'That request is no longer valid': 'Diese Anfrage gilt nicht mehr',
    'The session changed while the request was on its way. Nothing was done.':
      'Die Sitzung hat sich geändert, während die Anfrage unterwegs war. Es wurde nichts getan.',
    '1 shown': '1 gezeigt',
    '{n} shown': '{n} gezeigt',
    '1 done': '1 erledigt',
    '{n} done': '{n} erledigt',
    '1 approved': '1 erlaubt',
    '{n} approved': '{n} erlaubt',
    '1 cancelled': '1 abgebrochen',
    '{n} cancelled': '{n} abgebrochen',
    'What happened in this session': 'Was in dieser Sitzung passiert ist',
    '1 action may have been left half done. Check it in the app.':
      '1 Aktion ist vielleicht halb fertig geblieben. Prüfe sie in der App.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} Aktionen sind vielleicht halb fertig geblieben. Prüfe sie in der App.',
    'Jev source: {source}, not responding': 'Schnellentscheidungen: {source}, keine Antwort',
    'Hold to talk': 'Zum Sprechen gedrückt halten',
    'Turn voice on in Settings › Voice': 'Schalte die Stimme unter Einstellungen › Stimme ein',
    'Turn it on in Settings › Skyberga': 'Schalte es unter Einstellungen › Skyberga ein',
    Send: 'Senden',
    'Ask or tell Skyberga what to do': 'Frag Skyberga oder sag, was zu tun ist',
    'Message to Skyberga': 'Nachricht an Skyberga',
    'Crop expired': 'Ausschnitt abgelaufen',
    'Crop · {target}': 'Ausschnitt · {target}',
    'Crop of the screen': 'Ausschnitt des Bildschirms',
    Review: 'Prüfen',
    'Remove the crop': 'Ausschnitt entfernen',
    'Pending: review it before sending.': 'Ausstehend: vor dem Senden prüfen.',
    'Protected · nothing here is captured': 'Geschützt · hier wird nichts aufgenommen',
    Protected: 'Geschützt',
    'Pinned targets': 'Angeheftete Ziele',
    '{n} of {max}': '{n} von {max}',
    '{n} of {max} targets pinned': '{n} von {max} Zielen angeheftet',
    'Remove target {n}: {label}, in {app}': 'Ziel {n} entfernen: {label}, in {app}',
    'Clear the pinned targets': 'Angeheftete Ziele löschen',
    Clear: 'Löschen',
    'Crop of target {n}': 'Ausschnitt von Ziel {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Mehr als {max} Ziele gehen nicht. Entferne eins, um ein anderes anzuheften.',
    'Dragging an area · {w} × {h} pt': 'Bereich wird aufgezogen · {w} × {h} pt',
    'That target was already gone.': 'Dieses Ziel war schon nicht mehr angeheftet.',
    'I could not change the pinned targets. Nothing was changed.':
      'Ich konnte die angehefteten Ziele nicht ändern. Es wurde nichts geändert.',
    'Answer from Skyberga': 'Antwort von Skyberga',
    'About what you pointed at.': 'Zu dem, worauf du gezeigt hast.',
    Copy: 'Kopieren',
    Copied: 'Kopiert',
    'Paste into the app': 'In die App einfügen',
    Pasted: 'Eingefügt',
    'Open in the conversation': 'In der Unterhaltung öffnen',
    'I do not paste here: this app is protected.':
      'Hier füge ich nichts ein: Diese App ist geschützt.',
    'I do not paste: the window changed since your question.':
      'Ich füge nichts ein: Das Fenster hat sich seit deiner Frage geändert.',
    'I do not paste: a password field is in focus.':
      'Ich füge nichts ein: Ein Passwortfeld ist aktiv.',
    'I do not paste: the place it was meant for is gone.':
      'Ich füge nichts ein: Die vorgesehene Stelle gibt es nicht mehr.',
    'I do not paste: pasting is not allowed in this place.':
      'Ich füge nichts ein: An dieser Stelle ist Einfügen nicht erlaubt.',
    'Nothing was pasted.': 'Es wurde nichts eingefügt.',
    'This is no longer the current answer. Nothing was done.':
      'Das ist nicht mehr die aktuelle Antwort. Es wurde nichts getan.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica erlaubt das hier nicht. Es wurde nichts getan.',
    'I could not reach Mexerica. Nothing was done.':
      'Ich konnte Mexerica nicht erreichen. Es wurde nichts getan.',
    'Acting in the background in {app}': 'Handelt im Hintergrund in {app}',
    'the focus moved': 'der Fokus ist gewandert',
    'the value changed': 'der Wert hat sich geändert',
    'the selection changed': 'die Auswahl hat sich geändert',
    'the state changed': 'der Zustand hat sich geändert',
    'the window changed': 'das Fenster hat sich geändert',
    'the content changed': 'der Inhalt hat sich geändert',
    'nothing changed': 'nichts hat sich geändert',
    'the result could not be confirmed': 'das Ergebnis ließ sich nicht bestätigen',
    'I pressed the control directly, without the mouse.':
      'Ich habe das Element direkt betätigt, ohne die Maus.',
    'I put the focus on the control directly, without the mouse.':
      'Ich habe den Fokus direkt auf das Element gesetzt, ohne die Maus.',
    'I put the text in the field directly, without the keyboard.':
      'Ich habe den Text direkt ins Feld gesetzt, ohne die Tastatur.',
    'I set the value of the field directly, without the keyboard.':
      'Ich habe den Wert des Felds direkt gesetzt, ohne die Tastatur.',
    'I confirmed on the control directly, without the keyboard.':
      'Ich habe direkt am Element bestätigt, ohne die Tastatur.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Ich habe Klicks, Tasten oder Scrollen nur an diese App gesendet, ohne deine Maus.',
    'I used the mouse and the keyboard of this Mac.':
      'Ich habe Maus und Tastatur dieses Mac benutzt.',
    'I pasted into the app.': 'Ich habe in die App eingefügt.',
    'Checked: {seen}.': 'Geprüft: {seen}.',
    'Checked.': 'Geprüft.',
    'Nothing changed after the action.': 'Nach der Aktion hat sich nichts geändert.',
    'I could not confirm the result.': 'Ich konnte das Ergebnis nicht bestätigen.',
    'Not confirmed: {seen}.': 'Nicht bestätigt: {seen}.',
    'Check it in the app before going on.': 'Prüfe es in der App, bevor du weitermachst.',
    'I did not switch to another source: that choice is yours alone.':
      'Ich habe nicht zu einer anderen Quelle gewechselt: Das entscheidest nur du.',
    'Gemini Decisions has no key': 'Der Google-Schlüssel fehlt',
    'Google refused the Gemini key': 'Google hat den Gemini-Schlüssel abgelehnt',
    'Gemini Decisions is not responding': 'Google Gemini antwortet nicht',
    'Gemini Decisions could not decide': 'Google Gemini konnte sich nicht entscheiden',
    'OpenAI Decisions has no key': 'Der OpenAI-Schlüssel fehlt',
    'OpenAI refused the key': 'OpenAI hat den Schlüssel abgelehnt',
    'OpenAI Decisions is not responding': 'OpenAI antwortet nicht',
    'OpenAI Decisions could not decide': 'OpenAI konnte sich nicht entscheiden',
    'Add a key in Settings, or choose another source there.':
      'Füge in den Einstellungen einen Schlüssel hinzu oder wähle dort eine andere Quelle.',
    'Check the key in Settings.': 'Prüfe den Schlüssel in den Einstellungen.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'Die Antwort kam nicht in einer Form, der ich vertrauen kann, also habe ich sie nicht benutzt.',
  },
  pl: {
    'Ready to help': 'Gotowy do pomocy',
    'Looking at the screen': 'Patrzę na ekran',
    'Finding what you asked for.': 'Szukam tego, o co prosisz.',
    'Showing where to click': 'Pokazuję, gdzie kliknąć',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · następny krok to „{target}”. Ten krok należy do Ciebie.',
    'Acting in {app}': 'Działam w {app}',
    'Getting ready: {action}.': 'Przygotowuję: {action}.',
    'Doing now: {action}.': 'Teraz robię: {action}.',
    'Checking the result: {action}.': 'Sprawdzam wynik: {action}.',
    'Waiting for your approval': 'Czekam na Twoją zgodę',
    'Nothing happens without your yes.': 'Nic się nie stanie bez Twojej zgody.',
    'Nothing has left this Mac yet.': 'Nic jeszcze nie opuściło tego Maca.',
    'Session ended': 'Sesja zakończona',
    'Nothing else will be done.': 'Nic więcej nie zostanie zrobione.',
    'You paused.': 'Praca wstrzymana przez Ciebie.',
    'You took over.': 'Kontrola jest po Twojej stronie.',
    'You moved the mouse.': 'Mysz została poruszona.',
    'You used the keyboard.': 'Klawiatura została użyta.',
    'You started pointing.': 'Zaczęło się wskazywanie.',
    'You finished pointing. I did not pick up where I left off.':
      'Wskazywanie zakończone. Nie wracam do miejsca, w którym przerwałem.',
    'You pressed Esc.': 'Naciśnięto Esc.',
    'Declined. Nothing was done.': 'Odrzucono. Nic nie zostało zrobione.',
    'Password field in focus': 'Aktywne pole hasła',
    'I do not look or type here.': 'Tutaj nie patrzę i nie piszę.',
    'Waiting for the Mac to be ready.': 'Czekam, aż Mac będzie gotowy.',
    'Leave the password field to resume.': 'Wyjdź z pola hasła, aby wznowić.',
    'I lost the safety signal': 'Straciłem sygnał bezpieczeństwa',
    'Without it I cannot tell when you take over, so I stopped.':
      'Bez niego nie wiem, kiedy przejmujesz kontrolę, więc się zatrzymałem.',
    'Resume comes back when the signal does.': 'Przycisk Wznów wróci razem z sygnałem.',
    'I lost the connection to the Mac': 'Straciłem połączenie z Makiem',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Zatrzymałem się dla bezpieczeństwa. Jeśli coś było w toku, sprawdź to w aplikacji.',
    'Resume comes back when the connection does.': 'Przycisk Wznów wróci razem z połączeniem.',
    'This Mac is already in use': 'Ten Mac jest już używany',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Inna konwersacja używa Skyberga na tym Macu. Nikomu nie zabieram kolejki.',
    'You are using the Mac': 'Używasz teraz Maca',
    'I wait for you to finish. Ask again whenever you like.':
      'Poczekam, aż skończysz. Poproś ponownie, kiedy zechcesz.',
    'I do not act in this app': 'Nie działam w tej aplikacji',
    'This app is protected. Here I do not read the screen, point or act.':
      'Ta aplikacja jest chroniona. Tutaj nie czytam ekranu, nie wskazuję i nie działam.',
    'I captured nothing. You can still ask with text.':
      'Nic nie przechwyciłem. Nadal możesz zapytać tekstem.',
    'Your own key is not responding': 'Twój własny klucz nie odpowiada',
    'The key is missing.': 'Brakuje klucza.',
    'TypeSafe refused the key.': 'TypeSafe odrzucił klucz.',
    'TypeSafe did not answer.': 'TypeSafe nie odpowiedział.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Nie przełączyłem na Mexerica Cloud: ten wybór należy tylko do Ciebie.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud nie odpowiada',
    'I did not use your own key: that choice is yours alone.':
      'Nie użyłem Twojego klucza: ten wybór należy tylko do Ciebie.',
    'I carry on without Jev and stop when in doubt.':
      'Pracuję dalej bez tej pomocy i zatrzymuję się w razie wątpliwości.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Aby wybrać między podobnymi przyciskami, muszę wysłać nazwy przycisków z ekranu. Bez tego decyduję tylko na podstawie tego, co ustali ten Mac.',
    'The approval expired': 'Zgoda wygasła',
    'The approval is no longer valid': 'Zgoda nie jest już ważna',
    'I could not go on': 'Nie udało mi się kontynuować',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'Na tym etapie okno nie wyglądało tak, jak się spodziewałem, więc na nim się zatrzymałem. Sprawdź w aplikacji, zanim poprosisz ponownie.',
    'Action cancelled': 'Działanie anulowane',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Zatrzymałem się przed końcem. Sprawdź w aplikacji, czy coś nie zostało zrobione w połowie.',
    'I could not act': 'Nie udało mi się zadziałać',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Sterowanie Makiem nie powiodło się. Sprawdź w aplikacji, czy coś nie zostało zrobione w połowie.',
    'I could not confirm': 'Nie udało mi się potwierdzić',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Zadziałałem, ale nie udało mi się potwierdzić wyniku. Sprawdź w aplikacji, zanim przejdziesz dalej.',
    'That request is no longer valid': 'Ta prośba nie jest już ważna',
    'The session changed while the request was on its way. Nothing was done.':
      'Sesja zmieniła się, gdy prośba była w drodze. Nic nie zostało zrobione.',
    '1 shown': '1 pokazane',
    '{n} shown': 'Pokazane: {n}',
    '1 done': '1 zrobione',
    '{n} done': 'Zrobione: {n}',
    '1 approved': '1 zatwierdzone',
    '{n} approved': 'Zatwierdzone: {n}',
    '1 cancelled': '1 anulowane',
    '{n} cancelled': 'Anulowane: {n}',
    'What happened in this session': 'Co wydarzyło się w tej sesji',
    '1 action may have been left half done. Check it in the app.':
      '1 działanie mogło zostać wykonane w połowie. Sprawdź je w aplikacji.',
    '{n} actions may have been left half done. Check them in the app.':
      'Działania, które mogły zostać wykonane w połowie: {n}. Sprawdź je w aplikacji.',
    'Jev source: {source}, not responding': 'Szybkie decyzje: {source}, brak odpowiedzi',
    'Hold to talk': 'Przytrzymaj, aby mówić',
    'Turn voice on in Settings › Voice': 'Włącz głos w Ustawienia › Głos',
    'Turn it on in Settings › Skyberga': 'Włącz w Ustawienia › Skyberga',
    Send: 'Wyślij',
    'Ask or tell Skyberga what to do': 'Zapytaj lub powiedz Skyberga, co zrobić',
    'Message to Skyberga': 'Wiadomość do Skyberga',
    'Crop expired': 'Wycinek wygasł',
    'Crop · {target}': 'Wycinek · {target}',
    'Crop of the screen': 'Wycinek ekranu',
    Review: 'Sprawdź',
    'Remove the crop': 'Usuń wycinek',
    'Pending: review it before sending.': 'Oczekuje: sprawdź przed wysłaniem.',
    'Protected · nothing here is captured': 'Chronione · nic stąd nie jest przechwytywane',
    Protected: 'Chronione',
    'Pinned targets': 'Przypięte cele',
    '{n} of {max}': '{n} z {max}',
    '{n} of {max} targets pinned': 'Przypięte cele: {n} z {max}',
    'Remove target {n}: {label}, in {app}': 'Usuń cel {n}: {label}, w {app}',
    'Clear the pinned targets': 'Wyczyść przypięte cele',
    Clear: 'Wyczyść',
    'Crop of target {n}': 'Wycinek celu {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Limit celów to {max}. Usuń jeden, aby przypiąć inny.',
    'Dragging an area · {w} × {h} pt': 'Zaznaczanie obszaru · {w} × {h} pt',
    'That target was already gone.': 'Ten cel nie był już przypięty.',
    'I could not change the pinned targets. Nothing was changed.':
      'Nie udało mi się zmienić przypiętych celów. Nic się nie zmieniło.',
    'Answer from Skyberga': 'Odpowiedź od Skyberga',
    'About what you pointed at.': 'O tym, co zostało wskazane.',
    Copy: 'Kopiuj',
    Copied: 'Skopiowano',
    'Paste into the app': 'Wklej do aplikacji',
    Pasted: 'Wklejono',
    'Open in the conversation': 'Otwórz w konwersacji',
    'I do not paste here: this app is protected.':
      'Nie wklejam tutaj: ta aplikacja jest chroniona.',
    'I do not paste: the window changed since your question.':
      'Nie wklejam: okno zmieniło się od czasu Twojego pytania.',
    'I do not paste: a password field is in focus.': 'Nie wklejam: aktywne jest pole hasła.',
    'I do not paste: the place it was meant for is gone.':
      'Nie wklejam: miejsca docelowego już nie ma.',
    'I do not paste: pasting is not allowed in this place.':
      'Nie wklejam: w tym miejscu wklejanie jest niedozwolone.',
    'Nothing was pasted.': 'Nic nie zostało wklejone.',
    'This is no longer the current answer. Nothing was done.':
      'To już nie jest aktualna odpowiedź. Nic nie zostało zrobione.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica nie pozwala na to tutaj. Nic nie zostało zrobione.',
    'I could not reach Mexerica. Nothing was done.':
      'Nie udało mi się połączyć z Mexerica. Nic nie zostało zrobione.',
    'Acting in the background in {app}': 'Działam w tle w {app}',
    'the focus moved': 'fokus się przeniósł',
    'the value changed': 'wartość się zmieniła',
    'the selection changed': 'zaznaczenie się zmieniło',
    'the state changed': 'stan się zmienił',
    'the window changed': 'okno się zmieniło',
    'the content changed': 'zawartość się zmieniła',
    'nothing changed': 'nic się nie zmieniło',
    'the result could not be confirmed': 'nie udało się potwierdzić wyniku',
    'I pressed the control directly, without the mouse.':
      'Użyłem elementu bezpośrednio, bez myszy.',
    'I put the focus on the control directly, without the mouse.':
      'Ustawiłem fokus na elemencie bezpośrednio, bez myszy.',
    'I put the text in the field directly, without the keyboard.':
      'Wstawiłem tekst w pole bezpośrednio, bez klawiatury.',
    'I set the value of the field directly, without the keyboard.':
      'Ustawiłem wartość pola bezpośrednio, bez klawiatury.',
    'I confirmed on the control directly, without the keyboard.':
      'Potwierdziłem na elemencie bezpośrednio, bez klawiatury.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Wysłałem kliknięcia, klawisze lub przewijanie tylko do tej aplikacji, bez Twojej myszy.',
    'I used the mouse and the keyboard of this Mac.': 'Użyłem myszy i klawiatury tego Maca.',
    'I pasted into the app.': 'Wkleiłem do aplikacji.',
    'Checked: {seen}.': 'Sprawdzono: {seen}.',
    'Checked.': 'Sprawdzono.',
    'Nothing changed after the action.': 'Po działaniu nic się nie zmieniło.',
    'I could not confirm the result.': 'Nie udało mi się potwierdzić wyniku.',
    'Not confirmed: {seen}.': 'Niepotwierdzone: {seen}.',
    'Check it in the app before going on.': 'Sprawdź w aplikacji, zanim przejdziesz dalej.',
    'I did not switch to another source: that choice is yours alone.':
      'Nie przełączyłem na inne źródło: ten wybór należy tylko do Ciebie.',
    'Gemini Decisions has no key': 'Brakuje klucza Google',
    'Google refused the Gemini key': 'Google odrzucił klucz Gemini',
    'Gemini Decisions is not responding': 'Google Gemini nie odpowiada',
    'Gemini Decisions could not decide': 'Google Gemini nie zdołał podjąć decyzji',
    'OpenAI Decisions has no key': 'Brakuje klucza OpenAI',
    'OpenAI refused the key': 'OpenAI odrzuciło klucz',
    'OpenAI Decisions is not responding': 'OpenAI nie odpowiada',
    'OpenAI Decisions could not decide': 'OpenAI nie zdołało podjąć decyzji',
    'Add a key in Settings, or choose another source there.':
      'Dodaj klucz w Ustawieniach lub wybierz tam inne źródło.',
    'Check the key in Settings.': 'Sprawdź klucz w Ustawieniach.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'Odpowiedź nie przyszła w formie, której mogę zaufać, więc jej nie użyłem.',
  },
  ru: {
    'Ready to help': 'Готов помочь',
    'Looking at the screen': 'Смотрю на экран',
    'Finding what you asked for.': 'Ищу то, что вы просили.',
    'Showing where to click': 'Показываю, куда нажать',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · следующий шаг: «{target}». Его делаете вы.',
    'Acting in {app}': 'Действую в {app}',
    'Getting ready: {action}.': 'Готовлюсь: {action}.',
    'Doing now: {action}.': 'Сейчас делаю: {action}.',
    'Checking the result: {action}.': 'Проверяю результат: {action}.',
    'Waiting for your approval': 'Жду вашего одобрения',
    'Nothing happens without your yes.': 'Без вашего согласия ничего не произойдёт.',
    'Nothing has left this Mac yet.': 'С этого Mac ещё ничего не отправлено.',
    'Session ended': 'Сеанс завершён',
    'Nothing else will be done.': 'Больше ничего сделано не будет.',
    'You paused.': 'Вы поставили на паузу.',
    'You took over.': 'Вы взяли управление.',
    'You moved the mouse.': 'Вы подвинули мышь.',
    'You used the keyboard.': 'Вы воспользовались клавиатурой.',
    'You started pointing.': 'Вы начали указывать.',
    'You finished pointing. I did not pick up where I left off.':
      'Вы закончили указывать. Я не продолжил с того места, где остановился.',
    'You pressed Esc.': 'Вы нажали Esc.',
    'Declined. Nothing was done.': 'Отклонено. Ничего не сделано.',
    'Password field in focus': 'Активно поле пароля',
    'I do not look or type here.': 'Здесь я не смотрю и не печатаю.',
    'Waiting for the Mac to be ready.': 'Жду готовности Mac.',
    'Leave the password field to resume.': 'Выйдите из поля пароля, чтобы возобновить.',
    'I lost the safety signal': 'Пропал сигнал безопасности',
    'Without it I cannot tell when you take over, so I stopped.':
      'Без него я не знаю, когда вы берёте управление, поэтому остановился.',
    'Resume comes back when the signal does.': 'Кнопка «Возобновить» вернётся вместе с сигналом.',
    'I lost the connection to the Mac': 'Пропала связь с Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Я остановился ради безопасности. Если что-то выполнялось, проверьте в приложении.',
    'Resume comes back when the connection does.':
      'Кнопка «Возобновить» вернётся вместе со связью.',
    'This Mac is already in use': 'Этот Mac уже занят',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Другой разговор использует Skyberga на этом Mac. Я не занимаю чужую очередь.',
    'You are using the Mac': 'Вы пользуетесь Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Я подожду, пока вы закончите. Попросите снова, когда захотите.',
    'I do not act in this app': 'В этом приложении я не действую',
    'This app is protected. Here I do not read the screen, point or act.':
      'Это приложение защищено. Здесь я не читаю экран, не указываю и не действую.',
    'I captured nothing. You can still ask with text.':
      'Я ничего не снял. Вы всё равно можете спросить текстом.',
    'Your own key is not responding': 'Ваш собственный ключ не отвечает',
    'The key is missing.': 'Нет ключа.',
    'TypeSafe refused the key.': 'TypeSafe отклонил ключ.',
    'TypeSafe did not answer.': 'TypeSafe не ответил.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Я не переключился на Mexerica Cloud: это решаете только вы.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud не отвечает',
    'I did not use your own key: that choice is yours alone.':
      'Я не использовал ваш собственный ключ: это решаете только вы.',
    'I carry on without Jev and stop when in doubt.':
      'Продолжаю без этой помощи и останавливаюсь при сомнениях.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Чтобы выбрать между похожими кнопками, мне нужно отправить названия кнопок с экрана. Без этого я решаю только по тому, что определит этот Mac.',
    'The approval expired': 'Срок одобрения истёк',
    'The approval is no longer valid': 'Одобрение больше не действует',
    'I could not go on': 'Не удалось продолжить',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'На этом шаге окно было не таким, как я ожидал, поэтому я остановился. Проверьте в приложении, прежде чем просить снова.',
    'Action cancelled': 'Действие отменено',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Я остановился, не закончив. Проверьте в приложении, не осталось ли что-то сделанным наполовину.',
    'I could not act': 'Не удалось выполнить действие',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Не удалось управлять Mac. Проверьте в приложении, не осталось ли что-то сделанным наполовину.',
    'I could not confirm': 'Не удалось подтвердить',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Я выполнил действие, но не смог подтвердить результат. Проверьте в приложении, прежде чем продолжать.',
    'That request is no longer valid': 'Этот запрос больше не действует',
    'The session changed while the request was on its way. Nothing was done.':
      'Сеанс изменился, пока запрос был в пути. Ничего не сделано.',
    '1 shown': '1 показано',
    '{n} shown': 'Показано: {n}',
    '1 done': '1 сделано',
    '{n} done': 'Сделано: {n}',
    '1 approved': '1 одобрено',
    '{n} approved': 'Одобрено: {n}',
    '1 cancelled': '1 отменено',
    '{n} cancelled': 'Отменено: {n}',
    'What happened in this session': 'Что произошло в этом сеансе',
    '1 action may have been left half done. Check it in the app.':
      '1 действие могло быть выполнено наполовину. Проверьте его в приложении.',
    '{n} actions may have been left half done. Check them in the app.':
      'Действий, которые могли быть выполнены наполовину: {n}. Проверьте их в приложении.',
    'Jev source: {source}, not responding': 'Быстрые решения: {source}, нет ответа',
    'Hold to talk': 'Удерживайте, чтобы говорить',
    'Turn voice on in Settings › Voice': 'Включите голос: Настройки › Голос',
    'Turn it on in Settings › Skyberga': 'Включите: Настройки › Skyberga',
    Send: 'Отправить',
    'Ask or tell Skyberga what to do': 'Попросите Skyberga или скажите, что сделать',
    'Message to Skyberga': 'Сообщение для Skyberga',
    'Crop expired': 'Срок фрагмента истёк',
    'Crop · {target}': 'Фрагмент · {target}',
    'Crop of the screen': 'Фрагмент экрана',
    Review: 'Проверить',
    'Remove the crop': 'Убрать фрагмент',
    'Pending: review it before sending.': 'Ожидает: проверьте перед отправкой.',
    'Protected · nothing here is captured': 'Защищено · здесь ничего не снимается',
    Protected: 'Защищено',
    'Pinned targets': 'Закреплённые цели',
    '{n} of {max}': '{n} из {max}',
    '{n} of {max} targets pinned': 'Закреплено целей: {n} из {max}',
    'Remove target {n}: {label}, in {app}': 'Убрать цель {n}: {label}, в {app}',
    'Clear the pinned targets': 'Очистить закреплённые цели',
    Clear: 'Очистить',
    'Crop of target {n}': 'Фрагмент цели {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Больше целей закрепить нельзя, предел: {max}. Уберите одну, чтобы закрепить другую.',
    'Dragging an area · {w} × {h} pt': 'Выделение области · {w} × {h} pt',
    'That target was already gone.': 'Эта цель уже не была закреплена.',
    'I could not change the pinned targets. Nothing was changed.':
      'Не удалось изменить закреплённые цели. Ничего не изменено.',
    'Answer from Skyberga': 'Ответ Skyberga',
    'About what you pointed at.': 'О том, на что вы указали.',
    Copy: 'Копировать',
    Copied: 'Скопировано',
    'Paste into the app': 'Вставить в приложение',
    Pasted: 'Вставлено',
    'Open in the conversation': 'Открыть в разговоре',
    'I do not paste here: this app is protected.': 'Здесь я не вставляю: это приложение защищено.',
    'I do not paste: the window changed since your question.':
      'Не вставляю: окно изменилось после вашего вопроса.',
    'I do not paste: a password field is in focus.': 'Не вставляю: активно поле пароля.',
    'I do not paste: the place it was meant for is gone.':
      'Не вставляю: места, куда нужно вставить, больше нет.',
    'I do not paste: pasting is not allowed in this place.':
      'Не вставляю: в этом месте вставка не разрешена.',
    'Nothing was pasted.': 'Ничего не вставлено.',
    'This is no longer the current answer. Nothing was done.':
      'Это уже не текущий ответ. Ничего не сделано.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica не разрешает это здесь. Ничего не сделано.',
    'I could not reach Mexerica. Nothing was done.':
      'Не удалось связаться с Mexerica. Ничего не сделано.',
    'Acting in the background in {app}': 'Действую в фоне в {app}',
    'the focus moved': 'фокус переместился',
    'the value changed': 'значение изменилось',
    'the selection changed': 'выделение изменилось',
    'the state changed': 'состояние изменилось',
    'the window changed': 'окно изменилось',
    'the content changed': 'содержимое изменилось',
    'nothing changed': 'ничего не изменилось',
    'the result could not be confirmed': 'результат не удалось подтвердить',
    'I pressed the control directly, without the mouse.': 'Я нажал элемент напрямую, без мыши.',
    'I put the focus on the control directly, without the mouse.':
      'Я поставил фокус на элемент напрямую, без мыши.',
    'I put the text in the field directly, without the keyboard.':
      'Я вставил текст в поле напрямую, без клавиатуры.',
    'I set the value of the field directly, without the keyboard.':
      'Я задал значение поля напрямую, без клавиатуры.',
    'I confirmed on the control directly, without the keyboard.':
      'Я подтвердил на элементе напрямую, без клавиатуры.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Я отправил нажатия, клавиши или прокрутку только в это приложение, без вашей мыши.',
    'I used the mouse and the keyboard of this Mac.': 'Я использовал мышь и клавиатуру этого Mac.',
    'I pasted into the app.': 'Я вставил в приложение.',
    'Checked: {seen}.': 'Проверено: {seen}.',
    'Checked.': 'Проверено.',
    'Nothing changed after the action.': 'После действия ничего не изменилось.',
    'I could not confirm the result.': 'Не удалось подтвердить результат.',
    'Not confirmed: {seen}.': 'Не подтверждено: {seen}.',
    'Check it in the app before going on.': 'Проверьте в приложении, прежде чем продолжать.',
    'I did not switch to another source: that choice is yours alone.':
      'Я не переключился на другой источник: это решаете только вы.',
    'Gemini Decisions has no key': 'Нет ключа Google',
    'Google refused the Gemini key': 'Google отклонил ключ Gemini',
    'Gemini Decisions is not responding': 'Google Gemini не отвечает',
    'Gemini Decisions could not decide': 'Google Gemini не смог принять решение',
    'OpenAI Decisions has no key': 'Нет ключа OpenAI',
    'OpenAI refused the key': 'OpenAI отклонил ключ',
    'OpenAI Decisions is not responding': 'OpenAI не отвечает',
    'OpenAI Decisions could not decide': 'OpenAI не смог принять решение',
    'Add a key in Settings, or choose another source there.':
      'Добавьте ключ в Настройках или выберите там другой источник.',
    'Check the key in Settings.': 'Проверьте ключ в Настройках.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'Ответ пришёл не в том виде, которому можно доверять, поэтому я его не использовал.',
  },
  uk: {
    'Ready to help': 'Готовий допомогти',
    'Looking at the screen': 'Дивлюся на екран',
    'Finding what you asked for.': 'Шукаю те, що ви просили.',
    'Showing where to click': 'Показую, куди натиснути',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · наступний крок: «{target}». Його робите ви.',
    'Acting in {app}': 'Дію в {app}',
    'Getting ready: {action}.': 'Готуюся: {action}.',
    'Doing now: {action}.': 'Зараз роблю: {action}.',
    'Checking the result: {action}.': 'Перевіряю результат: {action}.',
    'Waiting for your approval': 'Чекаю на ваше схвалення',
    'Nothing happens without your yes.': 'Без вашої згоди нічого не станеться.',
    'Nothing has left this Mac yet.': 'З цього Mac ще нічого не надіслано.',
    'Session ended': 'Сеанс завершено',
    'Nothing else will be done.': 'Більше нічого зроблено не буде.',
    'You paused.': 'Ви поставили на паузу.',
    'You took over.': 'Ви взяли керування.',
    'You moved the mouse.': 'Ви посунули мишу.',
    'You used the keyboard.': 'Ви скористалися клавіатурою.',
    'You started pointing.': 'Ви почали вказувати.',
    'You finished pointing. I did not pick up where I left off.':
      'Ви закінчили вказувати. Я не продовжив з того місця, де зупинився.',
    'You pressed Esc.': 'Ви натиснули Esc.',
    'Declined. Nothing was done.': 'Відхилено. Нічого не зроблено.',
    'Password field in focus': 'Активне поле пароля',
    'I do not look or type here.': 'Тут я не дивлюся й не друкую.',
    'Waiting for the Mac to be ready.': 'Чекаю, поки Mac буде готовий.',
    'Leave the password field to resume.': 'Вийдіть із поля пароля, щоб відновити.',
    'I lost the safety signal': 'Зник сигнал безпеки',
    'Without it I cannot tell when you take over, so I stopped.':
      'Без нього я не знаю, коли ви берете керування, тому зупинився.',
    'Resume comes back when the signal does.': 'Кнопка «Відновити» повернеться разом із сигналом.',
    'I lost the connection to the Mac': 'Зник зв’язок із Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Я зупинився заради безпеки. Якщо щось виконувалося, перевірте в застосунку.',
    'Resume comes back when the connection does.':
      'Кнопка «Відновити» повернеться разом зі зв’язком.',
    'This Mac is already in use': 'Цей Mac уже зайнятий',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Інша розмова використовує Skyberga на цьому Mac. Я не займаю чужу чергу.',
    'You are using the Mac': 'Ви користуєтеся Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Я зачекаю, поки ви закінчите. Попросіть знову, коли захочете.',
    'I do not act in this app': 'У цьому застосунку я не дію',
    'This app is protected. Here I do not read the screen, point or act.':
      'Цей застосунок захищено. Тут я не читаю екран, не вказую і не дію.',
    'I captured nothing. You can still ask with text.':
      'Я нічого не зняв. Ви все одно можете запитати текстом.',
    'Your own key is not responding': 'Ваш власний ключ не відповідає',
    'The key is missing.': 'Немає ключа.',
    'TypeSafe refused the key.': 'TypeSafe відхилив ключ.',
    'TypeSafe did not answer.': 'TypeSafe не відповів.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Я не перемкнувся на Mexerica Cloud: це вирішуєте лише ви.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud не відповідає',
    'I did not use your own key: that choice is yours alone.':
      'Я не використав ваш власний ключ: це вирішуєте лише ви.',
    'I carry on without Jev and stop when in doubt.':
      'Продовжую без цієї допомоги й зупиняюся, якщо маю сумнів.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Щоб вибрати між схожими кнопками, мені потрібно надіслати назви кнопок з екрана. Без цього я вирішую лише за тим, що визначить цей Mac.',
    'The approval expired': 'Термін схвалення минув',
    'The approval is no longer valid': 'Схвалення більше не діє',
    'I could not go on': 'Не вдалося продовжити',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'На цьому кроці вікно було не таким, як я очікував, тому я зупинився. Перевірте в застосунку, перш ніж просити знову.',
    'Action cancelled': 'Дію скасовано',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Я зупинився, не закінчивши. Перевірте в застосунку, чи не лишилося щось зробленим наполовину.',
    'I could not act': 'Не вдалося виконати дію',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Не вдалося керувати Mac. Перевірте в застосунку, чи не лишилося щось зробленим наполовину.',
    'I could not confirm': 'Не вдалося підтвердити',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Я виконав дію, але не зміг підтвердити результат. Перевірте в застосунку, перш ніж продовжувати.',
    'That request is no longer valid': 'Цей запит більше не діє',
    'The session changed while the request was on its way. Nothing was done.':
      'Сеанс змінився, поки запит був у дорозі. Нічого не зроблено.',
    '1 shown': '1 показано',
    '{n} shown': 'Показано: {n}',
    '1 done': '1 зроблено',
    '{n} done': 'Зроблено: {n}',
    '1 approved': '1 схвалено',
    '{n} approved': 'Схвалено: {n}',
    '1 cancelled': '1 скасовано',
    '{n} cancelled': 'Скасовано: {n}',
    'What happened in this session': 'Що сталося в цьому сеансі',
    '1 action may have been left half done. Check it in the app.':
      '1 дію могло бути виконано наполовину. Перевірте її в застосунку.',
    '{n} actions may have been left half done. Check them in the app.':
      'Дій, які могло бути виконано наполовину: {n}. Перевірте їх у застосунку.',
    'Jev source: {source}, not responding': 'Швидкі рішення: {source}, немає відповіді',
    'Hold to talk': 'Утримуйте, щоб говорити',
    'Turn voice on in Settings › Voice': 'Увімкніть голос: Налаштування › Голос',
    'Turn it on in Settings › Skyberga': 'Увімкніть: Налаштування › Skyberga',
    Send: 'Надіслати',
    'Ask or tell Skyberga what to do': 'Попросіть Skyberga або скажіть, що зробити',
    'Message to Skyberga': 'Повідомлення для Skyberga',
    'Crop expired': 'Термін фрагмента минув',
    'Crop · {target}': 'Фрагмент · {target}',
    'Crop of the screen': 'Фрагмент екрана',
    Review: 'Перевірити',
    'Remove the crop': 'Прибрати фрагмент',
    'Pending: review it before sending.': 'Очікує: перевірте перед надсиланням.',
    'Protected · nothing here is captured': 'Захищено · тут нічого не знімається',
    Protected: 'Захищено',
    'Pinned targets': 'Закріплені цілі',
    '{n} of {max}': '{n} з {max}',
    '{n} of {max} targets pinned': 'Закріплено цілей: {n} з {max}',
    'Remove target {n}: {label}, in {app}': 'Прибрати ціль {n}: {label}, у {app}',
    'Clear the pinned targets': 'Очистити закріплені цілі',
    Clear: 'Очистити',
    'Crop of target {n}': 'Фрагмент цілі {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Більше цілей закріпити не можна, межа: {max}. Приберіть одну, щоб закріпити іншу.',
    'Dragging an area · {w} × {h} pt': 'Виділення області · {w} × {h} pt',
    'That target was already gone.': 'Цю ціль уже не було закріплено.',
    'I could not change the pinned targets. Nothing was changed.':
      'Не вдалося змінити закріплені цілі. Нічого не змінено.',
    'Answer from Skyberga': 'Відповідь Skyberga',
    'About what you pointed at.': 'Про те, на що ви вказали.',
    Copy: 'Копіювати',
    Copied: 'Скопійовано',
    'Paste into the app': 'Вставити в застосунок',
    Pasted: 'Вставлено',
    'Open in the conversation': 'Відкрити в розмові',
    'I do not paste here: this app is protected.': 'Тут я не вставляю: цей застосунок захищено.',
    'I do not paste: the window changed since your question.':
      'Не вставляю: вікно змінилося після вашого запитання.',
    'I do not paste: a password field is in focus.': 'Не вставляю: активне поле пароля.',
    'I do not paste: the place it was meant for is gone.':
      'Не вставляю: місця, куди треба вставити, більше немає.',
    'I do not paste: pasting is not allowed in this place.':
      'Не вставляю: у цьому місці вставлення не дозволено.',
    'Nothing was pasted.': 'Нічого не вставлено.',
    'This is no longer the current answer. Nothing was done.':
      'Це вже не поточна відповідь. Нічого не зроблено.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica не дозволяє це тут. Нічого не зроблено.',
    'I could not reach Mexerica. Nothing was done.':
      'Не вдалося зв’язатися з Mexerica. Нічого не зроблено.',
    'Acting in the background in {app}': 'Дію у фоні в {app}',
    'the focus moved': 'фокус перемістився',
    'the value changed': 'значення змінилося',
    'the selection changed': 'виділення змінилося',
    'the state changed': 'стан змінився',
    'the window changed': 'вікно змінилося',
    'the content changed': 'вміст змінився',
    'nothing changed': 'нічого не змінилося',
    'the result could not be confirmed': 'результат не вдалося підтвердити',
    'I pressed the control directly, without the mouse.': 'Я натиснув елемент напряму, без миші.',
    'I put the focus on the control directly, without the mouse.':
      'Я поставив фокус на елемент напряму, без миші.',
    'I put the text in the field directly, without the keyboard.':
      'Я вставив текст у поле напряму, без клавіатури.',
    'I set the value of the field directly, without the keyboard.':
      'Я задав значення поля напряму, без клавіатури.',
    'I confirmed on the control directly, without the keyboard.':
      'Я підтвердив на елементі напряму, без клавіатури.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Я надіслав натискання, клавіші або прокручування лише в цей застосунок, без вашої миші.',
    'I used the mouse and the keyboard of this Mac.': 'Я використав мишу й клавіатуру цього Mac.',
    'I pasted into the app.': 'Я вставив у застосунок.',
    'Checked: {seen}.': 'Перевірено: {seen}.',
    'Checked.': 'Перевірено.',
    'Nothing changed after the action.': 'Після дії нічого не змінилося.',
    'I could not confirm the result.': 'Не вдалося підтвердити результат.',
    'Not confirmed: {seen}.': 'Не підтверджено: {seen}.',
    'Check it in the app before going on.': 'Перевірте в застосунку, перш ніж продовжувати.',
    'I did not switch to another source: that choice is yours alone.':
      'Я не перемкнувся на інше джерело: це вирішуєте лише ви.',
    'Gemini Decisions has no key': 'Немає ключа Google',
    'Google refused the Gemini key': 'Google відхилив ключ Gemini',
    'Gemini Decisions is not responding': 'Google Gemini не відповідає',
    'Gemini Decisions could not decide': 'Google Gemini не зміг ухвалити рішення',
    'OpenAI Decisions has no key': 'Немає ключа OpenAI',
    'OpenAI refused the key': 'OpenAI відхилив ключ',
    'OpenAI Decisions is not responding': 'OpenAI не відповідає',
    'OpenAI Decisions could not decide': 'OpenAI не зміг ухвалити рішення',
    'Add a key in Settings, or choose another source there.':
      'Додайте ключ у Налаштуваннях або виберіть там інше джерело.',
    'Check the key in Settings.': 'Перевірте ключ у Налаштуваннях.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'Відповідь надійшла не в тому вигляді, якому можна довіряти, тому я її не використав.',
  },
  'zh-TW': {
    'Ready to help': '隨時可以幫忙',
    'Looking at the screen': '正在查看螢幕',
    'Finding what you asked for.': '正在尋找你要的內容。',
    'Showing where to click': '正在指出要點按的位置',
    '{app} · the next step is “{target}”. You do it.': '{app} · 下一步是「{target}」。由你來操作。',
    'Acting in {app}': '正在 {app} 中操作',
    'Getting ready: {action}.': '正在準備：{action}。',
    'Doing now: {action}.': '正在執行：{action}。',
    'Checking the result: {action}.': '正在檢查結果：{action}。',
    'Waiting for your approval': '正在等待你的核准',
    'Nothing happens without your yes.': '沒有你的同意，什麼都不會發生。',
    'Nothing has left this Mac yet.': '還沒有任何內容離開這部 Mac。',
    'Session ended': '工作階段已結束',
    'Nothing else will be done.': '不會再執行任何操作。',
    'You paused.': '你已暫停。',
    'You took over.': '你已接手。',
    'You moved the mouse.': '你移動了滑鼠。',
    'You used the keyboard.': '你使用了鍵盤。',
    'You started pointing.': '你開始指向。',
    'You finished pointing. I did not pick up where I left off.':
      '你已指完。我沒有從停下的地方繼續。',
    'You pressed Esc.': '你按了 Esc。',
    'Declined. Nothing was done.': '已拒絕。什麼都沒有執行。',
    'Password field in focus': '密碼欄位正在使用中',
    'I do not look or type here.': '在這裡我不看也不輸入。',
    'Waiting for the Mac to be ready.': '正在等待 Mac 準備好。',
    'Leave the password field to resume.': '離開密碼欄位後即可繼續。',
    'I lost the safety signal': '我失去了安全訊號',
    'Without it I cannot tell when you take over, so I stopped.':
      '沒有它，我無法知道你何時接手，所以停下了。',
    'Resume comes back when the signal does.': '訊號恢復後，「繼續」會重新出現。',
    'I lost the connection to the Mac': '我與 Mac 的連線中斷了',
    'I stopped to be safe. If something was under way, check it in the app.':
      '為了安全，我停下了。如果有操作正在進行，請在 App 中檢查。',
    'Resume comes back when the connection does.': '連線恢復後，「繼續」會重新出現。',
    'This Mac is already in use': '這部 Mac 已在使用中',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      '另一個對話正在這部 Mac 上使用 Skyberga。我不會搶走別人的位置。',
    'You are using the Mac': '你正在使用 Mac',
    'I wait for you to finish. Ask again whenever you like.': '我會等你用完。隨時可以再次提出。',
    'I do not act in this app': '我不在此 App 中操作',
    'This app is protected. Here I do not read the screen, point or act.':
      '此 App 受到保護。在這裡我不讀取螢幕、不指向、也不操作。',
    'I captured nothing. You can still ask with text.': '我什麼都沒有擷取。你仍可以用文字提問。',
    'Your own key is not responding': '你自己的金鑰沒有回應',
    'The key is missing.': '缺少金鑰。',
    'TypeSafe refused the key.': 'TypeSafe 拒絕了金鑰。',
    'TypeSafe did not answer.': 'TypeSafe 沒有回應。',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      '我沒有切換到 Mexerica Cloud：這只能由你決定。',
    'Mexerica Cloud is not responding': 'Mexerica Cloud 沒有回應',
    'I did not use your own key: that choice is yours alone.':
      '我沒有使用你自己的金鑰：這只能由你決定。',
    'I carry on without Jev and stop when in doubt.':
      '我會在沒有這項協助的情況下繼續，有疑問時就停下。',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      '要在相似的按鈕之間選擇，我需要傳送螢幕上的按鈕名稱。否則，我只能依據這部 Mac 能判斷的內容來決定。',
    'The approval expired': '核准已過期',
    'The approval is no longer valid': '核准已失效',
    'I could not go on': '我無法繼續',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      '在這個步驟，視窗與我預期的不同，所以我停在這裡。再次提出要求之前，請在 App 中檢查。',
    'Action cancelled': '操作已取消',
    'I stopped before finishing. Check in the app whether something was left half done.':
      '我在完成之前停下了。請在 App 中檢查是否有操作只做了一半。',
    'I could not act': '我無法操作',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      '控制 Mac 失敗。請在 App 中檢查是否有操作只做了一半。',
    'I could not confirm': '我無法確認',
    'I acted, but could not confirm the result. Check in the app before going on.':
      '我已操作，但無法確認結果。繼續之前請在 App 中檢查。',
    'That request is no longer valid': '該要求已失效',
    'The session changed while the request was on its way. Nothing was done.':
      '要求傳送途中工作階段有了變化。什麼都沒有執行。',
    '1 shown': '已指出 1 項',
    '{n} shown': '已指出 {n} 項',
    '1 done': '已完成 1 項',
    '{n} done': '已完成 {n} 項',
    '1 approved': '已核准 1 項',
    '{n} approved': '已核准 {n} 項',
    '1 cancelled': '已取消 1 項',
    '{n} cancelled': '已取消 {n} 項',
    'What happened in this session': '這次工作階段中發生的事',
    '1 action may have been left half done. Check it in the app.':
      '有 1 項操作可能只做了一半。請在 App 中檢查。',
    '{n} actions may have been left half done. Check them in the app.':
      '有 {n} 項操作可能只做了一半。請在 App 中檢查。',
    'Jev source: {source}, not responding': '快速決策：{source}，沒有回應',
    'Hold to talk': '按住說話',
    'Turn voice on in Settings › Voice': '在「設定 › 語音」中開啟語音',
    'Turn it on in Settings › Skyberga': '在「設定 › Skyberga」中開啟',
    Send: '傳送',
    'Ask or tell Skyberga what to do': '向 Skyberga 提問或告訴它做什麼',
    'Message to Skyberga': '給 Skyberga 的訊息',
    'Crop expired': '截圖已過期',
    'Crop · {target}': '截圖 · {target}',
    'Crop of the screen': '螢幕截圖',
    Review: '檢查',
    'Remove the crop': '移除截圖',
    'Pending: review it before sending.': '待處理：傳送前請檢查。',
    'Protected · nothing here is captured': '受保護 · 這裡的內容不會被擷取',
    Protected: '受保護',
    'Pinned targets': '已釘選的目標',
    '{n} of {max}': '{n}/{max}',
    '{n} of {max} targets pinned': '已釘選 {n}/{max} 個目標',
    'Remove target {n}: {label}, in {app}': '移除目標 {n}：{label}，位於 {app}',
    'Clear the pinned targets': '清除已釘選的目標',
    Clear: '清除',
    'Crop of target {n}': '目標 {n} 的截圖',
    'That is the limit of {max} targets. Remove one to pin another.':
      '最多 {max} 個目標。移除一個才能釘選另一個。',
    'Dragging an area · {w} × {h} pt': '正在拖選區域 · {w} × {h} pt',
    'That target was already gone.': '該目標早已沒有釘選。',
    'I could not change the pinned targets. Nothing was changed.':
      '我無法更改已釘選的目標。什麼都沒有改變。',
    'Answer from Skyberga': 'Skyberga 的回答',
    'About what you pointed at.': '關於你所指的內容。',
    Copy: '複製',
    Copied: '已複製',
    'Paste into the app': '貼到 App',
    Pasted: '已貼上',
    'Open in the conversation': '在對話中開啟',
    'I do not paste here: this app is protected.': '我不在這裡貼上：此 App 受到保護。',
    'I do not paste: the window changed since your question.': '我不貼上：你提問後視窗有了變化。',
    'I do not paste: a password field is in focus.': '我不貼上：密碼欄位正在使用中。',
    'I do not paste: the place it was meant for is gone.': '我不貼上：原定的位置已不存在。',
    'I do not paste: pasting is not allowed in this place.': '我不貼上：此處不允許貼上。',
    'Nothing was pasted.': '什麼都沒有貼上。',
    'This is no longer the current answer. Nothing was done.':
      '這已不是目前的回答。什麼都沒有執行。',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica 不允許在這裡這樣做。什麼都沒有執行。',
    'I could not reach Mexerica. Nothing was done.': '我無法連線到 Mexerica。什麼都沒有執行。',
    'Acting in the background in {app}': '正在背景操作 {app}',
    'the focus moved': '焦點已移動',
    'the value changed': '值已變更',
    'the selection changed': '所選內容已變更',
    'the state changed': '狀態已變更',
    'the window changed': '視窗已變更',
    'the content changed': '內容已變更',
    'nothing changed': '沒有任何變化',
    'the result could not be confirmed': '無法確認結果',
    'I pressed the control directly, without the mouse.': '我直接觸發了控制項，沒有使用滑鼠。',
    'I put the focus on the control directly, without the mouse.':
      '我直接把焦點放到控制項上，沒有使用滑鼠。',
    'I put the text in the field directly, without the keyboard.':
      '我直接把文字放入欄位，沒有使用鍵盤。',
    'I set the value of the field directly, without the keyboard.':
      '我直接設定了欄位的值，沒有使用鍵盤。',
    'I confirmed on the control directly, without the keyboard.':
      '我直接在控制項上確認，沒有使用鍵盤。',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      '我只向該 App 傳送了點按、按鍵或捲動，沒有使用你的滑鼠。',
    'I used the mouse and the keyboard of this Mac.': '我使用了這部 Mac 的滑鼠和鍵盤。',
    'I pasted into the app.': '我已貼到 App 中。',
    'Checked: {seen}.': '已檢查：{seen}。',
    'Checked.': '已檢查。',
    'Nothing changed after the action.': '操作之後沒有任何變化。',
    'I could not confirm the result.': '我無法確認結果。',
    'Not confirmed: {seen}.': '未確認：{seen}。',
    'Check it in the app before going on.': '繼續之前請在 App 中檢查。',
    'I did not switch to another source: that choice is yours alone.':
      '我沒有切換到其他來源：這只能由你決定。',
    'Gemini Decisions has no key': '缺少 Google 金鑰',
    'Google refused the Gemini key': 'Google 拒絕了 Gemini 金鑰',
    'Gemini Decisions is not responding': 'Google Gemini 沒有回應',
    'Gemini Decisions could not decide': 'Google Gemini 無法做出決定',
    'OpenAI Decisions has no key': '缺少 OpenAI 金鑰',
    'OpenAI refused the key': 'OpenAI 拒絕了金鑰',
    'OpenAI Decisions is not responding': 'OpenAI 沒有回應',
    'OpenAI Decisions could not decide': 'OpenAI 無法做出決定',
    'Add a key in Settings, or choose another source there.':
      '在「設定」中新增金鑰，或在那裡選擇其他來源。',
    'Check the key in Settings.': '請在「設定」中檢查金鑰。',
    'The answer did not come in a form I can trust, so I did not use it.':
      '回答的形式不可信，所以我沒有使用。',
  },
  'zh-CN': {
    'Ready to help': '随时可以帮忙',
    'Looking at the screen': '正在查看屏幕',
    'Finding what you asked for.': '正在查找你要的内容。',
    'Showing where to click': '正在指出要点击的位置',
    '{app} · the next step is “{target}”. You do it.': '{app} · 下一步是“{target}”。由你来操作。',
    'Acting in {app}': '正在 {app} 中操作',
    'Getting ready: {action}.': '正在准备：{action}。',
    'Doing now: {action}.': '正在执行：{action}。',
    'Checking the result: {action}.': '正在检查结果：{action}。',
    'Waiting for your approval': '正在等待你的批准',
    'Nothing happens without your yes.': '没有你的同意，什么都不会发生。',
    'Nothing has left this Mac yet.': '还没有任何内容离开这台 Mac。',
    'Session ended': '会话已结束',
    'Nothing else will be done.': '不会再执行任何操作。',
    'You paused.': '你已暂停。',
    'You took over.': '你已接管。',
    'You moved the mouse.': '你移动了鼠标。',
    'You used the keyboard.': '你使用了键盘。',
    'You started pointing.': '你开始指向。',
    'You finished pointing. I did not pick up where I left off.':
      '你已指完。我没有从停下的地方继续。',
    'You pressed Esc.': '你按了 Esc。',
    'Declined. Nothing was done.': '已拒绝。什么都没有执行。',
    'Password field in focus': '密码字段处于焦点',
    'I do not look or type here.': '在这里我不看也不输入。',
    'Waiting for the Mac to be ready.': '正在等待 Mac 准备好。',
    'Leave the password field to resume.': '离开密码字段后即可恢复。',
    'I lost the safety signal': '我失去了安全信号',
    'Without it I cannot tell when you take over, so I stopped.':
      '没有它，我无法知道你何时接管，所以停下了。',
    'Resume comes back when the signal does.': '信号恢复后，“恢复”会重新出现。',
    'I lost the connection to the Mac': '我与 Mac 的连接断开了',
    'I stopped to be safe. If something was under way, check it in the app.':
      '为安全起见，我停下了。如果有操作正在进行，请在 App 中检查。',
    'Resume comes back when the connection does.': '连接恢复后，“恢复”会重新出现。',
    'This Mac is already in use': '这台 Mac 已在使用中',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      '另一个对话正在这台 Mac 上使用 Skyberga。我不会抢占别人的位置。',
    'You are using the Mac': '你正在使用 Mac',
    'I wait for you to finish. Ask again whenever you like.': '我会等你用完。随时可以再次提出。',
    'I do not act in this app': '我不在此 App 中操作',
    'This app is protected. Here I do not read the screen, point or act.':
      '此 App 受保护。在这里我不读取屏幕、不指向、也不操作。',
    'I captured nothing. You can still ask with text.': '我什么都没有截取。你仍可以用文字提问。',
    'Your own key is not responding': '你自己的密钥没有响应',
    'The key is missing.': '缺少密钥。',
    'TypeSafe refused the key.': 'TypeSafe 拒绝了密钥。',
    'TypeSafe did not answer.': 'TypeSafe 没有回应。',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      '我没有切换到 Mexerica Cloud：这只能由你决定。',
    'Mexerica Cloud is not responding': 'Mexerica Cloud 没有响应',
    'I did not use your own key: that choice is yours alone.':
      '我没有使用你自己的密钥：这只能由你决定。',
    'I carry on without Jev and stop when in doubt.':
      '我会在没有这项帮助的情况下继续，有疑问时就停下。',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      '要在相似的按钮之间选择，我需要发送屏幕上的按钮名称。否则，我只能依据这台 Mac 能判断的内容来决定。',
    'The approval expired': '批准已过期',
    'The approval is no longer valid': '批准已失效',
    'I could not go on': '我无法继续',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      '在这一步，窗口与我预期的不一致，所以我停在了这里。再次提出要求之前，请在 App 中检查。',
    'Action cancelled': '操作已取消',
    'I stopped before finishing. Check in the app whether something was left half done.':
      '我在完成之前停下了。请在 App 中检查是否有操作只做了一半。',
    'I could not act': '我无法操作',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      '控制 Mac 失败。请在 App 中检查是否有操作只做了一半。',
    'I could not confirm': '我无法确认',
    'I acted, but could not confirm the result. Check in the app before going on.':
      '我已操作，但无法确认结果。继续之前请在 App 中检查。',
    'That request is no longer valid': '该请求已失效',
    'The session changed while the request was on its way. Nothing was done.':
      '请求发送途中会话发生了变化。什么都没有执行。',
    '1 shown': '已指出 1 项',
    '{n} shown': '已指出 {n} 项',
    '1 done': '已完成 1 项',
    '{n} done': '已完成 {n} 项',
    '1 approved': '已批准 1 项',
    '{n} approved': '已批准 {n} 项',
    '1 cancelled': '已取消 1 项',
    '{n} cancelled': '已取消 {n} 项',
    'What happened in this session': '本次会话中发生的事',
    '1 action may have been left half done. Check it in the app.':
      '有 1 项操作可能只做了一半。请在 App 中检查。',
    '{n} actions may have been left half done. Check them in the app.':
      '有 {n} 项操作可能只做了一半。请在 App 中检查。',
    'Jev source: {source}, not responding': '快速决策：{source}，没有响应',
    'Hold to talk': '按住说话',
    'Turn voice on in Settings › Voice': '在“设置 › 语音”中打开语音',
    'Turn it on in Settings › Skyberga': '在“设置 › Skyberga”中打开',
    Send: '发送',
    'Ask or tell Skyberga what to do': '向 Skyberga 提问或告诉它做什么',
    'Message to Skyberga': '发给 Skyberga 的消息',
    'Crop expired': '截图已过期',
    'Crop · {target}': '截图 · {target}',
    'Crop of the screen': '屏幕截图',
    Review: '检查',
    'Remove the crop': '移除截图',
    'Pending: review it before sending.': '待处理：发送前请检查。',
    'Protected · nothing here is captured': '受保护 · 这里的内容不会被截取',
    Protected: '受保护',
    'Pinned targets': '已固定的目标',
    '{n} of {max}': '{n}/{max}',
    '{n} of {max} targets pinned': '已固定 {n}/{max} 个目标',
    'Remove target {n}: {label}, in {app}': '移除目标 {n}：{label}，位于 {app}',
    'Clear the pinned targets': '清除已固定的目标',
    Clear: '清除',
    'Crop of target {n}': '目标 {n} 的截图',
    'That is the limit of {max} targets. Remove one to pin another.':
      '最多 {max} 个目标。移除一个才能固定另一个。',
    'Dragging an area · {w} × {h} pt': '正在拖选区域 · {w} × {h} pt',
    'That target was already gone.': '该目标早已不在固定列表中。',
    'I could not change the pinned targets. Nothing was changed.':
      '我无法更改已固定的目标。什么都没有改变。',
    'Answer from Skyberga': 'Skyberga 的回答',
    'About what you pointed at.': '关于你所指的内容。',
    Copy: '复制',
    Copied: '已复制',
    'Paste into the app': '粘贴到 App',
    Pasted: '已粘贴',
    'Open in the conversation': '在对话中打开',
    'I do not paste here: this app is protected.': '我不在这里粘贴：此 App 受保护。',
    'I do not paste: the window changed since your question.': '我不粘贴：你提问后窗口发生了变化。',
    'I do not paste: a password field is in focus.': '我不粘贴：密码字段处于焦点。',
    'I do not paste: the place it was meant for is gone.': '我不粘贴：原定的位置已不存在。',
    'I do not paste: pasting is not allowed in this place.': '我不粘贴：此处不允许粘贴。',
    'Nothing was pasted.': '什么都没有粘贴。',
    'This is no longer the current answer. Nothing was done.':
      '这已不是当前的回答。什么都没有执行。',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica 不允许在这里这样做。什么都没有执行。',
    'I could not reach Mexerica. Nothing was done.': '我无法连接到 Mexerica。什么都没有执行。',
    'Acting in the background in {app}': '正在后台操作 {app}',
    'the focus moved': '焦点已移动',
    'the value changed': '值已变化',
    'the selection changed': '所选内容已变化',
    'the state changed': '状态已变化',
    'the window changed': '窗口已变化',
    'the content changed': '内容已变化',
    'nothing changed': '没有任何变化',
    'the result could not be confirmed': '无法确认结果',
    'I pressed the control directly, without the mouse.': '我直接触发了控件，没有使用鼠标。',
    'I put the focus on the control directly, without the mouse.':
      '我直接把焦点放到控件上，没有使用鼠标。',
    'I put the text in the field directly, without the keyboard.':
      '我直接把文字放入字段，没有使用键盘。',
    'I set the value of the field directly, without the keyboard.':
      '我直接设置了字段的值，没有使用键盘。',
    'I confirmed on the control directly, without the keyboard.':
      '我直接在控件上确认，没有使用键盘。',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      '我只向该 App 发送了点击、按键或滚动，没有使用你的鼠标。',
    'I used the mouse and the keyboard of this Mac.': '我使用了这台 Mac 的鼠标和键盘。',
    'I pasted into the app.': '我已粘贴到 App 中。',
    'Checked: {seen}.': '已检查：{seen}。',
    'Checked.': '已检查。',
    'Nothing changed after the action.': '操作之后没有任何变化。',
    'I could not confirm the result.': '我无法确认结果。',
    'Not confirmed: {seen}.': '未确认：{seen}。',
    'Check it in the app before going on.': '继续之前请在 App 中检查。',
    'I did not switch to another source: that choice is yours alone.':
      '我没有切换到其他来源：这只能由你决定。',
    'Gemini Decisions has no key': '缺少 Google 密钥',
    'Google refused the Gemini key': 'Google 拒绝了 Gemini 密钥',
    'Gemini Decisions is not responding': 'Google Gemini 没有响应',
    'Gemini Decisions could not decide': 'Google Gemini 无法做出决定',
    'OpenAI Decisions has no key': '缺少 OpenAI 密钥',
    'OpenAI refused the key': 'OpenAI 拒绝了密钥',
    'OpenAI Decisions is not responding': 'OpenAI 没有响应',
    'OpenAI Decisions could not decide': 'OpenAI 无法做出决定',
    'Add a key in Settings, or choose another source there.':
      '在“设置”中添加密钥，或在那里选择其他来源。',
    'Check the key in Settings.': '请在“设置”中检查密钥。',
    'The answer did not come in a form I can trust, so I did not use it.':
      '回答的形式不可信，所以我没有使用。',
  },
  ja: {
    'Ready to help': 'いつでもお手伝いできます',
    'Looking at the screen': '画面を見ています',
    'Finding what you asked for.': '頼まれたものを探しています。',
    'Showing where to click': 'クリックする場所を示しています',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · 次の手順は「{target}」です。操作するのはあなたです。',
    'Acting in {app}': '{app} で操作しています',
    'Getting ready: {action}.': '準備中: {action}。',
    'Doing now: {action}.': '実行中: {action}。',
    'Checking the result: {action}.': '結果を確認中: {action}。',
    'Waiting for your approval': '承認を待っています',
    'Nothing happens without your yes.': 'あなたの承認なしには何も起こりません。',
    'Nothing has left this Mac yet.': 'まだ何もこの Mac から送られていません。',
    'Session ended': 'セッションが終了しました',
    'Nothing else will be done.': 'これ以上は何も行いません。',
    'You paused.': 'あなたが一時停止しました。',
    'You took over.': 'あなたが操作を引き継ぎました。',
    'You moved the mouse.': 'あなたがマウスを動かしました。',
    'You used the keyboard.': 'あなたがキーボードを使いました。',
    'You started pointing.': 'あなたが指し始めました。',
    'You finished pointing. I did not pick up where I left off.':
      '指し終わりました。中断したところからは再開していません。',
    'You pressed Esc.': 'あなたが Esc を押しました。',
    'Declined. Nothing was done.': '拒否しました。何も実行していません。',
    'Password field in focus': 'パスワード欄が選択されています',
    'I do not look or type here.': 'ここでは見ることも入力することもしません。',
    'Waiting for the Mac to be ready.': 'Mac の準備ができるのを待っています。',
    'Leave the password field to resume.': '再開するにはパスワード欄から離れてください。',
    'I lost the safety signal': '安全信号が途切れました',
    'Without it I cannot tell when you take over, so I stopped.':
      '信号がないと、あなたが操作を引き継いだことがわからないため、停止しました。',
    'Resume comes back when the signal does.': '信号が戻ると「再開」がまた使えます。',
    'I lost the connection to the Mac': 'Mac との接続が切れました',
    'I stopped to be safe. If something was under way, check it in the app.':
      '安全のため停止しました。実行中の操作があった場合は、アプリで確認してください。',
    'Resume comes back when the connection does.': '接続が戻ると「再開」がまた使えます。',
    'This Mac is already in use': 'この Mac はすでに使用中です',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      '別の会話がこの Mac で Skyberga を使っています。割り込みはしません。',
    'You are using the Mac': 'あなたが Mac を使っています',
    'I wait for you to finish. Ask again whenever you like.':
      '終わるまで待ちます。いつでもまた頼んでください。',
    'I do not act in this app': 'このアプリでは操作しません',
    'This app is protected. Here I do not read the screen, point or act.':
      'このアプリは保護されています。ここでは画面を読まず、指し示さず、操作もしません。',
    'I captured nothing. You can still ask with text.':
      '何も取り込んでいません。文字での質問はできます。',
    'Your own key is not responding': 'あなたのキーが応答していません',
    'The key is missing.': 'キーがありません。',
    'TypeSafe refused the key.': 'TypeSafe がキーを拒否しました。',
    'TypeSafe did not answer.': 'TypeSafe が応答しませんでした。',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Mexerica Cloud には切り替えていません。決めるのはあなただけです。',
    'Mexerica Cloud is not responding': 'Mexerica Cloud が応答していません',
    'I did not use your own key: that choice is yours alone.':
      'あなたのキーは使っていません。決めるのはあなただけです。',
    'I carry on without Jev and stop when in doubt.': 'この補助なしで続け、迷ったら停止します。',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      '似たボタンから選ぶには、画面のボタン名を送る必要があります。送らない場合は、この Mac で判断できることだけで決めます。',
    'The approval expired': '承認の期限が切れました',
    'The approval is no longer valid': '承認は無効になりました',
    'I could not go on': '続けられませんでした',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'この手順でウインドウが想定と違っていたため、そこで止めました。もう一度依頼する前にアプリで確認してください。',
    'Action cancelled': '操作をキャンセルしました',
    'I stopped before finishing. Check in the app whether something was left half done.':
      '終わる前に停止しました。途中のままの操作がないか、アプリで確認してください。',
    'I could not act': '操作できませんでした',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Mac の操作に失敗しました。途中のままの操作がないか、アプリで確認してください。',
    'I could not confirm': '確認できませんでした',
    'I acted, but could not confirm the result. Check in the app before going on.':
      '操作しましたが、結果を確認できませんでした。続ける前にアプリで確認してください。',
    'That request is no longer valid': 'その依頼は無効になりました',
    'The session changed while the request was on its way. Nothing was done.':
      '依頼が届く間にセッションが変わりました。何も実行していません。',
    '1 shown': '1 件表示',
    '{n} shown': '{n} 件表示',
    '1 done': '1 件完了',
    '{n} done': '{n} 件完了',
    '1 approved': '1 件承認',
    '{n} approved': '{n} 件承認',
    '1 cancelled': '1 件キャンセル',
    '{n} cancelled': '{n} 件キャンセル',
    'What happened in this session': 'このセッションで行ったこと',
    '1 action may have been left half done. Check it in the app.':
      '1 件の操作が途中で終わっている可能性があります。アプリで確認してください。',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} 件の操作が途中で終わっている可能性があります。アプリで確認してください。',
    'Jev source: {source}, not responding': 'クイック判断: {source}、応答なし',
    'Hold to talk': '押したまま話す',
    'Turn voice on in Settings › Voice': '「設定 › 音声」で音声をオンにしてください',
    'Turn it on in Settings › Skyberga': '「設定 › Skyberga」でオンにしてください',
    Send: '送信',
    'Ask or tell Skyberga what to do': 'Skyberga に質問や頼みごとを書く',
    'Message to Skyberga': 'Skyberga へのメッセージ',
    'Crop expired': '切り抜きの期限が切れました',
    'Crop · {target}': '切り抜き · {target}',
    'Crop of the screen': '画面の切り抜き',
    Review: '確認',
    'Remove the crop': '切り抜きを外す',
    'Pending: review it before sending.': '保留中: 送信前に確認してください。',
    'Protected · nothing here is captured': '保護中 · ここは何も取り込みません',
    Protected: '保護中',
    'Pinned targets': 'ピン留めした対象',
    '{n} of {max}': '{n}/{max}',
    '{n} of {max} targets pinned': '{max} 件中 {n} 件の対象をピン留め',
    'Remove target {n}: {label}, in {app}': '対象 {n} を外す: {label}（{app}）',
    'Clear the pinned targets': 'ピン留めした対象を消去',
    Clear: '消去',
    'Crop of target {n}': '対象 {n} の切り抜き',
    'That is the limit of {max} targets. Remove one to pin another.':
      '対象は {max} 件までです。ほかをピン留めするには 1 件外してください。',
    'Dragging an area · {w} × {h} pt': '範囲をドラッグ中 · {w} × {h} pt',
    'That target was already gone.': 'その対象はすでにピン留めされていませんでした。',
    'I could not change the pinned targets. Nothing was changed.':
      'ピン留めした対象を変更できませんでした。何も変わっていません。',
    'Answer from Skyberga': 'Skyberga の回答',
    'About what you pointed at.': 'あなたが指したものについて。',
    Copy: 'コピー',
    Copied: 'コピーしました',
    'Paste into the app': 'アプリに貼り付け',
    Pasted: '貼り付けました',
    'Open in the conversation': '会話で開く',
    'I do not paste here: this app is protected.':
      'ここには貼り付けません。このアプリは保護されています。',
    'I do not paste: the window changed since your question.':
      '貼り付けません。質問のあとにウインドウが変わりました。',
    'I do not paste: a password field is in focus.':
      '貼り付けません。パスワード欄が選択されています。',
    'I do not paste: the place it was meant for is gone.':
      '貼り付けません。貼り付け先がなくなりました。',
    'I do not paste: pasting is not allowed in this place.':
      '貼り付けません。この場所では貼り付けが許可されていません。',
    'Nothing was pasted.': '何も貼り付けていません。',
    'This is no longer the current answer. Nothing was done.':
      'これは現在の回答ではありません。何も実行していません。',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica はここでこの操作を許可していません。何も実行していません。',
    'I could not reach Mexerica. Nothing was done.':
      'Mexerica に接続できませんでした。何も実行していません。',
    'Acting in the background in {app}': '{app} でバックグラウンド操作中',
    'the focus moved': 'フォーカスが移動しました',
    'the value changed': '値が変わりました',
    'the selection changed': '選択が変わりました',
    'the state changed': '状態が変わりました',
    'the window changed': 'ウインドウが変わりました',
    'the content changed': '内容が変わりました',
    'nothing changed': '何も変わりませんでした',
    'the result could not be confirmed': '結果を確認できませんでした',
    'I pressed the control directly, without the mouse.':
      'マウスを使わず、直接コントロールを操作しました。',
    'I put the focus on the control directly, without the mouse.':
      'マウスを使わず、直接コントロールにフォーカスを合わせました。',
    'I put the text in the field directly, without the keyboard.':
      'キーボードを使わず、直接欄に文字を入れました。',
    'I set the value of the field directly, without the keyboard.':
      'キーボードを使わず、直接欄の値を設定しました。',
    'I confirmed on the control directly, without the keyboard.':
      'キーボードを使わず、直接コントロールで確定しました。',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'あなたのマウスを使わず、そのアプリだけにクリック、キー入力、スクロールを送りました。',
    'I used the mouse and the keyboard of this Mac.': 'この Mac のマウスとキーボードを使いました。',
    'I pasted into the app.': 'アプリに貼り付けました。',
    'Checked: {seen}.': '確認済み: {seen}。',
    'Checked.': '確認済み。',
    'Nothing changed after the action.': '操作のあと、何も変わりませんでした。',
    'I could not confirm the result.': '結果を確認できませんでした。',
    'Not confirmed: {seen}.': '未確認: {seen}。',
    'Check it in the app before going on.': '続ける前にアプリで確認してください。',
    'I did not switch to another source: that choice is yours alone.':
      '別の提供元には切り替えていません。決めるのはあなただけです。',
    'Gemini Decisions has no key': 'Google のキーがありません',
    'Google refused the Gemini key': 'Google が Gemini のキーを拒否しました',
    'Gemini Decisions is not responding': 'Google Gemini が応答していません',
    'Gemini Decisions could not decide': 'Google Gemini は判断できませんでした',
    'OpenAI Decisions has no key': 'OpenAI のキーがありません',
    'OpenAI refused the key': 'OpenAI がキーを拒否しました',
    'OpenAI Decisions is not responding': 'OpenAI が応答していません',
    'OpenAI Decisions could not decide': 'OpenAI は判断できませんでした',
    'Add a key in Settings, or choose another source there.':
      '「設定」でキーを追加するか、別の提供元を選んでください。',
    'Check the key in Settings.': '「設定」でキーを確認してください。',
    'The answer did not come in a form I can trust, so I did not use it.':
      '信頼できる形の回答ではなかったため、使いませんでした。',
  },
  ko: {
    'Ready to help': '도울 준비가 됐습니다',
    'Looking at the screen': '화면을 보는 중',
    'Finding what you asked for.': '요청한 것을 찾는 중입니다.',
    'Showing where to click': '클릭할 곳을 보여주는 중',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · 다음 단계는 “{target}”입니다. 직접 하시면 됩니다.',
    'Acting in {app}': '{app}에서 조작 중',
    'Getting ready: {action}.': '준비 중: {action}.',
    'Doing now: {action}.': '실행 중: {action}.',
    'Checking the result: {action}.': '결과 확인 중: {action}.',
    'Waiting for your approval': '승인을 기다리는 중',
    'Nothing happens without your yes.': '승인 없이는 아무 일도 일어나지 않습니다.',
    'Nothing has left this Mac yet.': '아직 이 Mac에서 나간 것은 없습니다.',
    'Session ended': '세션이 끝났습니다',
    'Nothing else will be done.': '더 이상 아무것도 하지 않습니다.',
    'You paused.': '직접 일시 정지했습니다.',
    'You took over.': '직접 조작을 넘겨받았습니다.',
    'You moved the mouse.': '마우스를 움직였습니다.',
    'You used the keyboard.': '키보드를 사용했습니다.',
    'You started pointing.': '가리키기를 시작했습니다.',
    'You finished pointing. I did not pick up where I left off.':
      '가리키기를 마쳤습니다. 멈춘 곳부터 이어서 하지 않았습니다.',
    'You pressed Esc.': 'Esc를 눌렀습니다.',
    'Declined. Nothing was done.': '거절했습니다. 아무것도 하지 않았습니다.',
    'Password field in focus': '비밀번호 필드가 선택됨',
    'I do not look or type here.': '여기서는 보지도 입력하지도 않습니다.',
    'Waiting for the Mac to be ready.': 'Mac이 준비되기를 기다리는 중입니다.',
    'Leave the password field to resume.': '재개하려면 비밀번호 필드에서 나가세요.',
    'I lost the safety signal': '안전 신호가 끊겼습니다',
    'Without it I cannot tell when you take over, so I stopped.':
      '신호가 없으면 언제 직접 조작하시는지 알 수 없어 멈췄습니다.',
    'Resume comes back when the signal does.': '신호가 돌아오면 재개를 다시 쓸 수 있습니다.',
    'I lost the connection to the Mac': 'Mac과의 연결이 끊겼습니다',
    'I stopped to be safe. If something was under way, check it in the app.':
      '안전을 위해 멈췄습니다. 진행 중이던 작업이 있으면 앱에서 확인하세요.',
    'Resume comes back when the connection does.': '연결이 돌아오면 재개를 다시 쓸 수 있습니다.',
    'This Mac is already in use': '이 Mac은 이미 사용 중입니다',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      '다른 대화가 이 Mac에서 Skyberga를 사용 중입니다. 다른 차례를 빼앗지 않습니다.',
    'You are using the Mac': 'Mac을 사용하고 계십니다',
    'I wait for you to finish. Ask again whenever you like.':
      '끝날 때까지 기다리겠습니다. 언제든 다시 요청하세요.',
    'I do not act in this app': '이 앱에서는 조작하지 않습니다',
    'This app is protected. Here I do not read the screen, point or act.':
      '이 앱은 보호되어 있습니다. 여기서는 화면을 읽거나 가리키거나 조작하지 않습니다.',
    'I captured nothing. You can still ask with text.':
      '아무것도 캡처하지 않았습니다. 텍스트로는 질문할 수 있습니다.',
    'Your own key is not responding': '내 키가 응답하지 않습니다',
    'The key is missing.': '키가 없습니다.',
    'TypeSafe refused the key.': 'TypeSafe가 키를 거부했습니다.',
    'TypeSafe did not answer.': 'TypeSafe가 응답하지 않았습니다.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Mexerica Cloud로 바꾸지 않았습니다. 그 선택은 직접 하셔야 합니다.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud가 응답하지 않습니다',
    'I did not use your own key: that choice is yours alone.':
      '내 키를 사용하지 않았습니다. 그 선택은 직접 하셔야 합니다.',
    'I carry on without Jev and stop when in doubt.':
      '이 도움 없이 계속하고, 확실하지 않으면 멈춥니다.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      '비슷한 버튼 중에서 고르려면 화면의 버튼 이름을 보내야 합니다. 보내지 않으면 이 Mac이 판단할 수 있는 것만으로 정합니다.',
    'The approval expired': '승인이 만료되었습니다',
    'The approval is no longer valid': '승인이 더 이상 유효하지 않습니다',
    'I could not go on': '계속하지 못했습니다',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      '이 단계에서 창이 예상과 달라 거기서 멈췄습니다. 다시 요청하기 전에 앱에서 확인하세요.',
    'Action cancelled': '작업이 취소되었습니다',
    'I stopped before finishing. Check in the app whether something was left half done.':
      '끝내기 전에 멈췄습니다. 하다 만 작업이 있는지 앱에서 확인하세요.',
    'I could not act': '조작하지 못했습니다',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Mac을 제어하지 못했습니다. 하다 만 작업이 있는지 앱에서 확인하세요.',
    'I could not confirm': '확인하지 못했습니다',
    'I acted, but could not confirm the result. Check in the app before going on.':
      '조작했지만 결과를 확인하지 못했습니다. 계속하기 전에 앱에서 확인하세요.',
    'That request is no longer valid': '그 요청은 더 이상 유효하지 않습니다',
    'The session changed while the request was on its way. Nothing was done.':
      '요청이 전달되는 동안 세션이 바뀌었습니다. 아무것도 하지 않았습니다.',
    '1 shown': '1개 표시함',
    '{n} shown': '{n}개 표시함',
    '1 done': '1개 완료',
    '{n} done': '{n}개 완료',
    '1 approved': '1개 승인됨',
    '{n} approved': '{n}개 승인됨',
    '1 cancelled': '1개 취소됨',
    '{n} cancelled': '{n}개 취소됨',
    'What happened in this session': '이 세션에서 있었던 일',
    '1 action may have been left half done. Check it in the app.':
      '작업 1개가 하다 만 상태일 수 있습니다. 앱에서 확인하세요.',
    '{n} actions may have been left half done. Check them in the app.':
      '작업 {n}개가 하다 만 상태일 수 있습니다. 앱에서 확인하세요.',
    'Jev source: {source}, not responding': '빠른 판단: {source}, 응답 없음',
    'Hold to talk': '누른 채 말하기',
    'Turn voice on in Settings › Voice': '설정 › 음성에서 음성을 켜세요',
    'Turn it on in Settings › Skyberga': '설정 › Skyberga에서 켜세요',
    Send: '보내기',
    'Ask or tell Skyberga what to do': 'Skyberga에게 묻거나 할 일을 말하세요',
    'Message to Skyberga': 'Skyberga에게 보내는 메시지',
    'Crop expired': '잘라낸 이미지가 만료됨',
    'Crop · {target}': '잘라낸 이미지 · {target}',
    'Crop of the screen': '화면에서 잘라낸 이미지',
    Review: '확인',
    'Remove the crop': '잘라낸 이미지 제거',
    'Pending: review it before sending.': '대기 중: 보내기 전에 확인하세요.',
    'Protected · nothing here is captured': '보호됨 · 여기서는 아무것도 캡처하지 않습니다',
    Protected: '보호됨',
    'Pinned targets': '고정한 대상',
    '{n} of {max}': '{n}/{max}',
    '{n} of {max} targets pinned': '대상 {max}개 중 {n}개 고정됨',
    'Remove target {n}: {label}, in {app}': '대상 {n} 제거: {label}, {app}',
    'Clear the pinned targets': '고정한 대상 지우기',
    Clear: '지우기',
    'Crop of target {n}': '대상 {n}의 잘라낸 이미지',
    'That is the limit of {max} targets. Remove one to pin another.':
      '대상은 {max}개까지입니다. 다른 것을 고정하려면 하나를 제거하세요.',
    'Dragging an area · {w} × {h} pt': '영역을 드래그하는 중 · {w} × {h} pt',
    'That target was already gone.': '그 대상은 이미 고정되어 있지 않았습니다.',
    'I could not change the pinned targets. Nothing was changed.':
      '고정한 대상을 바꾸지 못했습니다. 바뀐 것은 없습니다.',
    'Answer from Skyberga': 'Skyberga의 답변',
    'About what you pointed at.': '가리킨 것에 대한 답변입니다.',
    Copy: '복사',
    Copied: '복사됨',
    'Paste into the app': '앱에 붙여넣기',
    Pasted: '붙여넣음',
    'Open in the conversation': '대화에서 열기',
    'I do not paste here: this app is protected.':
      '여기에는 붙여넣지 않습니다. 이 앱은 보호되어 있습니다.',
    'I do not paste: the window changed since your question.':
      '붙여넣지 않습니다. 질문한 뒤 윈도우가 바뀌었습니다.',
    'I do not paste: a password field is in focus.':
      '붙여넣지 않습니다. 비밀번호 필드가 선택되어 있습니다.',
    'I do not paste: the place it was meant for is gone.':
      '붙여넣지 않습니다. 붙여넣을 곳이 사라졌습니다.',
    'I do not paste: pasting is not allowed in this place.':
      '붙여넣지 않습니다. 이곳에는 붙여넣기가 허용되지 않습니다.',
    'Nothing was pasted.': '아무것도 붙여넣지 않았습니다.',
    'This is no longer the current answer. Nothing was done.':
      '더 이상 현재 답변이 아닙니다. 아무것도 하지 않았습니다.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica가 여기서는 허용하지 않습니다. 아무것도 하지 않았습니다.',
    'I could not reach Mexerica. Nothing was done.':
      'Mexerica에 연결하지 못했습니다. 아무것도 하지 않았습니다.',
    'Acting in the background in {app}': '{app}에서 백그라운드로 조작 중',
    'the focus moved': '포커스가 옮겨졌습니다',
    'the value changed': '값이 바뀌었습니다',
    'the selection changed': '선택이 바뀌었습니다',
    'the state changed': '상태가 바뀌었습니다',
    'the window changed': '윈도우가 바뀌었습니다',
    'the content changed': '내용이 바뀌었습니다',
    'nothing changed': '바뀐 것이 없습니다',
    'the result could not be confirmed': '결과를 확인할 수 없었습니다',
    'I pressed the control directly, without the mouse.': '마우스 없이 컨트롤을 직접 작동했습니다.',
    'I put the focus on the control directly, without the mouse.':
      '마우스 없이 컨트롤에 직접 포커스를 맞췄습니다.',
    'I put the text in the field directly, without the keyboard.':
      '키보드 없이 필드에 직접 텍스트를 넣었습니다.',
    'I set the value of the field directly, without the keyboard.':
      '키보드 없이 필드 값을 직접 설정했습니다.',
    'I confirmed on the control directly, without the keyboard.':
      '키보드 없이 컨트롤에서 직접 확인했습니다.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      '내 마우스를 쓰지 않고 그 앱에만 클릭, 키 입력, 스크롤을 보냈습니다.',
    'I used the mouse and the keyboard of this Mac.': '이 Mac의 마우스와 키보드를 사용했습니다.',
    'I pasted into the app.': '앱에 붙여넣었습니다.',
    'Checked: {seen}.': '확인함: {seen}.',
    'Checked.': '확인함.',
    'Nothing changed after the action.': '작업 후 바뀐 것이 없습니다.',
    'I could not confirm the result.': '결과를 확인하지 못했습니다.',
    'Not confirmed: {seen}.': '확인되지 않음: {seen}.',
    'Check it in the app before going on.': '계속하기 전에 앱에서 확인하세요.',
    'I did not switch to another source: that choice is yours alone.':
      '다른 소스로 바꾸지 않았습니다. 그 선택은 직접 하셔야 합니다.',
    'Gemini Decisions has no key': 'Google 키가 없습니다',
    'Google refused the Gemini key': 'Google이 Gemini 키를 거부했습니다',
    'Gemini Decisions is not responding': 'Google Gemini가 응답하지 않습니다',
    'Gemini Decisions could not decide': 'Google Gemini가 판단하지 못했습니다',
    'OpenAI Decisions has no key': 'OpenAI 키가 없습니다',
    'OpenAI refused the key': 'OpenAI가 키를 거부했습니다',
    'OpenAI Decisions is not responding': 'OpenAI가 응답하지 않습니다',
    'OpenAI Decisions could not decide': 'OpenAI가 판단하지 못했습니다',
    'Add a key in Settings, or choose another source there.':
      '설정에서 키를 추가하거나 다른 소스를 고르세요.',
    'Check the key in Settings.': '설정에서 키를 확인하세요.',
    'The answer did not come in a form I can trust, so I did not use it.':
      '믿을 수 있는 형태의 답변이 아니어서 사용하지 않았습니다.',
  },
  th: {
    'Ready to help': 'พร้อมช่วยเหลือ',
    'Looking at the screen': 'กำลังดูหน้าจอ',
    'Finding what you asked for.': 'กำลังหาสิ่งที่คุณขอ',
    'Showing where to click': 'กำลังแสดงจุดที่ต้องคลิก',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · ขั้นตอนถัดไปคือ “{target}” คุณเป็นคนทำเอง',
    'Acting in {app}': 'กำลังลงมือทำใน {app}',
    'Getting ready: {action}.': 'กำลังเตรียม: {action}',
    'Doing now: {action}.': 'กำลังทำ: {action}',
    'Checking the result: {action}.': 'กำลังตรวจสอบผลลัพธ์: {action}',
    'Waiting for your approval': 'กำลังรอการอนุมัติจากคุณ',
    'Nothing happens without your yes.': 'จะไม่มีอะไรเกิดขึ้นหากคุณไม่ตกลง',
    'Nothing has left this Mac yet.': 'ยังไม่มีอะไรถูกส่งออกจาก Mac เครื่องนี้',
    'Session ended': 'เซสชันสิ้นสุดแล้ว',
    'Nothing else will be done.': 'จะไม่ทำอะไรต่ออีก',
    'You paused.': 'คุณหยุดชั่วคราว',
    'You took over.': 'คุณเข้าควบคุมเอง',
    'You moved the mouse.': 'คุณขยับเมาส์',
    'You used the keyboard.': 'คุณใช้แป้นพิมพ์',
    'You started pointing.': 'คุณเริ่มชี้',
    'You finished pointing. I did not pick up where I left off.':
      'คุณชี้เสร็จแล้ว ฉันไม่ได้ทำต่อจากจุดที่ค้างไว้',
    'You pressed Esc.': 'คุณกด Esc',
    'Declined. Nothing was done.': 'ปฏิเสธแล้ว ไม่ได้ทำอะไร',
    'Password field in focus': 'ช่องรหัสผ่านกำลังใช้งานอยู่',
    'I do not look or type here.': 'ที่นี่ฉันไม่ดูและไม่พิมพ์',
    'Waiting for the Mac to be ready.': 'กำลังรอให้ Mac พร้อม',
    'Leave the password field to resume.': 'ออกจากช่องรหัสผ่านเพื่อทำต่อ',
    'I lost the safety signal': 'สัญญาณความปลอดภัยขาดหาย',
    'Without it I cannot tell when you take over, so I stopped.':
      'หากไม่มีสัญญาณ ฉันจะไม่รู้ว่าคุณเข้าควบคุมเมื่อใด จึงหยุดไว้',
    'Resume comes back when the signal does.': 'ปุ่มทำต่อจะกลับมาเมื่อสัญญาณกลับมา',
    'I lost the connection to the Mac': 'การเชื่อมต่อกับ Mac ขาดหาย',
    'I stopped to be safe. If something was under way, check it in the app.':
      'ฉันหยุดเพื่อความปลอดภัย หากมีอะไรกำลังทำอยู่ ให้ตรวจสอบในแอป',
    'Resume comes back when the connection does.': 'ปุ่มทำต่อจะกลับมาเมื่อเชื่อมต่อได้อีกครั้ง',
    'This Mac is already in use': 'Mac เครื่องนี้มีการใช้งานอยู่แล้ว',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'การสนทนาอื่นกำลังใช้ Skyberga บน Mac เครื่องนี้ ฉันไม่แย่งคิวของใคร',
    'You are using the Mac': 'คุณกำลังใช้ Mac อยู่',
    'I wait for you to finish. Ask again whenever you like.':
      'ฉันจะรอให้คุณทำเสร็จ ขอใหม่ได้ทุกเมื่อ',
    'I do not act in this app': 'ฉันไม่ลงมือทำในแอปนี้',
    'This app is protected. Here I do not read the screen, point or act.':
      'แอปนี้ได้รับการป้องกัน ที่นี่ฉันไม่อ่านหน้าจอ ไม่ชี้ และไม่ลงมือทำ',
    'I captured nothing. You can still ask with text.':
      'ฉันไม่ได้จับภาพอะไรไว้ คุณยังถามด้วยข้อความได้',
    'Your own key is not responding': 'คีย์ของคุณไม่ตอบสนอง',
    'The key is missing.': 'ไม่มีคีย์',
    'TypeSafe refused the key.': 'TypeSafe ปฏิเสธคีย์',
    'TypeSafe did not answer.': 'TypeSafe ไม่ตอบ',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'ฉันไม่ได้เปลี่ยนไปใช้ Mexerica Cloud คุณเท่านั้นที่เลือกได้',
    'Mexerica Cloud is not responding': 'Mexerica Cloud ไม่ตอบสนอง',
    'I did not use your own key: that choice is yours alone.':
      'ฉันไม่ได้ใช้คีย์ของคุณ คุณเท่านั้นที่เลือกได้',
    'I carry on without Jev and stop when in doubt.':
      'ฉันทำต่อโดยไม่ใช้ตัวช่วยนี้ และจะหยุดเมื่อไม่แน่ใจ',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'หากต้องเลือกระหว่างปุ่มที่คล้ายกัน ฉันต้องส่งชื่อปุ่มบนหน้าจอ ถ้าไม่ส่ง ฉันจะตัดสินใจจากสิ่งที่ Mac เครื่องนี้ระบุได้เท่านั้น',
    'The approval expired': 'การอนุมัติหมดอายุแล้ว',
    'The approval is no longer valid': 'การอนุมัติใช้ไม่ได้แล้ว',
    'I could not go on': 'ฉันทำต่อไม่ได้',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'ในขั้นตอนนี้หน้าต่างไม่เป็นอย่างที่ฉันคาดไว้ ฉันจึงหยุดตรงนั้น ตรวจสอบในแอปก่อนขออีกครั้ง',
    'Action cancelled': 'ยกเลิกการทำงานแล้ว',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'ฉันหยุดก่อนทำเสร็จ ตรวจสอบในแอปว่ามีอะไรค้างไว้ครึ่งทางหรือไม่',
    'I could not act': 'ฉันลงมือทำไม่ได้',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'ควบคุม Mac ไม่สำเร็จ ตรวจสอบในแอปว่ามีอะไรค้างไว้ครึ่งทางหรือไม่',
    'I could not confirm': 'ฉันยืนยันไม่ได้',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'ฉันทำแล้ว แต่ยืนยันผลลัพธ์ไม่ได้ ตรวจสอบในแอปก่อนทำต่อ',
    'That request is no longer valid': 'คำขอนั้นใช้ไม่ได้แล้ว',
    'The session changed while the request was on its way. Nothing was done.':
      'เซสชันเปลี่ยนไประหว่างส่งคำขอ ไม่ได้ทำอะไร',
    '1 shown': 'แสดงแล้ว 1 รายการ',
    '{n} shown': 'แสดงแล้ว {n} รายการ',
    '1 done': 'ทำแล้ว 1 รายการ',
    '{n} done': 'ทำแล้ว {n} รายการ',
    '1 approved': 'อนุมัติแล้ว 1 รายการ',
    '{n} approved': 'อนุมัติแล้ว {n} รายการ',
    '1 cancelled': 'ยกเลิกแล้ว 1 รายการ',
    '{n} cancelled': 'ยกเลิกแล้ว {n} รายการ',
    'What happened in this session': 'สิ่งที่เกิดขึ้นในเซสชันนี้',
    '1 action may have been left half done. Check it in the app.':
      'อาจมี 1 การทำงานที่ค้างไว้ครึ่งทาง ตรวจสอบในแอป',
    '{n} actions may have been left half done. Check them in the app.':
      'อาจมี {n} การทำงานที่ค้างไว้ครึ่งทาง ตรวจสอบในแอป',
    'Jev source: {source}, not responding': 'การตัดสินใจด่วน: {source} ไม่ตอบสนอง',
    'Hold to talk': 'กดค้างเพื่อพูด',
    'Turn voice on in Settings › Voice': 'เปิดเสียงในการตั้งค่า › เสียง',
    'Turn it on in Settings › Skyberga': 'เปิดในการตั้งค่า › Skyberga',
    Send: 'ส่ง',
    'Ask or tell Skyberga what to do': 'ถามหรือบอก Skyberga ว่าต้องทำอะไร',
    'Message to Skyberga': 'ข้อความถึง Skyberga',
    'Crop expired': 'ภาพที่ตัดหมดอายุแล้ว',
    'Crop · {target}': 'ภาพที่ตัด · {target}',
    'Crop of the screen': 'ภาพที่ตัดจากหน้าจอ',
    Review: 'ตรวจดู',
    'Remove the crop': 'เอาภาพที่ตัดออก',
    'Pending: review it before sending.': 'รอดำเนินการ: ตรวจดูก่อนส่ง',
    'Protected · nothing here is captured': 'ได้รับการป้องกัน · ไม่มีการจับภาพใดๆ ที่นี่',
    Protected: 'ได้รับการป้องกัน',
    'Pinned targets': 'เป้าหมายที่ปักหมุด',
    '{n} of {max}': '{n} จาก {max}',
    '{n} of {max} targets pinned': 'ปักหมุดแล้ว {n} จาก {max} เป้าหมาย',
    'Remove target {n}: {label}, in {app}': 'เอาเป้าหมาย {n} ออก: {label} ใน {app}',
    'Clear the pinned targets': 'ล้างเป้าหมายที่ปักหมุด',
    Clear: 'ล้าง',
    'Crop of target {n}': 'ภาพที่ตัดของเป้าหมาย {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'ปักหมุดได้สูงสุด {max} เป้าหมาย เอาออกหนึ่งรายการเพื่อปักหมุดรายการอื่น',
    'Dragging an area · {w} × {h} pt': 'กำลังลากพื้นที่ · {w} × {h} pt',
    'That target was already gone.': 'เป้าหมายนั้นไม่ได้ปักหมุดอยู่แล้ว',
    'I could not change the pinned targets. Nothing was changed.':
      'ฉันเปลี่ยนเป้าหมายที่ปักหมุดไม่ได้ ไม่มีอะไรเปลี่ยนแปลง',
    'Answer from Skyberga': 'คำตอบจาก Skyberga',
    'About what you pointed at.': 'เกี่ยวกับสิ่งที่คุณชี้',
    Copy: 'คัดลอก',
    Copied: 'คัดลอกแล้ว',
    'Paste into the app': 'วางในแอป',
    Pasted: 'วางแล้ว',
    'Open in the conversation': 'เปิดในการสนทนา',
    'I do not paste here: this app is protected.': 'ฉันไม่วางที่นี่ เพราะแอปนี้ได้รับการป้องกัน',
    'I do not paste: the window changed since your question.':
      'ฉันไม่วาง เพราะหน้าต่างเปลี่ยนไปหลังจากคุณถาม',
    'I do not paste: a password field is in focus.': 'ฉันไม่วาง เพราะช่องรหัสผ่านกำลังใช้งานอยู่',
    'I do not paste: the place it was meant for is gone.':
      'ฉันไม่วาง เพราะตำแหน่งปลายทางไม่อยู่แล้ว',
    'I do not paste: pasting is not allowed in this place.':
      'ฉันไม่วาง เพราะไม่อนุญาตให้วางในตำแหน่งนี้',
    'Nothing was pasted.': 'ไม่ได้วางอะไร',
    'This is no longer the current answer. Nothing was done.':
      'นี่ไม่ใช่คำตอบปัจจุบันแล้ว ไม่ได้ทำอะไร',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica ไม่อนุญาตให้ทำสิ่งนี้ที่นี่ ไม่ได้ทำอะไร',
    'I could not reach Mexerica. Nothing was done.': 'ฉันติดต่อ Mexerica ไม่ได้ ไม่ได้ทำอะไร',
    'Acting in the background in {app}': 'กำลังลงมือทำเบื้องหลังใน {app}',
    'the focus moved': 'โฟกัสย้ายตำแหน่ง',
    'the value changed': 'ค่าเปลี่ยนไป',
    'the selection changed': 'ส่วนที่เลือกเปลี่ยนไป',
    'the state changed': 'สถานะเปลี่ยนไป',
    'the window changed': 'หน้าต่างเปลี่ยนไป',
    'the content changed': 'เนื้อหาเปลี่ยนไป',
    'nothing changed': 'ไม่มีอะไรเปลี่ยนแปลง',
    'the result could not be confirmed': 'ยืนยันผลลัพธ์ไม่ได้',
    'I pressed the control directly, without the mouse.': 'ฉันกดตัวควบคุมโดยตรง โดยไม่ใช้เมาส์',
    'I put the focus on the control directly, without the mouse.':
      'ฉันวางโฟกัสที่ตัวควบคุมโดยตรง โดยไม่ใช้เมาส์',
    'I put the text in the field directly, without the keyboard.':
      'ฉันใส่ข้อความลงในช่องโดยตรง โดยไม่ใช้แป้นพิมพ์',
    'I set the value of the field directly, without the keyboard.':
      'ฉันตั้งค่าของช่องโดยตรง โดยไม่ใช้แป้นพิมพ์',
    'I confirmed on the control directly, without the keyboard.':
      'ฉันยืนยันที่ตัวควบคุมโดยตรง โดยไม่ใช้แป้นพิมพ์',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'ฉันส่งการคลิก การกดแป้น หรือการเลื่อนไปยังแอปนั้นเท่านั้น โดยไม่ใช้เมาส์ของคุณ',
    'I used the mouse and the keyboard of this Mac.': 'ฉันใช้เมาส์และแป้นพิมพ์ของ Mac เครื่องนี้',
    'I pasted into the app.': 'ฉันวางลงในแอปแล้ว',
    'Checked: {seen}.': 'ตรวจสอบแล้ว: {seen}',
    'Checked.': 'ตรวจสอบแล้ว',
    'Nothing changed after the action.': 'ไม่มีอะไรเปลี่ยนแปลงหลังการทำงาน',
    'I could not confirm the result.': 'ฉันยืนยันผลลัพธ์ไม่ได้',
    'Not confirmed: {seen}.': 'ยังไม่ยืนยัน: {seen}',
    'Check it in the app before going on.': 'ตรวจสอบในแอปก่อนทำต่อ',
    'I did not switch to another source: that choice is yours alone.':
      'ฉันไม่ได้เปลี่ยนไปใช้แหล่งอื่น คุณเท่านั้นที่เลือกได้',
    'Gemini Decisions has no key': 'ไม่มีคีย์ของ Google',
    'Google refused the Gemini key': 'Google ปฏิเสธคีย์ Gemini',
    'Gemini Decisions is not responding': 'Google Gemini ไม่ตอบสนอง',
    'Gemini Decisions could not decide': 'Google Gemini ตัดสินใจไม่ได้',
    'OpenAI Decisions has no key': 'ไม่มีคีย์ของ OpenAI',
    'OpenAI refused the key': 'OpenAI ปฏิเสธคีย์',
    'OpenAI Decisions is not responding': 'OpenAI ไม่ตอบสนอง',
    'OpenAI Decisions could not decide': 'OpenAI ตัดสินใจไม่ได้',
    'Add a key in Settings, or choose another source there.':
      'เพิ่มคีย์ในการตั้งค่า หรือเลือกแหล่งอื่นที่นั่น',
    'Check the key in Settings.': 'ตรวจสอบคีย์ในการตั้งค่า',
    'The answer did not come in a form I can trust, so I did not use it.':
      'คำตอบไม่ได้มาในรูปแบบที่ฉันเชื่อถือได้ จึงไม่ได้ใช้',
  },
  id: {
    'Ready to help': 'Siap membantu',
    'Looking at the screen': 'Melihat layar',
    'Finding what you asked for.': 'Mencari yang Anda minta.',
    'Showing where to click': 'Menunjukkan tempat mengeklik',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · langkah berikutnya “{target}”. Anda yang melakukannya.',
    'Acting in {app}': 'Bertindak di {app}',
    'Getting ready: {action}.': 'Menyiapkan: {action}.',
    'Doing now: {action}.': 'Sedang dilakukan: {action}.',
    'Checking the result: {action}.': 'Memeriksa hasil: {action}.',
    'Waiting for your approval': 'Menunggu persetujuan Anda',
    'Nothing happens without your yes.': 'Tidak ada yang terjadi tanpa persetujuan Anda.',
    'Nothing has left this Mac yet.': 'Belum ada yang keluar dari Mac ini.',
    'Session ended': 'Sesi berakhir',
    'Nothing else will be done.': 'Tidak ada lagi yang akan dilakukan.',
    'You paused.': 'Anda menjeda.',
    'You took over.': 'Anda mengambil alih.',
    'You moved the mouse.': 'Anda menggerakkan mouse.',
    'You used the keyboard.': 'Anda memakai keyboard.',
    'You started pointing.': 'Anda mulai menunjuk.',
    'You finished pointing. I did not pick up where I left off.':
      'Anda selesai menunjuk. Saya tidak melanjutkan dari tempat saya berhenti.',
    'You pressed Esc.': 'Anda menekan Esc.',
    'Declined. Nothing was done.': 'Ditolak. Tidak ada yang dilakukan.',
    'Password field in focus': 'Kolom kata sandi aktif',
    'I do not look or type here.': 'Di sini saya tidak melihat dan tidak mengetik.',
    'Waiting for the Mac to be ready.': 'Menunggu Mac siap.',
    'Leave the password field to resume.': 'Keluar dari kolom kata sandi untuk melanjutkan.',
    'I lost the safety signal': 'Saya kehilangan sinyal keamanan',
    'Without it I cannot tell when you take over, so I stopped.':
      'Tanpanya saya tidak tahu kapan Anda mengambil alih, jadi saya berhenti.',
    'Resume comes back when the signal does.': 'Lanjutkan muncul lagi saat sinyal kembali.',
    'I lost the connection to the Mac': 'Saya kehilangan koneksi ke Mac',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Saya berhenti demi keamanan. Jika ada yang sedang berjalan, periksa di app.',
    'Resume comes back when the connection does.': 'Lanjutkan muncul lagi saat koneksi kembali.',
    'This Mac is already in use': 'Mac ini sedang dipakai',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Percakapan lain sedang memakai Skyberga di Mac ini. Saya tidak menyerobot giliran siapa pun.',
    'You are using the Mac': 'Anda sedang memakai Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Saya menunggu Anda selesai. Minta lagi kapan saja.',
    'I do not act in this app': 'Saya tidak bertindak di app ini',
    'This app is protected. Here I do not read the screen, point or act.':
      'App ini dilindungi. Di sini saya tidak membaca layar, tidak menunjuk, dan tidak bertindak.',
    'I captured nothing. You can still ask with text.':
      'Saya tidak menangkap apa pun. Anda tetap bisa bertanya lewat teks.',
    'Your own key is not responding': 'Kunci Anda sendiri tidak merespons',
    'The key is missing.': 'Kunci belum ada.',
    'TypeSafe refused the key.': 'TypeSafe menolak kunci.',
    'TypeSafe did not answer.': 'TypeSafe tidak menjawab.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Saya tidak beralih ke Mexerica Cloud: pilihan itu hanya milik Anda.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud tidak merespons',
    'I did not use your own key: that choice is yours alone.':
      'Saya tidak memakai kunci Anda sendiri: pilihan itu hanya milik Anda.',
    'I carry on without Jev and stop when in doubt.':
      'Saya lanjut tanpa bantuan ini dan berhenti jika ragu.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Untuk memilih di antara tombol yang mirip, saya perlu mengirim nama tombol di layar. Tanpa itu, saya memutuskan hanya dengan yang bisa ditentukan Mac ini.',
    'The approval expired': 'Persetujuan kedaluwarsa',
    'The approval is no longer valid': 'Persetujuan tidak berlaku lagi',
    'I could not go on': 'Saya tidak bisa melanjutkan',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'Pada langkah ini jendelanya tidak seperti yang saya perkirakan, jadi saya berhenti di situ. Periksa di app sebelum meminta lagi.',
    'Action cancelled': 'Tindakan dibatalkan',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Saya berhenti sebelum selesai. Periksa di app apakah ada yang baru setengah jadi.',
    'I could not act': 'Saya tidak bisa bertindak',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Gagal mengendalikan Mac. Periksa di app apakah ada yang baru setengah jadi.',
    'I could not confirm': 'Saya tidak bisa memastikan',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Saya sudah bertindak, tetapi tidak bisa memastikan hasilnya. Periksa di app sebelum melanjutkan.',
    'That request is no longer valid': 'Permintaan itu tidak berlaku lagi',
    'The session changed while the request was on its way. Nothing was done.':
      'Sesi berubah saat permintaan sedang dikirim. Tidak ada yang dilakukan.',
    '1 shown': '1 ditunjukkan',
    '{n} shown': '{n} ditunjukkan',
    '1 done': '1 selesai',
    '{n} done': '{n} selesai',
    '1 approved': '1 disetujui',
    '{n} approved': '{n} disetujui',
    '1 cancelled': '1 dibatalkan',
    '{n} cancelled': '{n} dibatalkan',
    'What happened in this session': 'Yang terjadi dalam sesi ini',
    '1 action may have been left half done. Check it in the app.':
      '1 tindakan mungkin baru setengah jadi. Periksa di app.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} tindakan mungkin baru setengah jadi. Periksa di app.',
    'Jev source: {source}, not responding': 'Keputusan cepat: {source}, tidak merespons',
    'Hold to talk': 'Tahan untuk bicara',
    'Turn voice on in Settings › Voice': 'Aktifkan suara di Pengaturan › Suara',
    'Turn it on in Settings › Skyberga': 'Aktifkan di Pengaturan › Skyberga',
    Send: 'Kirim',
    'Ask or tell Skyberga what to do': 'Tanya atau beri tahu Skyberga apa yang harus dilakukan',
    'Message to Skyberga': 'Pesan untuk Skyberga',
    'Crop expired': 'Potongan gambar kedaluwarsa',
    'Crop · {target}': 'Potongan gambar · {target}',
    'Crop of the screen': 'Potongan gambar layar',
    Review: 'Periksa',
    'Remove the crop': 'Hapus potongan gambar',
    'Pending: review it before sending.': 'Tertunda: periksa sebelum mengirim.',
    'Protected · nothing here is captured': 'Dilindungi · tidak ada yang ditangkap di sini',
    Protected: 'Dilindungi',
    'Pinned targets': 'Target yang disematkan',
    '{n} of {max}': '{n} dari {max}',
    '{n} of {max} targets pinned': '{n} dari {max} target disematkan',
    'Remove target {n}: {label}, in {app}': 'Hapus target {n}: {label}, di {app}',
    'Clear the pinned targets': 'Bersihkan target yang disematkan',
    Clear: 'Bersihkan',
    'Crop of target {n}': 'Potongan gambar target {n}',
    'That is the limit of {max} targets. Remove one to pin another.':
      'Batasnya {max} target. Hapus satu untuk menyematkan yang lain.',
    'Dragging an area · {w} × {h} pt': 'Menyeret area · {w} × {h} pt',
    'That target was already gone.': 'Target itu memang sudah tidak disematkan.',
    'I could not change the pinned targets. Nothing was changed.':
      'Saya tidak bisa mengubah target yang disematkan. Tidak ada yang berubah.',
    'Answer from Skyberga': 'Jawaban dari Skyberga',
    'About what you pointed at.': 'Tentang yang Anda tunjuk.',
    Copy: 'Salin',
    Copied: 'Disalin',
    'Paste into the app': 'Tempel ke app',
    Pasted: 'Ditempel',
    'Open in the conversation': 'Buka di percakapan',
    'I do not paste here: this app is protected.':
      'Saya tidak menempel di sini: app ini dilindungi.',
    'I do not paste: the window changed since your question.':
      'Saya tidak menempel: jendela berubah sejak pertanyaan Anda.',
    'I do not paste: a password field is in focus.':
      'Saya tidak menempel: kolom kata sandi sedang aktif.',
    'I do not paste: the place it was meant for is gone.':
      'Saya tidak menempel: tempat tujuannya sudah tidak ada.',
    'I do not paste: pasting is not allowed in this place.':
      'Saya tidak menempel: menempel tidak diizinkan di tempat ini.',
    'Nothing was pasted.': 'Tidak ada yang ditempel.',
    'This is no longer the current answer. Nothing was done.':
      'Ini bukan lagi jawaban saat ini. Tidak ada yang dilakukan.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica tidak mengizinkan ini di sini. Tidak ada yang dilakukan.',
    'I could not reach Mexerica. Nothing was done.':
      'Saya tidak bisa menghubungi Mexerica. Tidak ada yang dilakukan.',
    'Acting in the background in {app}': 'Bertindak di latar belakang di {app}',
    'the focus moved': 'fokus berpindah',
    'the value changed': 'nilai berubah',
    'the selection changed': 'pilihan berubah',
    'the state changed': 'status berubah',
    'the window changed': 'jendela berubah',
    'the content changed': 'isi berubah',
    'nothing changed': 'tidak ada yang berubah',
    'the result could not be confirmed': 'hasilnya tidak bisa dipastikan',
    'I pressed the control directly, without the mouse.':
      'Saya menekan kontrol secara langsung, tanpa mouse.',
    'I put the focus on the control directly, without the mouse.':
      'Saya menaruh fokus pada kontrol secara langsung, tanpa mouse.',
    'I put the text in the field directly, without the keyboard.':
      'Saya memasukkan teks ke kolom secara langsung, tanpa keyboard.',
    'I set the value of the field directly, without the keyboard.':
      'Saya mengatur nilai kolom secara langsung, tanpa keyboard.',
    'I confirmed on the control directly, without the keyboard.':
      'Saya mengonfirmasi pada kontrol secara langsung, tanpa keyboard.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Saya mengirim klik, tombol, atau guliran hanya ke app itu, tanpa mouse Anda.',
    'I used the mouse and the keyboard of this Mac.': 'Saya memakai mouse dan keyboard Mac ini.',
    'I pasted into the app.': 'Saya menempel ke app.',
    'Checked: {seen}.': 'Diperiksa: {seen}.',
    'Checked.': 'Diperiksa.',
    'Nothing changed after the action.': 'Tidak ada yang berubah setelah tindakan.',
    'I could not confirm the result.': 'Saya tidak bisa memastikan hasilnya.',
    'Not confirmed: {seen}.': 'Belum dipastikan: {seen}.',
    'Check it in the app before going on.': 'Periksa di app sebelum melanjutkan.',
    'I did not switch to another source: that choice is yours alone.':
      'Saya tidak beralih ke sumber lain: pilihan itu hanya milik Anda.',
    'Gemini Decisions has no key': 'Kunci Google belum ada',
    'Google refused the Gemini key': 'Google menolak kunci Gemini',
    'Gemini Decisions is not responding': 'Google Gemini tidak merespons',
    'Gemini Decisions could not decide': 'Google Gemini tidak bisa memutuskan',
    'OpenAI Decisions has no key': 'Kunci OpenAI belum ada',
    'OpenAI refused the key': 'OpenAI menolak kunci',
    'OpenAI Decisions is not responding': 'OpenAI tidak merespons',
    'OpenAI Decisions could not decide': 'OpenAI tidak bisa memutuskan',
    'Add a key in Settings, or choose another source there.':
      'Tambahkan kunci di Pengaturan, atau pilih sumber lain di sana.',
    'Check the key in Settings.': 'Periksa kunci di Pengaturan.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'Jawabannya tidak datang dalam bentuk yang bisa saya percaya, jadi tidak saya pakai.',
  },
  hi: {
    'Ready to help': 'मदद के लिए तैयार',
    'Looking at the screen': 'स्क्रीन देख रहा है',
    'Finding what you asked for.': 'आपने जो माँगा, उसे ढूँढ रहा है।',
    'Showing where to click': 'दिखा रहा है कि कहाँ क्लिक करना है',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · अगला कदम “{target}” है। इसे आप करेंगे।',
    'Acting in {app}': '{app} में काम कर रहा है',
    'Getting ready: {action}.': 'तैयारी: {action}।',
    'Doing now: {action}.': 'अभी कर रहा है: {action}।',
    'Checking the result: {action}.': 'नतीजा जाँच रहा है: {action}।',
    'Waiting for your approval': 'आपकी मंज़ूरी का इंतज़ार',
    'Nothing happens without your yes.': 'आपकी हाँ के बिना कुछ नहीं होता।',
    'Nothing has left this Mac yet.': 'अभी तक इस Mac से कुछ बाहर नहीं गया है।',
    'Session ended': 'सत्र समाप्त',
    'Nothing else will be done.': 'अब और कुछ नहीं किया जाएगा।',
    'You paused.': 'आपने रोका।',
    'You took over.': 'आपने नियंत्रण ले लिया।',
    'You moved the mouse.': 'आपने माउस हिलाया।',
    'You used the keyboard.': 'आपने कीबोर्ड इस्तेमाल किया।',
    'You started pointing.': 'आपने इशारा करना शुरू किया।',
    'You finished pointing. I did not pick up where I left off.':
      'आपका इशारा पूरा हुआ। मैंने वहीं से काम आगे नहीं बढ़ाया जहाँ रुका था।',
    'You pressed Esc.': 'आपने Esc दबाया।',
    'Declined. Nothing was done.': 'अस्वीकार किया गया। कुछ नहीं किया गया।',
    'Password field in focus': 'पासवर्ड फ़ील्ड चुना हुआ है',
    'I do not look or type here.': 'यहाँ मैं न देखता हूँ, न टाइप करता हूँ।',
    'Waiting for the Mac to be ready.': 'Mac के तैयार होने का इंतज़ार।',
    'Leave the password field to resume.': 'फिर शुरू करने के लिए पासवर्ड फ़ील्ड से बाहर आएँ।',
    'I lost the safety signal': 'सुरक्षा सिग्नल टूट गया',
    'Without it I cannot tell when you take over, so I stopped.':
      'इसके बिना मुझे पता नहीं चलता कि आप कब नियंत्रण लेते हैं, इसलिए मैं रुक गया।',
    'Resume comes back when the signal does.': 'सिग्नल लौटने पर “फिर शुरू करें” वापस आएगा।',
    'I lost the connection to the Mac': 'Mac से कनेक्शन टूट गया',
    'I stopped to be safe. If something was under way, check it in the app.':
      'सुरक्षा के लिए मैं रुक गया। अगर कुछ चल रहा था, तो उसे ऐप में देख लें।',
    'Resume comes back when the connection does.': 'कनेक्शन लौटने पर “फिर शुरू करें” वापस आएगा।',
    'This Mac is already in use': 'यह Mac पहले से इस्तेमाल में है',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'दूसरी बातचीत इस Mac पर Skyberga इस्तेमाल कर रही है। मैं किसी की बारी नहीं लेता।',
    'You are using the Mac': 'आप Mac इस्तेमाल कर रहे हैं',
    'I wait for you to finish. Ask again whenever you like.':
      'मैं आपके पूरा करने का इंतज़ार करूँगा। जब चाहें दोबारा कहें।',
    'I do not act in this app': 'मैं इस ऐप में काम नहीं करता',
    'This app is protected. Here I do not read the screen, point or act.':
      'यह ऐप सुरक्षित है। यहाँ मैं न स्क्रीन पढ़ता हूँ, न इशारा करता हूँ, न काम करता हूँ।',
    'I captured nothing. You can still ask with text.':
      'मैंने कुछ कैप्चर नहीं किया। आप फिर भी लिखकर पूछ सकते हैं।',
    'Your own key is not responding': 'आपकी अपनी कुंजी जवाब नहीं दे रही',
    'The key is missing.': 'कुंजी नहीं है।',
    'TypeSafe refused the key.': 'TypeSafe ने कुंजी अस्वीकार की।',
    'TypeSafe did not answer.': 'TypeSafe ने जवाब नहीं दिया।',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'मैंने Mexerica Cloud पर स्विच नहीं किया: यह चुनाव सिर्फ़ आपका है।',
    'Mexerica Cloud is not responding': 'Mexerica Cloud जवाब नहीं दे रहा',
    'I did not use your own key: that choice is yours alone.':
      'मैंने आपकी अपनी कुंजी इस्तेमाल नहीं की: यह चुनाव सिर्फ़ आपका है।',
    'I carry on without Jev and stop when in doubt.':
      'मैं इस मदद के बिना आगे बढ़ता हूँ और शक होने पर रुक जाता हूँ।',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'मिलते-जुलते बटनों में से चुनने के लिए मुझे स्क्रीन के बटनों के नाम भेजने होंगे। इसके बिना मैं सिर्फ़ उसी से तय करता हूँ जो यह Mac पहचान पाता है।',
    'The approval expired': 'मंज़ूरी की समय-सीमा समाप्त हो गई',
    'The approval is no longer valid': 'मंज़ूरी अब मान्य नहीं है',
    'I could not go on': 'मैं आगे नहीं बढ़ सका',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'इस चरण पर विंडो वैसी नहीं थी जैसी मैंने सोची थी, इसलिए मैं वहीं रुक गया। दोबारा कहने से पहले ऐप में देख लें।',
    'Action cancelled': 'कार्रवाई रद्द',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'मैं पूरा होने से पहले रुक गया। ऐप में देखें कि कुछ अधूरा तो नहीं रह गया।',
    'I could not act': 'मैं काम नहीं कर सका',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Mac को नियंत्रित नहीं किया जा सका। ऐप में देखें कि कुछ अधूरा तो नहीं रह गया।',
    'I could not confirm': 'मैं पुष्टि नहीं कर सका',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'मैंने काम किया, पर नतीजे की पुष्टि नहीं कर सका। आगे बढ़ने से पहले ऐप में देख लें।',
    'That request is no longer valid': 'वह अनुरोध अब मान्य नहीं है',
    'The session changed while the request was on its way. Nothing was done.':
      'अनुरोध पहुँचने के दौरान सत्र बदल गया। कुछ नहीं किया गया।',
    '1 shown': '1 दिखाया',
    '{n} shown': '{n} दिखाए',
    '1 done': '1 पूरा',
    '{n} done': '{n} पूरे',
    '1 approved': '1 मंज़ूर',
    '{n} approved': '{n} मंज़ूर',
    '1 cancelled': '1 रद्द',
    '{n} cancelled': '{n} रद्द',
    'What happened in this session': 'इस सत्र में क्या हुआ',
    '1 action may have been left half done. Check it in the app.':
      'हो सकता है 1 कार्रवाई अधूरी रह गई हो। उसे ऐप में देख लें।',
    '{n} actions may have been left half done. Check them in the app.':
      'हो सकता है {n} कार्रवाइयाँ अधूरी रह गई हों। उन्हें ऐप में देख लें।',
    'Jev source: {source}, not responding': 'तेज़ निर्णय: {source}, जवाब नहीं दे रहा',
    'Hold to talk': 'बोलने के लिए दबाए रखें',
    'Turn voice on in Settings › Voice': 'सेटिंग्स › आवाज में आवाज़ चालू करें',
    'Turn it on in Settings › Skyberga': 'सेटिंग्स › Skyberga में चालू करें',
    Send: 'भेजें',
    'Ask or tell Skyberga what to do': 'Skyberga से पूछें या बताएँ कि क्या करना है',
    'Message to Skyberga': 'Skyberga के लिए संदेश',
    'Crop expired': 'कटे हुए चित्र की समय-सीमा समाप्त',
    'Crop · {target}': 'कटा हुआ चित्र · {target}',
    'Crop of the screen': 'स्क्रीन का कटा हुआ चित्र',
    Review: 'जाँचें',
    'Remove the crop': 'कटा हुआ चित्र हटाएँ',
    'Pending: review it before sending.': 'बाकी है: भेजने से पहले जाँच लें।',
    'Protected · nothing here is captured': 'सुरक्षित · यहाँ कुछ कैप्चर नहीं होता',
    Protected: 'सुरक्षित',
    'Pinned targets': 'पिन किए गए लक्ष्य',
    '{n} of {max}': '{max} में से {n}',
    '{n} of {max} targets pinned': '{max} में से {n} लक्ष्य पिन किए गए',
    'Remove target {n}: {label}, in {app}': 'लक्ष्य {n} हटाएँ: {label}, {app} में',
    'Clear the pinned targets': 'पिन किए गए लक्ष्य साफ़ करें',
    Clear: 'साफ़ करें',
    'Crop of target {n}': 'लक्ष्य {n} का कटा हुआ चित्र',
    'That is the limit of {max} targets. Remove one to pin another.':
      'सीमा {max} लक्ष्यों की है। दूसरा पिन करने के लिए एक हटाएँ।',
    'Dragging an area · {w} × {h} pt': 'क्षेत्र खींचा जा रहा है · {w} × {h} pt',
    'That target was already gone.': 'वह लक्ष्य पहले ही पिन नहीं था।',
    'I could not change the pinned targets. Nothing was changed.':
      'मैं पिन किए गए लक्ष्य नहीं बदल सका। कुछ नहीं बदला।',
    'Answer from Skyberga': 'Skyberga का जवाब',
    'About what you pointed at.': 'आपने जिसकी ओर इशारा किया, उसके बारे में।',
    Copy: 'कॉपी करें',
    Copied: 'कॉपी हो गया',
    'Paste into the app': 'ऐप में पेस्ट करें',
    Pasted: 'पेस्ट हो गया',
    'Open in the conversation': 'बातचीत में खोलें',
    'I do not paste here: this app is protected.': 'मैं यहाँ पेस्ट नहीं करता: यह ऐप सुरक्षित है।',
    'I do not paste: the window changed since your question.':
      'मैं पेस्ट नहीं करता: आपके सवाल के बाद विंडो बदल गई।',
    'I do not paste: a password field is in focus.':
      'मैं पेस्ट नहीं करता: पासवर्ड फ़ील्ड चुना हुआ है।',
    'I do not paste: the place it was meant for is gone.':
      'मैं पेस्ट नहीं करता: जिस जगह पेस्ट करना था, वह अब नहीं है।',
    'I do not paste: pasting is not allowed in this place.':
      'मैं पेस्ट नहीं करता: इस जगह पेस्ट करने की अनुमति नहीं है।',
    'Nothing was pasted.': 'कुछ पेस्ट नहीं किया गया।',
    'This is no longer the current answer. Nothing was done.':
      'यह अब मौजूदा जवाब नहीं है। कुछ नहीं किया गया।',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica यहाँ इसकी अनुमति नहीं देता। कुछ नहीं किया गया।',
    'I could not reach Mexerica. Nothing was done.':
      'मैं Mexerica से संपर्क नहीं कर सका। कुछ नहीं किया गया।',
    'Acting in the background in {app}': '{app} में बैकग्राउंड में काम कर रहा है',
    'the focus moved': 'फ़ोकस की जगह बदल गई',
    'the value changed': 'मान बदल गया',
    'the selection changed': 'चयन बदल गया',
    'the state changed': 'स्थिति बदल गई',
    'the window changed': 'विंडो बदल गई',
    'the content changed': 'सामग्री बदल गई',
    'nothing changed': 'कुछ नहीं बदला',
    'the result could not be confirmed': 'नतीजे की पुष्टि नहीं हो सकी',
    'I pressed the control directly, without the mouse.': 'मैंने माउस के बिना, सीधे कंट्रोल दबाया।',
    'I put the focus on the control directly, without the mouse.':
      'मैंने माउस के बिना, सीधे कंट्रोल पर फ़ोकस रखा।',
    'I put the text in the field directly, without the keyboard.':
      'मैंने कीबोर्ड के बिना, सीधे फ़ील्ड में टेक्स्ट डाला।',
    'I set the value of the field directly, without the keyboard.':
      'मैंने कीबोर्ड के बिना, सीधे फ़ील्ड का मान सेट किया।',
    'I confirmed on the control directly, without the keyboard.':
      'मैंने कीबोर्ड के बिना, सीधे कंट्रोल पर पुष्टि की।',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'मैंने आपके माउस के बिना, सिर्फ़ उस ऐप को क्लिक, कुंजियाँ या स्क्रॉल भेजे।',
    'I used the mouse and the keyboard of this Mac.':
      'मैंने इस Mac का माउस और कीबोर्ड इस्तेमाल किया।',
    'I pasted into the app.': 'मैंने ऐप में पेस्ट किया।',
    'Checked: {seen}.': 'जाँचा गया: {seen}।',
    'Checked.': 'जाँचा गया।',
    'Nothing changed after the action.': 'कार्रवाई के बाद कुछ नहीं बदला।',
    'I could not confirm the result.': 'मैं नतीजे की पुष्टि नहीं कर सका।',
    'Not confirmed: {seen}.': 'पुष्टि नहीं हुई: {seen}।',
    'Check it in the app before going on.': 'आगे बढ़ने से पहले ऐप में देख लें।',
    'I did not switch to another source: that choice is yours alone.':
      'मैंने दूसरे स्रोत पर स्विच नहीं किया: यह चुनाव सिर्फ़ आपका है।',
    'Gemini Decisions has no key': 'Google की कुंजी नहीं है',
    'Google refused the Gemini key': 'Google ने Gemini की कुंजी अस्वीकार की',
    'Gemini Decisions is not responding': 'Google Gemini जवाब नहीं दे रहा',
    'Gemini Decisions could not decide': 'Google Gemini तय नहीं कर सका',
    'OpenAI Decisions has no key': 'OpenAI की कुंजी नहीं है',
    'OpenAI refused the key': 'OpenAI ने कुंजी अस्वीकार की',
    'OpenAI Decisions is not responding': 'OpenAI जवाब नहीं दे रहा',
    'OpenAI Decisions could not decide': 'OpenAI तय नहीं कर सका',
    'Add a key in Settings, or choose another source there.':
      'सेटिंग्स में कुंजी जोड़ें, या वहाँ दूसरा स्रोत चुनें।',
    'Check the key in Settings.': 'सेटिंग्स में कुंजी जाँचें।',
    'The answer did not come in a form I can trust, so I did not use it.':
      'जवाब ऐसे रूप में नहीं आया जिस पर मैं भरोसा कर सकूँ, इसलिए मैंने उसे इस्तेमाल नहीं किया।',
  },
  bn: {
    'Ready to help': 'সাহায্যের জন্য প্রস্তুত',
    'Looking at the screen': 'স্ক্রিন দেখছে',
    'Finding what you asked for.': 'আপনি যা চেয়েছেন তা খুঁজছে।',
    'Showing where to click': 'কোথায় ক্লিক করতে হবে দেখাচ্ছে',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · পরের ধাপ “{target}”। এটি আপনি করবেন।',
    'Acting in {app}': '{app}-এ কাজ করছে',
    'Getting ready: {action}.': 'প্রস্তুতি: {action}।',
    'Doing now: {action}.': 'এখন করছে: {action}।',
    'Checking the result: {action}.': 'ফলাফল দেখছে: {action}।',
    'Waiting for your approval': 'আপনার অনুমোদনের অপেক্ষায়',
    'Nothing happens without your yes.': 'আপনার সম্মতি ছাড়া কিছুই হয় না।',
    'Nothing has left this Mac yet.': 'এখনও এই Mac থেকে কিছু বাইরে যায়নি।',
    'Session ended': 'সেশন শেষ',
    'Nothing else will be done.': 'আর কিছু করা হবে না।',
    'You paused.': 'আপনি বিরতি দিয়েছেন।',
    'You took over.': 'আপনি নিয়ন্ত্রণ নিয়েছেন।',
    'You moved the mouse.': 'আপনি মাউস নাড়িয়েছেন।',
    'You used the keyboard.': 'আপনি কীবোর্ড ব্যবহার করেছেন।',
    'You started pointing.': 'আপনি দেখানো শুরু করেছেন।',
    'You finished pointing. I did not pick up where I left off.':
      'আপনার দেখানো শেষ। যেখানে থেমেছিলাম সেখান থেকে আর এগোইনি।',
    'You pressed Esc.': 'আপনি Esc চেপেছেন।',
    'Declined. Nothing was done.': 'প্রত্যাখ্যান করা হয়েছে। কিছু করা হয়নি।',
    'Password field in focus': 'পাসওয়ার্ড ক্ষেত্র সক্রিয়',
    'I do not look or type here.': 'এখানে আমি দেখি না, টাইপও করি না।',
    'Waiting for the Mac to be ready.': 'Mac প্রস্তুত হওয়ার অপেক্ষায়।',
    'Leave the password field to resume.': 'আবার শুরু করতে পাসওয়ার্ড ক্ষেত্র থেকে বেরিয়ে আসুন।',
    'I lost the safety signal': 'নিরাপত্তা সংকেত হারিয়ে গেছে',
    'Without it I cannot tell when you take over, so I stopped.':
      'এটি ছাড়া আপনি কখন নিয়ন্ত্রণ নেন তা বুঝতে পারি না, তাই থেমেছি।',
    'Resume comes back when the signal does.': 'সংকেত ফিরলে “আবার শুরু করুন” ফিরে আসবে।',
    'I lost the connection to the Mac': 'Mac-এর সঙ্গে সংযোগ বিচ্ছিন্ন হয়েছে',
    'I stopped to be safe. If something was under way, check it in the app.':
      'নিরাপত্তার জন্য থেমেছি। কিছু চলমান থাকলে অ্যাপে দেখে নিন।',
    'Resume comes back when the connection does.': 'সংযোগ ফিরলে “আবার শুরু করুন” ফিরে আসবে।',
    'This Mac is already in use': 'এই Mac ইতিমধ্যে ব্যবহৃত হচ্ছে',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'অন্য একটি কথোপকথন এই Mac-এ Skyberga ব্যবহার করছে। আমি কারও পালা কেড়ে নিই না।',
    'You are using the Mac': 'আপনি Mac ব্যবহার করছেন',
    'I wait for you to finish. Ask again whenever you like.':
      'আপনার শেষ হওয়া পর্যন্ত অপেক্ষা করব। যখন ইচ্ছা আবার বলুন।',
    'I do not act in this app': 'আমি এই অ্যাপে কাজ করি না',
    'This app is protected. Here I do not read the screen, point or act.':
      'এই অ্যাপটি সুরক্ষিত। এখানে আমি স্ক্রিন পড়ি না, দেখাই না এবং কাজ করি না।',
    'I captured nothing. You can still ask with text.':
      'আমি কিছু ক্যাপচার করিনি। আপনি তবু লিখে জিজ্ঞেস করতে পারেন।',
    'Your own key is not responding': 'আপনার নিজের কী সাড়া দিচ্ছে না',
    'The key is missing.': 'কী নেই।',
    'TypeSafe refused the key.': 'TypeSafe কী প্রত্যাখ্যান করেছে।',
    'TypeSafe did not answer.': 'TypeSafe উত্তর দেয়নি।',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'আমি Mexerica Cloud-এ যাইনি: এই সিদ্ধান্ত শুধু আপনার।',
    'Mexerica Cloud is not responding': 'Mexerica Cloud সাড়া দিচ্ছে না',
    'I did not use your own key: that choice is yours alone.':
      'আমি আপনার নিজের কী ব্যবহার করিনি: এই সিদ্ধান্ত শুধু আপনার।',
    'I carry on without Jev and stop when in doubt.': 'এই সাহায্য ছাড়াই এগোচ্ছি, সন্দেহ হলে থামব।',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'একই রকম বোতামের মধ্যে বেছে নিতে আমাকে স্ক্রিনের বোতামের নাম পাঠাতে হবে। তা না হলে এই Mac যা বুঝতে পারে শুধু তা দিয়েই সিদ্ধান্ত নিই।',
    'The approval expired': 'অনুমোদনের মেয়াদ শেষ',
    'The approval is no longer valid': 'অনুমোদন আর বৈধ নয়',
    'I could not go on': 'আমি এগোতে পারিনি',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'এই ধাপে উইন্ডোটি আমার প্রত্যাশামতো ছিল না, তাই আমি সেখানেই থেমে গেছি। আবার বলার আগে অ্যাপে দেখে নিন।',
    'Action cancelled': 'কাজ বাতিল হয়েছে',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'শেষ হওয়ার আগেই থেমেছি। কিছু অর্ধেক রয়ে গেছে কি না অ্যাপে দেখে নিন।',
    'I could not act': 'আমি কাজ করতে পারিনি',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Mac নিয়ন্ত্রণ করা যায়নি। কিছু অর্ধেক রয়ে গেছে কি না অ্যাপে দেখে নিন।',
    'I could not confirm': 'আমি নিশ্চিত করতে পারিনি',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'কাজ করেছি, কিন্তু ফলাফল নিশ্চিত করতে পারিনি। এগোনোর আগে অ্যাপে দেখে নিন।',
    'That request is no longer valid': 'সেই অনুরোধ আর বৈধ নয়',
    'The session changed while the request was on its way. Nothing was done.':
      'অনুরোধ পৌঁছানোর সময় সেশন বদলে গেছে। কিছু করা হয়নি।',
    '1 shown': '১টি দেখানো হয়েছে',
    '{n} shown': '{n}টি দেখানো হয়েছে',
    '1 done': '১টি সম্পন্ন',
    '{n} done': '{n}টি সম্পন্ন',
    '1 approved': '১টি অনুমোদিত',
    '{n} approved': '{n}টি অনুমোদিত',
    '1 cancelled': '১টি বাতিল',
    '{n} cancelled': '{n}টি বাতিল',
    'What happened in this session': 'এই সেশনে যা হয়েছে',
    '1 action may have been left half done. Check it in the app.':
      '১টি কাজ হয়তো অর্ধেক রয়ে গেছে। অ্যাপে দেখে নিন।',
    '{n} actions may have been left half done. Check them in the app.':
      '{n}টি কাজ হয়তো অর্ধেক রয়ে গেছে। অ্যাপে দেখে নিন।',
    'Jev source: {source}, not responding': 'দ্রুত সিদ্ধান্ত: {source}, সাড়া দিচ্ছে না',
    'Hold to talk': 'কথা বলতে চেপে ধরে রাখুন',
    'Turn voice on in Settings › Voice': 'সেটিংস › ভয়েস-এ ভয়েস চালু করুন',
    'Turn it on in Settings › Skyberga': 'সেটিংস › Skyberga-তে চালু করুন',
    Send: 'পাঠান',
    'Ask or tell Skyberga what to do': 'Skyberga-কে জিজ্ঞেস করুন বা কী করতে হবে বলুন',
    'Message to Skyberga': 'Skyberga-কে বার্তা',
    'Crop expired': 'কাটা ছবির মেয়াদ শেষ',
    'Crop · {target}': 'কাটা ছবি · {target}',
    'Crop of the screen': 'স্ক্রিনের কাটা ছবি',
    Review: 'দেখে নিন',
    'Remove the crop': 'কাটা ছবি সরান',
    'Pending: review it before sending.': 'অপেক্ষমাণ: পাঠানোর আগে দেখে নিন।',
    'Protected · nothing here is captured': 'সুরক্ষিত · এখানকার কিছু ক্যাপচার হয় না',
    Protected: 'সুরক্ষিত',
    'Pinned targets': 'পিন করা লক্ষ্য',
    '{n} of {max}': '{max}টির মধ্যে {n}টি',
    '{n} of {max} targets pinned': '{max}টির মধ্যে {n}টি লক্ষ্য পিন করা',
    'Remove target {n}: {label}, in {app}': 'লক্ষ্য {n} সরান: {label}, {app}-এ',
    'Clear the pinned targets': 'পিন করা লক্ষ্য মুছুন',
    Clear: 'মুছুন',
    'Crop of target {n}': 'লক্ষ্য {n}-এর কাটা ছবি',
    'That is the limit of {max} targets. Remove one to pin another.':
      'সর্বোচ্চ {max}টি লক্ষ্য রাখা যায়। আরেকটি পিন করতে একটি সরান।',
    'Dragging an area · {w} × {h} pt': 'একটি এলাকা টেনে বাছা হচ্ছে · {w} × {h} pt',
    'That target was already gone.': 'সেই লক্ষ্যটি আগেই পিন করা ছিল না।',
    'I could not change the pinned targets. Nothing was changed.':
      'পিন করা লক্ষ্য বদলাতে পারিনি। কিছুই বদলায়নি।',
    'Answer from Skyberga': 'Skyberga-র উত্তর',
    'About what you pointed at.': 'আপনি যা দেখিয়েছেন সে সম্পর্কে।',
    Copy: 'কপি করুন',
    Copied: 'কপি হয়েছে',
    'Paste into the app': 'অ্যাপে পেস্ট করুন',
    Pasted: 'পেস্ট হয়েছে',
    'Open in the conversation': 'কথোপকথনে খুলুন',
    'I do not paste here: this app is protected.': 'এখানে পেস্ট করি না: এই অ্যাপটি সুরক্ষিত।',
    'I do not paste: the window changed since your question.':
      'পেস্ট করছি না: আপনার প্রশ্নের পরে উইন্ডো বদলে গেছে।',
    'I do not paste: a password field is in focus.':
      'পেস্ট করছি না: একটি পাসওয়ার্ড ক্ষেত্র সক্রিয়।',
    'I do not paste: the place it was meant for is gone.':
      'পেস্ট করছি না: যেখানে পেস্ট করার কথা সেই জায়গাটি আর নেই।',
    'I do not paste: pasting is not allowed in this place.':
      'পেস্ট করছি না: এই জায়গায় পেস্ট করার অনুমতি নেই।',
    'Nothing was pasted.': 'কিছু পেস্ট করা হয়নি।',
    'This is no longer the current answer. Nothing was done.':
      'এটি আর বর্তমান উত্তর নয়। কিছু করা হয়নি।',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica এখানে এটির অনুমতি দেয় না। কিছু করা হয়নি।',
    'I could not reach Mexerica. Nothing was done.':
      'Mexerica-র সঙ্গে যোগাযোগ করতে পারিনি। কিছু করা হয়নি।',
    'Acting in the background in {app}': '{app}-এ ব্যাকগ্রাউন্ডে কাজ করছে',
    'the focus moved': 'ফোকাস সরে গেছে',
    'the value changed': 'মান বদলেছে',
    'the selection changed': 'নির্বাচন বদলেছে',
    'the state changed': 'অবস্থা বদলেছে',
    'the window changed': 'উইন্ডো বদলেছে',
    'the content changed': 'বিষয়বস্তু বদলেছে',
    'nothing changed': 'কিছুই বদলায়নি',
    'the result could not be confirmed': 'ফলাফল নিশ্চিত করা যায়নি',
    'I pressed the control directly, without the mouse.': 'মাউস ছাড়াই সরাসরি কন্ট্রোলটি চেপেছি।',
    'I put the focus on the control directly, without the mouse.':
      'মাউস ছাড়াই সরাসরি কন্ট্রোলে ফোকাস দিয়েছি।',
    'I put the text in the field directly, without the keyboard.':
      'কীবোর্ড ছাড়াই সরাসরি ক্ষেত্রে লেখা বসিয়েছি।',
    'I set the value of the field directly, without the keyboard.':
      'কীবোর্ড ছাড়াই সরাসরি ক্ষেত্রের মান ঠিক করেছি।',
    'I confirmed on the control directly, without the keyboard.':
      'কীবোর্ড ছাড়াই সরাসরি কন্ট্রোলে নিশ্চিত করেছি।',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'আপনার মাউস ছাড়াই শুধু সেই অ্যাপে ক্লিক, কী বা স্ক্রল পাঠিয়েছি।',
    'I used the mouse and the keyboard of this Mac.': 'এই Mac-এর মাউস ও কীবোর্ড ব্যবহার করেছি।',
    'I pasted into the app.': 'অ্যাপে পেস্ট করেছি।',
    'Checked: {seen}.': 'যাচাই হয়েছে: {seen}।',
    'Checked.': 'যাচাই হয়েছে।',
    'Nothing changed after the action.': 'কাজের পরে কিছুই বদলায়নি।',
    'I could not confirm the result.': 'ফলাফল নিশ্চিত করতে পারিনি।',
    'Not confirmed: {seen}.': 'নিশ্চিত হয়নি: {seen}।',
    'Check it in the app before going on.': 'এগোনোর আগে অ্যাপে দেখে নিন।',
    'I did not switch to another source: that choice is yours alone.':
      'আমি অন্য উৎসে যাইনি: এই সিদ্ধান্ত শুধু আপনার।',
    'Gemini Decisions has no key': 'Google কী নেই',
    'Google refused the Gemini key': 'Google Gemini কী প্রত্যাখ্যান করেছে',
    'Gemini Decisions is not responding': 'Google Gemini সাড়া দিচ্ছে না',
    'Gemini Decisions could not decide': 'Google Gemini সিদ্ধান্ত নিতে পারেনি',
    'OpenAI Decisions has no key': 'OpenAI কী নেই',
    'OpenAI refused the key': 'OpenAI কী প্রত্যাখ্যান করেছে',
    'OpenAI Decisions is not responding': 'OpenAI সাড়া দিচ্ছে না',
    'OpenAI Decisions could not decide': 'OpenAI সিদ্ধান্ত নিতে পারেনি',
    'Add a key in Settings, or choose another source there.':
      'সেটিংসে একটি কী যোগ করুন, অথবা সেখানে অন্য উৎস বেছে নিন।',
    'Check the key in Settings.': 'সেটিংসে কী দেখে নিন।',
    'The answer did not come in a form I can trust, so I did not use it.':
      'উত্তরটি ভরসা করার মতো আকারে আসেনি, তাই ব্যবহার করিনি।',
  },
  ur: {
    'Ready to help': 'مدد کے لیے تیار',
    'Looking at the screen': 'اسکرین دیکھ رہا ہے',
    'Finding what you asked for.': 'آپ نے جو کہا اسے ڈھونڈ رہا ہے۔',
    'Showing where to click': 'دکھا رہا ہے کہ کہاں کلک کرنا ہے',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · اگلا قدم “{target}” ہے۔ یہ آپ کریں گے۔',
    'Acting in {app}': '{app} میں کام کر رہا ہے',
    'Getting ready: {action}.': 'تیاری: {action}۔',
    'Doing now: {action}.': 'ابھی کر رہا ہے: {action}۔',
    'Checking the result: {action}.': 'نتیجہ دیکھ رہا ہے: {action}۔',
    'Waiting for your approval': 'آپ کی منظوری کا انتظار',
    'Nothing happens without your yes.': 'آپ کی ہاں کے بغیر کچھ نہیں ہوتا۔',
    'Nothing has left this Mac yet.': 'ابھی تک اس Mac سے کچھ باہر نہیں گیا۔',
    'Session ended': 'سیشن ختم ہو گیا',
    'Nothing else will be done.': 'مزید کچھ نہیں کیا جائے گا۔',
    'You paused.': 'آپ نے وقفہ دیا۔',
    'You took over.': 'آپ نے کنٹرول سنبھال لیا۔',
    'You moved the mouse.': 'آپ نے ماؤس ہلایا۔',
    'You used the keyboard.': 'آپ نے کی بورڈ استعمال کیا۔',
    'You started pointing.': 'آپ نے اشارہ کرنا شروع کیا۔',
    'You finished pointing. I did not pick up where I left off.':
      'آپ کا اشارہ مکمل ہوا۔ میں نے وہاں سے کام آگے نہیں بڑھایا جہاں رکا تھا۔',
    'You pressed Esc.': 'آپ نے Esc دبایا۔',
    'Declined. Nothing was done.': 'مسترد کر دیا گیا۔ کچھ نہیں کیا گیا۔',
    'Password field in focus': 'پاس ورڈ فیلڈ منتخب ہے',
    'I do not look or type here.': 'یہاں میں نہ دیکھتا ہوں، نہ ٹائپ کرتا ہوں۔',
    'Waiting for the Mac to be ready.': 'Mac کے تیار ہونے کا انتظار ہے۔',
    'Leave the password field to resume.': 'دوبارہ شروع کرنے کے لیے پاس ورڈ فیلڈ سے باہر آئیں۔',
    'I lost the safety signal': 'حفاظتی سگنل ٹوٹ گیا',
    'Without it I cannot tell when you take over, so I stopped.':
      'اس کے بغیر مجھے معلوم نہیں ہوتا کہ آپ کب کنٹرول سنبھالتے ہیں، اس لیے میں رک گیا۔',
    'Resume comes back when the signal does.':
      'سگنل واپس آنے پر “دوبارہ شروع کریں” بھی واپس آ جائے گا۔',
    'I lost the connection to the Mac': 'Mac سے رابطہ ٹوٹ گیا',
    'I stopped to be safe. If something was under way, check it in the app.':
      'میں حفاظت کے لیے رک گیا۔ اگر کچھ چل رہا تھا تو اسے ایپ میں دیکھ لیں۔',
    'Resume comes back when the connection does.':
      'رابطہ واپس آنے پر “دوبارہ شروع کریں” بھی واپس آ جائے گا۔',
    'This Mac is already in use': 'یہ Mac پہلے سے استعمال میں ہے',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'ایک اور گفتگو اس Mac پر Skyberga استعمال کر رہی ہے۔ میں کسی کی باری نہیں لیتا۔',
    'You are using the Mac': 'آپ Mac استعمال کر رہے ہیں',
    'I wait for you to finish. Ask again whenever you like.':
      'میں آپ کے فارغ ہونے کا انتظار کروں گا۔ جب چاہیں دوبارہ کہیں۔',
    'I do not act in this app': 'میں اس ایپ میں کام نہیں کرتا',
    'This app is protected. Here I do not read the screen, point or act.':
      'یہ ایپ محفوظ ہے۔ یہاں میں نہ اسکرین پڑھتا ہوں، نہ اشارہ کرتا ہوں، نہ کام کرتا ہوں۔',
    'I captured nothing. You can still ask with text.':
      'میں نے کچھ محفوظ نہیں کیا۔ آپ پھر بھی لکھ کر پوچھ سکتے ہیں۔',
    'Your own key is not responding': 'آپ کی اپنی کلید جواب نہیں دے رہی',
    'The key is missing.': 'کلید موجود نہیں۔',
    'TypeSafe refused the key.': 'TypeSafe نے کلید مسترد کر دی۔',
    'TypeSafe did not answer.': 'TypeSafe نے جواب نہیں دیا۔',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'میں Mexerica Cloud پر منتقل نہیں ہوا: یہ انتخاب صرف آپ کا ہے۔',
    'Mexerica Cloud is not responding': 'Mexerica Cloud جواب نہیں دے رہا',
    'I did not use your own key: that choice is yours alone.':
      'میں نے آپ کی اپنی کلید استعمال نہیں کی: یہ انتخاب صرف آپ کا ہے۔',
    'I carry on without Jev and stop when in doubt.':
      'میں اس مدد کے بغیر جاری رہتا ہوں اور شک ہو تو رک جاتا ہوں۔',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'ملتے جلتے بٹنوں میں سے چننے کے لیے مجھے اسکرین کے بٹنوں کے نام بھیجنے ہوں گے۔ اس کے بغیر میں صرف اسی سے فیصلہ کرتا ہوں جو یہ Mac پہچان سکے۔',
    'The approval expired': 'منظوری کی میعاد ختم ہو گئی',
    'The approval is no longer valid': 'منظوری اب درست نہیں رہی',
    'I could not go on': 'میں آگے نہیں بڑھ سکا',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'اس مرحلے پر ونڈو ویسی نہیں تھی جیسی میں نے توقع کی تھی، اس لیے میں وہیں رک گیا۔ دوبارہ کہنے سے پہلے ایپ میں دیکھ لیں۔',
    'Action cancelled': 'کارروائی منسوخ',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'میں مکمل ہونے سے پہلے رک گیا۔ ایپ میں دیکھیں کہ کچھ ادھورا تو نہیں رہ گیا۔',
    'I could not act': 'میں کام نہیں کر سکا',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Mac کو کنٹرول نہیں کیا جا سکا۔ ایپ میں دیکھیں کہ کچھ ادھورا تو نہیں رہ گیا۔',
    'I could not confirm': 'میں تصدیق نہیں کر سکا',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'میں نے کام کیا، مگر نتیجے کی تصدیق نہیں کر سکا۔ آگے بڑھنے سے پہلے ایپ میں دیکھ لیں۔',
    'That request is no longer valid': 'وہ درخواست اب درست نہیں رہی',
    'The session changed while the request was on its way. Nothing was done.':
      'درخواست پہنچنے کے دوران سیشن بدل گیا۔ کچھ نہیں کیا گیا۔',
    '1 shown': '1 دکھایا گیا',
    '{n} shown': '{n} دکھائے گئے',
    '1 done': '1 مکمل',
    '{n} done': '{n} مکمل',
    '1 approved': '1 منظور',
    '{n} approved': '{n} منظور',
    '1 cancelled': '1 منسوخ',
    '{n} cancelled': '{n} منسوخ',
    'What happened in this session': 'اس سیشن میں کیا ہوا',
    '1 action may have been left half done. Check it in the app.':
      'ہو سکتا ہے 1 کارروائی ادھوری رہ گئی ہو۔ اسے ایپ میں دیکھ لیں۔',
    '{n} actions may have been left half done. Check them in the app.':
      'ہو سکتا ہے {n} کارروائیاں ادھوری رہ گئی ہوں۔ انہیں ایپ میں دیکھ لیں۔',
    'Jev source: {source}, not responding': 'فوری فیصلے: {source}، جواب نہیں دے رہا',
    'Hold to talk': 'بولنے کے لیے دبائے رکھیں',
    'Turn voice on in Settings › Voice': 'ترتیبات › آواز میں آواز آن کریں',
    'Turn it on in Settings › Skyberga': 'ترتیبات › Skyberga میں آن کریں',
    Send: 'بھیجیں',
    'Ask or tell Skyberga what to do': 'Skyberga سے پوچھیں یا بتائیں کہ کیا کرنا ہے',
    'Message to Skyberga': 'Skyberga کے لیے پیغام',
    'Crop expired': 'کٹی ہوئی تصویر کی میعاد ختم',
    'Crop · {target}': 'کٹی ہوئی تصویر · {target}',
    'Crop of the screen': 'اسکرین کی کٹی ہوئی تصویر',
    Review: 'دیکھ لیں',
    'Remove the crop': 'کٹی ہوئی تصویر ہٹائیں',
    'Pending: review it before sending.': 'باقی ہے: بھیجنے سے پہلے دیکھ لیں۔',
    'Protected · nothing here is captured': 'محفوظ · یہاں سے کوئی تصویر نہیں لی جاتی',
    Protected: 'محفوظ',
    'Pinned targets': 'پن کیے گئے ہدف',
    '{n} of {max}': '{max} میں سے {n}',
    '{n} of {max} targets pinned': '{max} میں سے {n} ہدف پن کیے گئے',
    'Remove target {n}: {label}, in {app}': 'ہدف {n} ہٹائیں: {label}، {app} میں',
    'Clear the pinned targets': 'پن کیے گئے ہدف صاف کریں',
    Clear: 'صاف کریں',
    'Crop of target {n}': 'ہدف {n} کی کٹی ہوئی تصویر',
    'That is the limit of {max} targets. Remove one to pin another.':
      'حد {max} ہدف ہے۔ کوئی اور پن کرنے کے لیے ایک ہٹائیں۔',
    'Dragging an area · {w} × {h} pt': 'حصہ گھسیٹ کر چنا جا رہا ہے · {w} × {h} pt',
    'That target was already gone.': 'وہ ہدف پہلے ہی پن نہیں تھا۔',
    'I could not change the pinned targets. Nothing was changed.':
      'میں پن کیے گئے ہدف نہیں بدل سکا۔ کچھ نہیں بدلا۔',
    'Answer from Skyberga': 'Skyberga کا جواب',
    'About what you pointed at.': 'جس کی طرف آپ نے اشارہ کیا اس کے بارے میں۔',
    Copy: 'کاپی کریں',
    Copied: 'کاپی ہو گیا',
    'Paste into the app': 'ایپ میں پیسٹ کریں',
    Pasted: 'پیسٹ ہو گیا',
    'Open in the conversation': 'گفتگو میں کھولیں',
    'I do not paste here: this app is protected.': 'میں یہاں پیسٹ نہیں کرتا: یہ ایپ محفوظ ہے۔',
    'I do not paste: the window changed since your question.':
      'میں پیسٹ نہیں کرتا: آپ کے سوال کے بعد ونڈو بدل گئی۔',
    'I do not paste: a password field is in focus.': 'میں پیسٹ نہیں کرتا: پاس ورڈ فیلڈ منتخب ہے۔',
    'I do not paste: the place it was meant for is gone.':
      'میں پیسٹ نہیں کرتا: جس جگہ پیسٹ کرنا تھا وہ اب نہیں رہی۔',
    'I do not paste: pasting is not allowed in this place.':
      'میں پیسٹ نہیں کرتا: اس جگہ پیسٹ کرنے کی اجازت نہیں۔',
    'Nothing was pasted.': 'کچھ پیسٹ نہیں کیا گیا۔',
    'This is no longer the current answer. Nothing was done.':
      'یہ اب موجودہ جواب نہیں رہا۔ کچھ نہیں کیا گیا۔',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica یہاں اس کی اجازت نہیں دیتا۔ کچھ نہیں کیا گیا۔',
    'I could not reach Mexerica. Nothing was done.':
      'میں Mexerica سے رابطہ نہیں کر سکا۔ کچھ نہیں کیا گیا۔',
    'Acting in the background in {app}': '{app} میں پس منظر میں کام کر رہا ہے',
    'the focus moved': 'فوکس کی جگہ بدل گئی',
    'the value changed': 'قدر بدل گئی',
    'the selection changed': 'انتخاب بدل گیا',
    'the state changed': 'حالت بدل گئی',
    'the window changed': 'ونڈو بدل گئی',
    'the content changed': 'مواد بدل گیا',
    'nothing changed': 'کچھ نہیں بدلا',
    'the result could not be confirmed': 'نتیجے کی تصدیق نہیں ہو سکی',
    'I pressed the control directly, without the mouse.':
      'میں نے ماؤس کے بغیر، براہ راست کنٹرول دبایا۔',
    'I put the focus on the control directly, without the mouse.':
      'میں نے ماؤس کے بغیر، براہ راست کنٹرول پر فوکس رکھا۔',
    'I put the text in the field directly, without the keyboard.':
      'میں نے کی بورڈ کے بغیر، براہ راست فیلڈ میں متن ڈالا۔',
    'I set the value of the field directly, without the keyboard.':
      'میں نے کی بورڈ کے بغیر، براہ راست فیلڈ کی قدر مقرر کی۔',
    'I confirmed on the control directly, without the keyboard.':
      'میں نے کی بورڈ کے بغیر، براہ راست کنٹرول پر تصدیق کی۔',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'میں نے آپ کے ماؤس کے بغیر، صرف اسی ایپ کو کلک، کیز یا اسکرول بھیجے۔',
    'I used the mouse and the keyboard of this Mac.':
      'میں نے اس Mac کا ماؤس اور کی بورڈ استعمال کیا۔',
    'I pasted into the app.': 'میں نے ایپ میں پیسٹ کیا۔',
    'Checked: {seen}.': 'دیکھ لیا: {seen}۔',
    'Checked.': 'دیکھ لیا۔',
    'Nothing changed after the action.': 'کارروائی کے بعد کچھ نہیں بدلا۔',
    'I could not confirm the result.': 'میں نتیجے کی تصدیق نہیں کر سکا۔',
    'Not confirmed: {seen}.': 'تصدیق نہیں ہوئی: {seen}۔',
    'Check it in the app before going on.': 'آگے بڑھنے سے پہلے ایپ میں دیکھ لیں۔',
    'I did not switch to another source: that choice is yours alone.':
      'میں کسی اور ذریعے پر منتقل نہیں ہوا: یہ انتخاب صرف آپ کا ہے۔',
    'Gemini Decisions has no key': 'Google کی کلید موجود نہیں',
    'Google refused the Gemini key': 'Google نے Gemini کی کلید مسترد کر دی',
    'Gemini Decisions is not responding': 'Google Gemini جواب نہیں دے رہا',
    'Gemini Decisions could not decide': 'Google Gemini فیصلہ نہیں کر سکا',
    'OpenAI Decisions has no key': 'OpenAI کی کلید موجود نہیں',
    'OpenAI refused the key': 'OpenAI نے کلید مسترد کر دی',
    'OpenAI Decisions is not responding': 'OpenAI جواب نہیں دے رہا',
    'OpenAI Decisions could not decide': 'OpenAI فیصلہ نہیں کر سکا',
    'Add a key in Settings, or choose another source there.':
      'ترتیبات میں کلید شامل کریں، یا وہاں کوئی اور ذریعہ چنیں۔',
    'Check the key in Settings.': 'ترتیبات میں کلید دیکھ لیں۔',
    'The answer did not come in a form I can trust, so I did not use it.':
      'جواب ایسی شکل میں نہیں آیا جس پر میں بھروسا کر سکوں، اس لیے میں نے اسے استعمال نہیں کیا۔',
  },
  gn: {
    'Ready to help': 'Oĩma oipytyvõ hag̃ua',
    'Looking at the screen': 'Omaña hína pantállare',
    'Finding what you asked for.': 'Oheka hína pe rejeruréva.',
    'Showing where to click': 'Ohechauka hína moõpa eikutu va’erã',
    '{app} · the next step is “{target}”. You do it.':
      '{app} · upe oúva ha’e “{target}”. Nde rejapóta.',
    'Acting in {app}': 'Omba’apo hína {app}-pe',
    'Getting ready: {action}.': 'Oñembosako’i: {action}.',
    'Doing now: {action}.': 'Ojapo hína ko’ág̃a: {action}.',
    'Checking the result: {action}.': 'Ohecha hína mba’épa osẽ: {action}.',
    'Waiting for your approval': 'Oha’arõ hína ne ñemoneĩ',
    'Nothing happens without your yes.': 'Ndojehúi mba’eve nde nderemoneĩrõ.',
    'Nothing has left this Mac yet.': 'Ndosẽi gueteri mba’eve ko Mac-gui.',
    'Session ended': 'Sesión opáma',
    'Nothing else will be done.': 'Ndojejapomo’ãvéima mba’eve.',
    'You paused.': 'Nde rembopytu’u.',
    'You took over.': 'Nde rejagarra pe control.',
    'You moved the mouse.': 'Nde remongu’e pe ratón.',
    'You used the keyboard.': 'Nde reipuru pe teclado.',
    'You started pointing.': 'Nde reñepyrũ rehechauka.',
    'You finished pointing. I did not pick up where I left off.':
      'Rehechauka pávama. Ndasegíri apyta haguégui.',
    'You pressed Esc.': 'Nde rejopy Esc.',
    'Declined. Nothing was done.': 'Oñembotove. Ndojejapói mba’eve.',
    'Password field in focus': 'Ñe’ẽñemi renda ojeporavo',
    'I do not look or type here.': 'Ápe namañái ha ndahaíri.',
    'Waiting for the Mac to be ready.': 'Oha’arõ hína Mac oĩ porã peve.',
    'Leave the password field to resume.': 'Esẽ ñe’ẽñemi rendágui eñepyrũ jey hag̃ua.',
    'I lost the safety signal': 'Oñehundi pe señal de seguridad',
    'Without it I cannot tell when you take over, so I stopped.':
      'Hese’ỹ ndaikuaái araka’épa rejagarra pe control, upévare apyta.',
    'Resume comes back when the signal does.': 'Eñepyrũ jey oujeýta señal oujey vove.',
    'I lost the connection to the Mac': 'Oñehundi che joaju Mac ndive',
    'I stopped to be safe. If something was under way, check it in the app.':
      'Apyta tekorosãrã. Oĩ ramo oikóva hína, ehecha app-pe.',
    'Resume comes back when the connection does.': 'Eñepyrũ jey oujeýta joaju oujey vove.',
    'This Mac is already in use': 'Ko Mac ojepuruma hína',
    'Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.':
      'Ambue ñomongeta oipuru hína Skyberga ko Mac-pe. Ndaipe’ái avavégui iñemurã.',
    'You are using the Mac': 'Nde reipuru hína pe Mac',
    'I wait for you to finish. Ask again whenever you like.':
      'Aha’arõta remohu’ã peve. Ejerure jey reipota vove.',
    'I do not act in this app': 'Che namba’apói ko app-pe',
    'This app is protected. Here I do not read the screen, point or act.':
      'Ko app oñeñangareko hese. Ápe namoñe’ẽi pantálla, ndahechaukái ha namba’apói.',
    'I captured nothing. You can still ask with text.':
      'Ndajapyhýi mba’eve. Ikatu gueteri reporandu jehai rupive.',
    'Your own key is not responding': 'Nde llave tee nombohovái',
    'The key is missing.': 'Ndaipóri llave.',
    'TypeSafe refused the key.': 'TypeSafe ombotove pe llave.',
    'TypeSafe did not answer.': 'TypeSafe nombohovái.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.':
      'Che ndahasái Mexerica Cloud-pe: upéva nde añoite reiporavo.',
    'Mexerica Cloud is not responding': 'Mexerica Cloud nombohovái',
    'I did not use your own key: that choice is yours alone.':
      'Ndaipurúi nde llave tee: upéva nde añoite reiporavo.',
    'I carry on without Jev and stop when in doubt.':
      'Asegi ko pytyvõ’ỹre ha apyta naiporãi jave chéve.',
    'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.':
      'Aiporavo hag̃ua umi botón ojojoguáva apytépe, tekotevẽ amondo umi botón réra oĩva pantállape. Upéva’ỹre, aiporavo ko Mac oikuaáva rupive añoite.',
    'The approval expired': 'Pe ñemoneĩ opáma',
    'The approval is no longer valid': 'Pe ñemoneĩ ndovalevéima',
    'I could not go on': 'Ndaikatúi asegi',
    'The window was not as I expected at this step, so I stopped there. Check the app before asking again.':
      'Ko pasópe ventana ndaha’éi ku aha’arõháicha, upévare apyta upépe. Ehecha app-pe erejerure jey mboyve.',
    'Action cancelled': 'Tembiapo ojeheja',
    'I stopped before finishing. Check in the app whether something was left half done.':
      'Apyta amohu’ã mboyve. Ehecha app-pe opytápa mba’e mbytépe.',
    'I could not act': 'Ndaikatúi amba’apo',
    'Controlling the Mac failed. Check in the app whether something was left half done.':
      'Ndaikatúi aisãmbyhy pe Mac. Ehecha app-pe opytápa mba’e mbytépe.',
    'I could not confirm': 'Ndaikatúi amoañete',
    'I acted, but could not confirm the result. Check in the app before going on.':
      'Amba’apo, ha katu ndaikatúi amoañete mba’épa osẽ. Ehecha app-pe esegi mboyve.',
    'That request is no longer valid': 'Upe mba’ejerure ndovalevéima',
    'The session changed while the request was on its way. Nothing was done.':
      'Sesión iñambue pe mba’ejerure og̃uahẽ aja. Ndojejapói mba’eve.',
    '1 shown': '1 ojehechauka',
    '{n} shown': '{n} ojehechauka',
    '1 done': '1 ojejapo',
    '{n} done': '{n} ojejapo',
    '1 approved': '1 oñemoneĩ',
    '{n} approved': '{n} oñemoneĩ',
    '1 cancelled': '1 ojeheja',
    '{n} cancelled': '{n} ojeheja',
    'What happened in this session': 'Mba’épa oiko ko sesión-pe',
    '1 action may have been left half done. Check it in the app.':
      '1 tembiapo ikatu opyta mbytépe. Ehecha app-pe.',
    '{n} actions may have been left half done. Check them in the app.':
      '{n} tembiapo ikatu opyta mbytépe. Ehecha app-pe.',
    'Jev source: {source}, not responding': 'Jehovasa pya’e: {source}, nombohovái',
    'Hold to talk': 'Ejopy eñe’ẽ hag̃ua',
    'Turn voice on in Settings › Voice': 'Emyandy ñe’ẽ Ñemboheko › Ñe’ẽ-pe',
    'Turn it on in Settings › Skyberga': 'Emyandy Ñemboheko › Skyberga-pe',
    Send: 'Emondo',
    'Ask or tell Skyberga what to do': 'Eporandu térã ere Skyberga-pe mba’épa ojapo va’erã',
    'Message to Skyberga': 'Marandu Skyberga-pe g̃uarã',
    'Crop expired': 'Ta’anga vore opáma',
    'Crop · {target}': 'Ta’anga vore · {target}',
    'Crop of the screen': 'Pantálla ra’anga vore',
    Review: 'Ehechajey',
    'Remove the crop': 'Eipe’a pe ta’anga vore',
    'Pending: review it before sending.': 'Oha’arõ: ehechajey emondo mboyve.',
    'Protected · nothing here is captured': 'Oñeñangareko hese · ápe ndojejapyhýi mba’eve',
    Protected: 'Oñeñangareko hese',
    'Pinned targets': 'Hupytyrã oñemboja va’ekue',
    '{n} of {max}': '{n} umi {max}-gui',
    '{n} of {max} targets pinned': '{n} umi {max} hupytyrãgui oñemboja',
    'Remove target {n}: {label}, in {app}': 'Eipe’a hupytyrã {n}: {label}, {app}-pe',
    'Clear the pinned targets': 'Emboguepa hupytyrã oñemboja va’ekue',
    Clear: 'Emboguepa',
    'Crop of target {n}': 'Hupytyrã {n} ra’anga vore',
    'That is the limit of {max} targets. Remove one to pin another.':
      '{max} hupytyrã peve añoite. Eipe’a peteĩ emboja hag̃ua ambue.',
    'Dragging an area · {w} × {h} pt': 'Ojeporavo hína peteĩ área · {w} × {h} pt',
    'That target was already gone.': 'Upe hupytyrã noñembojavéima kuri.',
    'I could not change the pinned targets. Nothing was changed.':
      'Ndaikatúi amoambue umi hupytyrã oñemboja va’ekue. Mba’eve noñemoambuéi.',
    'Answer from Skyberga': 'Skyberga ñembohovái',
    'About what you pointed at.': 'Pe rehechauka va’ekue rehegua.',
    Copy: 'Ekopia',
    Copied: 'Oñekopia',
    'Paste into the app': 'Emboja app-pe',
    Pasted: 'Oñemboja',
    'Open in the conversation': 'Embojuruja ñomongetápe',
    'I do not paste here: this app is protected.': 'Namboja mo’ãi ápe: ko app oñeñangareko hese.',
    'I do not paste: the window changed since your question.':
      'Namboja mo’ãi: ovetã iñambue reporandu rire.',
    'I do not paste: a password field is in focus.': 'Namboja mo’ãi: ñe’ẽñemi renda ojeporavo.',
    'I do not paste: the place it was meant for is gone.':
      'Namboja mo’ãi: pe tenda ohotahápe ndaipovéima.',
    'I do not paste: pasting is not allowed in this place.':
      'Namboja mo’ãi: ko tendápe noñemoneĩri oñemboja.',
    'Nothing was pasted.': 'Noñembojái mba’eve.',
    'This is no longer the current answer. Nothing was done.':
      'Kóva ndaha’evéima pe ñembohovái ko’ag̃agua. Ndojejapói mba’eve.',
    'Mexerica does not allow this here. Nothing was done.':
      'Mexerica nomoneĩri kóva ápe. Ndojejapói mba’eve.',
    'I could not reach Mexerica. Nothing was done.':
      'Ndaikatúi añe’ẽ Mexerica ndive. Ndojejapói mba’eve.',
    'Acting in the background in {app}': 'Omba’apo hína segundo plano-pe {app}-pe',
    'the focus moved': 'pe foco ova',
    'the value changed': 'pe valor iñambue',
    'the selection changed': 'pe jeporavo iñambue',
    'the state changed': 'pe estado iñambue',
    'the window changed': 'pe ovetã iñambue',
    'the content changed': 'pe orekóva iñambue',
    'nothing changed': 'mba’eve niñambuéi',
    'the result could not be confirmed': 'ndaikatúi oñemoañete mba’épa osẽ',
    'I pressed the control directly, without the mouse.': 'Aipuru pe control directo, ratón’ỹre.',
    'I put the focus on the control directly, without the mouse.':
      'Amoĩ pe foco pe control-pe directo, ratón’ỹre.',
    'I put the text in the field directly, without the keyboard.':
      'Amoĩ pe jehai hendápe directo, teclado’ỹre.',
    'I set the value of the field directly, without the keyboard.':
      'Amoĩ pe valor hendápe directo, teclado’ỹre.',
    'I confirmed on the control directly, without the keyboard.':
      'Amoañete pe control-pe directo, teclado’ỹre.',
    'I sent clicks, keystrokes or scrolling only to that app, without your mouse.':
      'Amondo clic, tecla térã jemongu’e upe app-pe añoite, nde ratón’ỹre.',
    'I used the mouse and the keyboard of this Mac.': 'Aipuru ko Mac ratón ha teclado.',
    'I pasted into the app.': 'Amboja app-pe.',
    'Checked: {seen}.': 'Ojehecháma: {seen}.',
    'Checked.': 'Ojehecháma.',
    'Nothing changed after the action.': 'Mba’eve niñambuéi tembiapo rire.',
    'I could not confirm the result.': 'Ndaikatúi amoañete mba’épa osẽ.',
    'Not confirmed: {seen}.': 'Noñemoañetéi: {seen}.',
    'Check it in the app before going on.': 'Ehecha app-pe esegi mboyve.',
    'I did not switch to another source: that choice is yours alone.':
      'Che ndahasái ambue hendápe: upéva nde añoite reiporavo.',
    'Gemini Decisions has no key': 'Ndaipóri Google llave',
    'Google refused the Gemini key': 'Google ombotove Gemini llave',
    'Gemini Decisions is not responding': 'Google Gemini nombohovái',
    'Gemini Decisions could not decide': 'Google Gemini ndaikatúi oiporavo',
    'OpenAI Decisions has no key': 'Ndaipóri OpenAI llave',
    'OpenAI refused the key': 'OpenAI ombotove pe llave',
    'OpenAI Decisions is not responding': 'OpenAI nombohovái',
    'OpenAI Decisions could not decide': 'OpenAI ndaikatúi oiporavo',
    'Add a key in Settings, or choose another source there.':
      'Embojoapy peteĩ llave Ñembohekópe, térã eiporavo upépe ambue.',
    'Check the key in Settings.': 'Ehecha pe llave Ñembohekópe.',
    'The answer did not come in a form I can trust, so I did not use it.':
      'Pe ñembohovái ndoúi ajerovia hag̃uáicha hese, upévare ndaipurúi.',
  },
}

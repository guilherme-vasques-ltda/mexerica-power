// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga Quick settings and error copy across all 10 app locales (English keys + 9 locale catalogs).
// Keeps Skyberga isolated from the app's global translate catalog while localizing every Quick string.
/* eslint-disable max-lines */
import type { Locale } from '../../i18n/languages.ts'

export const QUICK_PT_BR = {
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
  'Block Live mode': 'Bloquear Modo Live',
  'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
    'Encerra qualquer sessão Live do Skyberga e impede que outra comece. Transcrição local e palavra de ativação ainda não estão disponíveis.',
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
  'This instant command is not available on this device. Try asking Skyberga normally.':
    'Este comando rápido não está disponível neste dispositivo. Tente pedir normalmente ao Skyberga.',
  'Switch to Act mode to run this instant command.':
    'Mude para o modo Agir para executar este comando rápido.',
  'Instant commands cannot act on a protected app or the Skyberga panel.':
    'Comandos rápidos não atuam sobre um app protegido nem sobre o painel do Skyberga.',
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
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Finaliza cualquier sesión Live de Skyberga e impide iniciar otra. La transcripción local y la palabra de activación todavía no están disponibles.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando rápido no está disponible en este dispositivo. Prueba a pedírselo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Cambia al modo Actuar para ejecutar este comando rápido.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Los comandos rápidos no actúan sobre una app protegida ni sobre el panel de Skyberga.',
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
    'Block Live mode': 'Bloquer le mode Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Met fin à toute session Skyberga Live et empêche le démarrage d’une autre. La transcription locale et le mot d’activation ne sont pas encore disponibles.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Cette commande instantanée n’est pas disponible sur cet appareil. Demandez normalement à Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Passez en mode Agir pour exécuter cette commande instantanée.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Les commandes instantanées ne peuvent pas agir sur une app protégée ni sur le panneau Skyberga.',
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
    'Block Live mode': 'Blokir mode Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Akhiri sesi Skyberga Live yang aktif dan cegah sesi baru. Transkripsi lokal dan kata pemicu belum tersedia.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Perintah instan ini tidak tersedia di perangkat ini. Coba minta Skyberga seperti biasa.',
    'Switch to Act mode to run this instant command.':
      'Beralihlah ke mode Bertindak untuk menjalankan perintah instan ini.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Perintah instan tidak dapat bekerja pada aplikasi terlindungi atau panel Skyberga.',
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
    'Skyberga Quick': 'Skyberga クイック',
    'Enable Skyberga Quick': 'Skyberga クイックを有効にする',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '下のローカル高速機能を有効化します。各項目はメインスイッチ、保護対象アプリ、1回限りの承認に従います。',
    'Draw on screen': '画面に注釈を描く',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '対象ウィンドウ上に矢印・枠・カード・手描き注釈を表示します。表示専用でクリック・入力・リンク開封は行わず、保護対象アプリは除外されます。',
    'Instant commands': 'ローカル即時コマンド',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'モデルを使わずに描画の消去、一時停止、停止、キャンセルができます。操作モードではウェブアドレスやアプリを開けます。その他のコマンドは選んだAIモデルに送られるため、このコンピューター内だけでは処理されません。',
    'Navigation in Show me': 'ガイド中のナビゲーション',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'ガイドモード中でも軽いナビゲーション（スクロール、タブ、拡大縮小、検索、戻る、進む、再読み込み）を使えるようにします。クリック・元に戻す・アプリやURLを開く操作は引き続き実行モードが必要です。',
    'Block Live mode': 'Live モードをブロック',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Skyberga Live の実行中のセッションを終了し、新しいセッションを開始できないようにします。ローカル文字起こしと起動ワードはまだ利用できません。',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'この即時コマンドはこのデバイスでは利用できません。通常どおり Skyberga に依頼してください。',
    'Switch to Act mode to run this instant command.':
      'この即時コマンドを実行するには実行モードに切り替えてください。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '保護対象アプリや Skyberga のパネル上では即時コマンドを実行できません。',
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
    'Block Live mode': 'Live 모드 차단',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      '진행 중인 Skyberga Live 세션을 종료하고 새 세션을 차단합니다. 로컬 음성 기록과 호출 단어는 아직 사용할 수 없습니다.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '이 즉시 명령은 이 기기에서 사용할 수 없습니다. 평소처럼 Skyberga에게 요청하세요.',
    'Switch to Act mode to run this instant command.':
      '이 즉시 명령을 실행하려면 실행 모드로 전환하세요.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '보호된 앱이나 Skyberga 패널에서는 즉시 명령을 실행할 수 없습니다.',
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
    'Block Live mode': 'บล็อกโหมด Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'จบเซสชัน Skyberga Live ที่กำลังทำงานและป้องกันการเริ่มเซสชันใหม่ ยังไม่รองรับการถอดเสียงในเครื่องและคำปลุก',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'คำสั่งทันทีนี้ไม่พร้อมใช้งานบนอุปกรณ์นี้ ลองสั่ง Skyberga ตามปกติ',
    'Switch to Act mode to run this instant command.': 'สลับไปที่โหมดลงมือทำเพื่อใช้คำสั่งทันทีนี้',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'คำสั่งทันทีไม่สามารถทำงานบนแอปที่ปกป้องหรือแผงของ Skyberga ได้',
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
    'Skyberga Quick': 'Skyberga 快捷模式',
    'Enable Skyberga Quick': '启用 Skyberga 快捷模式',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '开启下方的本地快捷功能。每项始终遵循总开关、受保护应用和单次批准规则。',
    'Draw on screen': '屏幕标注',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允许 Skyberga 在目标窗口上绘制箭头、方框、卡片和笔迹。仅用于视觉展示，绝不点击、输入或打开链接，受保护应用保持排除。',
    'Instant commands': '本地即时指令',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '无需模型即可清除绘图、暂停、停止或取消。在操作模式下可打开网页地址或应用。其他指令会发送到你选择的 AI 模型，因此不只在这台电脑上处理。',
    'Navigation in Show me': '指引模式下允许导航',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '允许在指引模式下执行轻量导航指令（滚动、标签页、缩放、查找、后退、前进和刷新）。点击、撤销以及打开应用或网址仍需执行模式。',
    'Block Live mode': '阻止 Live 模式',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      '结束正在运行的 Skyberga Live 会话并阻止新会话。本地转写和唤醒词尚不可用。',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '此设备暂不支持该即时指令。请像平时一样向 Skyberga 提问。',
    'Switch to Act mode to run this instant command.': '请切换到执行模式后再运行该即时指令。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '即时指令无法作用于受保护的应用或 Skyberga 自身面板。',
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
    'Skyberga Quick': 'Skyberga 快速模式',
    'Enable Skyberga Quick': '啟用 Skyberga 快速模式',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '開啟下方的本機快速功能。每項一律遵守總開關、受保護應用程式與單次核准規則。',
    'Draw on screen': '螢幕標註',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允許 Skyberga 在目標視窗上繪製箭頭、方框、卡片與筆跡。僅供視覺顯示，絕不點擊、輸入或開啟連結，受保護應用程式維持排除。',
    'Instant commands': '本機即時指令',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '無需模型即可清除繪圖、暫停、停止或取消。在操作模式下可開啟網頁地址或應用程式。其他指令會傳送到你選擇的 AI 模型，因此不只在這台電腦上處理。',
    'Navigation in Show me': '引導模式下允許導覽',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '允許在引導模式下執行輕量導覽指令（捲動、分頁、縮放、尋找、上一頁、下一頁與重新整理）。點擊、復原及開啟應用程式或網址仍需執行模式。',
    'Block Live mode': '封鎖 Live 模式',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      '結束執行中的 Skyberga Live 工作階段並阻止新工作階段。本機轉錄和喚醒詞尚未提供。',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '此裝置尚未支援該即時指令，請像平常一樣向 Skyberga 提問。',
    'Switch to Act mode to run this instant command.': '請切換至執行模式後再執行該即時指令。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '即時指令無法作用於受保護的應用程式或 Skyberga 自身面板。',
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
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Termina cualquier sesión Live de Skyberga e impide iniciar otra. La transcripción local y la palabra de activación todavía no están disponibles.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando rápido no está disponible en este dispositivo. Probá pedírselo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Cambiá al modo Actuar para ejecutar este comando rápido.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Los comandos rápidos no actúan sobre una app protegida ni sobre el panel de Skyberga.',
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
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Termina qualquer sessão Live ativa do Skyberga e impede o início de outra. A transcrição local e a palavra de ativação ainda não estão disponíveis.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando instantâneo não está disponível neste dispositivo. Tente pedir normalmente ao Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Mude para o modo Agir para executar este comando instantâneo.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Os comandos instantâneos não podem agir numa app protegida nem no painel do Skyberga.',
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
    'Block Live mode': 'Live मोड ब्लॉक करें',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'किसी भी सक्रिय Skyberga Live सत्र को समाप्त करता है और नया शुरू होने से रोकता है। स्थानीय ट्रांसक्रिप्शन और वेक वर्ड अभी उपलब्ध नहीं हैं।',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'यह तुरंत कमांड इस डिवाइस पर उपलब्ध नहीं है। सामान्य रूप से Skyberga से पूछें।',
    'Switch to Act mode to run this instant command.':
      'इस तुरंत कमांड को चलाने के लिए काम करें मोड पर जाएँ।',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'तुरंत कमांड सुरक्षित ऐप या Skyberga पैनल पर काम नहीं कर सकते।',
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
    'Block Live mode': 'Blocca modalità Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Termina qualsiasi sessione Live attiva di Skyberga e impedisce di avviarne un’altra. Trascrizione locale e parola di attivazione non sono ancora disponibili.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Questo comando istantaneo non è disponibile su questo dispositivo. Prova a chiederlo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Passa alla modalità Agisci per eseguire questo comando istantaneo.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'I comandi istantanei non possono agire su un’app protetta o sul pannello di Skyberga.',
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
    'Block Live mode': 'Live মোড ব্লক করুন',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'চলমান যেকোনো Skyberga Live সেশন শেষ করে এবং নতুনটি শুরু হতে দেয় না। লোকাল ট্রান্সক্রিপশন ও ওয়েক ওয়ার্ড এখনো নেই।',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'এই তাৎক্ষণিক কমান্ডটি এই ডিভাইসে নেই। স্বাভাবিকভাবে Skyberga-কে বলুন।',
    'Switch to Act mode to run this instant command.':
      'এই তাৎক্ষণিক কমান্ড চালাতে কাজ করুন মোডে যান।',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'তাৎক্ষণিক কমান্ড সুরক্ষিত অ্যাপ বা Skyberga প্যানেলে কাজ করতে পারে না।',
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
    'Block Live mode': 'Заблокировать режим Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Завершает любую активную сессию Skyberga Live и запрещает запускать новую. Локальная транскрипция и слово активации пока недоступны.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Эта быстрая команда недоступна на этом устройстве. Попробуйте попросить Skyberga как обычно.',
    'Switch to Act mode to run this instant command.':
      'Переключитесь в режим «Действовать», чтобы выполнить эту быструю команду.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Быстрые команды не работают в защищённых приложениях и панели Skyberga.',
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
    'Block Live mode': 'Live موڈ بلاک کریں',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'کسی بھی فعال Skyberga Live سیشن کو ختم کرتا ہے اور نیا شروع ہونے سے روکتا ہے۔ مقامی ٹرانسکرپشن اور ویک ورڈ ابھی دستیاب نہیں۔',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'یہ فوری کمانڈ اس ڈیوائس پر دستیاب نہیں ہے۔ عام طریقے سے Skyberga سے کہیں۔',
    'Switch to Act mode to run this instant command.':
      'یہ فوری کمانڈ چلانے کے لیے عمل کریں موڈ پر جائیں۔',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'فوری کمانڈز محفوظ ایپ یا Skyberga پینل پر کام نہیں کر سکتیں۔',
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
    'Block Live mode': 'Ejoko Live módo',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Ombopaha Skyberga Live ha ndohejavéi oñepyrũ ambue. Transcripción local ha ñe’ẽ oñepyrũva ndaipóri gueteri.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Ko jerure pya’e ndaipóri ko tembiporúpe. Ejerure jepiguáicha Skyberga-pe.',
    'Switch to Act mode to run this instant command.':
      'Ehasa Ejapo módope rejapo haguã ko jerure pya’e.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Jerure pya’e ndaikatúi omba’apo app oñangarekóva térã Skyberga panel-pe.',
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
    'Block Live mode': 'Live-Modus blockieren',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Beendet jede aktive Skyberga-Live-Sitzung und verhindert den Start einer neuen. Lokale Transkription und Aktivierungswort sind noch nicht verfügbar.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Dieser Sofortbefehl ist auf diesem Gerät nicht verfügbar. Frag Skyberga einfach normal.',
    'Switch to Act mode to run this instant command.':
      'Wechsle in den Modus Handeln, um diesen Sofortbefehl auszuführen.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Sofortbefehle können nicht auf geschützte Apps oder das Skyberga-Panel wirken.',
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
    'Block Live mode': 'Zablokuj tryb Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Kończy każdą aktywną sesję Skyberga Live i zapobiega uruchamianiu kolejnej. Lokalna transkrypcja i słowo wybudzania nie są jeszcze dostępne.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'To szybkie polecenie jest niedostępne na tym urządzeniu. Poproś Skyberga normalnie.',
    'Switch to Act mode to run this instant command.':
      'Przełącz się w tryb Działaj, aby uruchomić to szybkie polecenie.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Szybkie polecenia nie mogą działać na chronionej aplikacji ani panelu Skyberga.',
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
    'Block Live mode': 'Заблокувати режим Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Завершує будь-яку активну сесію Skyberga Live і не дає почати нову. Локальна транскрипція та слово активації ще недоступні.',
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
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Ця швидка команда недоступна на цьому пристрої. Попросіть Skyberga звичайним способом.',
    'Switch to Act mode to run this instant command.':
      'Перемкніться в режим «Діяти», щоб виконати цю швидку команду.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Швидкі команди не працюють у захищених застосунках і панелі Skyberga.',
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

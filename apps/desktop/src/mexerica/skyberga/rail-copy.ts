// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga on the app rail, in every app locale (English keys + one catalog per locale).
/* eslint-disable max-lines */
import { locale } from '../../i18n/index.ts'
import { englishText } from '../../i18n/languages.ts'

import type { Locale } from '../../i18n/languages.ts'

export const RAIL_PT_BR = {
  'Skyberga: could not check. Click to try again.':
    'Skyberga: não deu para conferir. Clique para tentar de novo.',
  'Skyberga: on': 'Skyberga: ligado',
  'Skyberga: off': 'Skyberga: desligado',
  'Skyberga needs a permission on this Mac': 'O Skyberga precisa de uma permissão neste Mac',
  'Mexerica needs Accessibility to act in other apps for you.':
    'O Mexerica precisa de Acessibilidade para agir nos outros apps por você.',
  'Mexerica needs Screen Recording to see the window it works in.':
    'O Mexerica precisa de Gravação de Tela para ver a janela em que trabalha.',
  'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
    'Depois da atualização, o macOS precisa que você desligue e ligue o Mexerica em Gravação de Tela.',
  'Open System Settings': 'Abrir Ajustes do Sistema',
  'Not now': 'Agora não',
  'Open one of your conversations, then click Skyberga again.':
    'Abra uma das suas conversas e clique no Skyberga de novo.',
  'Skyberga could not be switched. Try again.': 'Não deu para mudar o Skyberga. Tente de novo.',
} as const

export type RailKey = keyof typeof RAIL_PT_BR

export const RAIL_LOCALES: Record<Exclude<Locale, 'en'>, Record<RailKey, string>> = {
  'pt-BR': RAIL_PT_BR,
  es: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: no se pudo comprobar. Haz clic para intentarlo de nuevo.',
    'Skyberga: on': 'Skyberga: activado',
    'Skyberga: off': 'Skyberga: desactivado',
    'Skyberga needs a permission on this Mac': 'Skyberga necesita un permiso en este Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica necesita Accesibilidad para actuar en otras apps por ti.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica necesita Grabación de pantalla para ver la ventana en la que trabaja.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Tras la actualización, macOS necesita que desactives y vuelvas a activar Mexerica en Grabación de pantalla.',
    'Open System Settings': 'Abrir Ajustes del Sistema',
    'Not now': 'Ahora no',
    'Open one of your conversations, then click Skyberga again.':
      'Abre una de tus conversaciones y vuelve a hacer clic en Skyberga.',
    'Skyberga could not be switched. Try again.':
      'No se pudo cambiar Skyberga. Inténtalo de nuevo.',
  },
  fr: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga : vérification impossible. Cliquez pour réessayer.',
    'Skyberga: on': 'Skyberga : activé',
    'Skyberga: off': 'Skyberga : désactivé',
    'Skyberga needs a permission on this Mac': 'Skyberga a besoin d’une autorisation sur ce Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica a besoin de l’Accessibilité pour agir dans d’autres apps à votre place.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica a besoin de l’Enregistrement de l’écran pour voir la fenêtre où il travaille.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Après la mise à jour, macOS vous demande de désactiver puis réactiver Mexerica dans Enregistrement de l’écran.',
    'Open System Settings': 'Ouvrir Réglages Système',
    'Not now': 'Pas maintenant',
    'Open one of your conversations, then click Skyberga again.':
      'Ouvrez une de vos conversations, puis cliquez de nouveau sur Skyberga.',
    'Skyberga could not be switched. Try again.': 'Impossible de changer Skyberga. Réessayez.',
  },
  id: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: tidak dapat diperiksa. Klik untuk mencoba lagi.',
    'Skyberga: on': 'Skyberga: aktif',
    'Skyberga: off': 'Skyberga: nonaktif',
    'Skyberga needs a permission on this Mac': 'Skyberga memerlukan izin di Mac ini',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica memerlukan Aksesibilitas untuk bertindak di aplikasi lain untuk Anda.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica memerlukan Perekaman Layar untuk melihat jendela tempatnya bekerja.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Setelah pembaruan, macOS memerlukan Anda menonaktifkan lalu mengaktifkan lagi Mexerica di Perekaman Layar.',
    'Open System Settings': 'Buka Pengaturan Sistem',
    'Not now': 'Nanti saja',
    'Open one of your conversations, then click Skyberga again.':
      'Buka salah satu percakapan Anda, lalu klik Skyberga lagi.',
    'Skyberga could not be switched. Try again.': 'Skyberga tidak dapat diubah. Coba lagi.',
  },
  ja: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga：確認できませんでした。クリックしてもう一度お試しください。',
    'Skyberga: on': 'Skyberga：オン',
    'Skyberga: off': 'Skyberga：オフ',
    'Skyberga needs a permission on this Mac': 'Skyberga にはこの Mac での許可が必要です',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica がほかのアプリで操作するには「アクセシビリティ」が必要です。',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica が作業中のウインドウを見るには「画面収録」が必要です。',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'アップデート後は、「画面収録」で Mexerica をいったんオフにしてから、もう一度オンにする必要があります。',
    'Open System Settings': 'システム設定を開く',
    'Not now': '今はしない',
    'Open one of your conversations, then click Skyberga again.':
      '自分の会話を 1 つ開いてから、もう一度 Skyberga をクリックしてください。',
    'Skyberga could not be switched. Try again.':
      'Skyberga を切り替えられませんでした。もう一度お試しください。',
  },
  ko: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: 확인하지 못했습니다. 클릭하여 다시 시도하세요.',
    'Skyberga: on': 'Skyberga: 켜짐',
    'Skyberga: off': 'Skyberga: 꺼짐',
    'Skyberga needs a permission on this Mac': 'Skyberga에 이 Mac의 권한이 필요합니다',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica가 다른 앱에서 대신 작업하려면 손쉬운 사용 권한이 필요합니다.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica가 작업 중인 창을 보려면 화면 기록 권한이 필요합니다.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      '업데이트 후에는 화면 기록에서 Mexerica를 껐다가 다시 켜야 합니다.',
    'Open System Settings': '시스템 설정 열기',
    'Not now': '나중에',
    'Open one of your conversations, then click Skyberga again.':
      '내 대화 중 하나를 연 다음 Skyberga를 다시 클릭하세요.',
    'Skyberga could not be switched. Try again.':
      'Skyberga를 전환하지 못했습니다. 다시 시도하세요.',
  },
  th: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: ตรวจสอบไม่ได้ คลิกเพื่อลองอีกครั้ง',
    'Skyberga: on': 'Skyberga: เปิด',
    'Skyberga: off': 'Skyberga: ปิด',
    'Skyberga needs a permission on this Mac': 'Skyberga ต้องการสิทธิ์บน Mac เครื่องนี้',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica ต้องการสิทธิ์การช่วยการเข้าถึงเพื่อทำงานในแอปอื่นแทนคุณ',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica ต้องการสิทธิ์การบันทึกหน้าจอเพื่อดูหน้าต่างที่กำลังทำงาน',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'หลังอัปเดต macOS ต้องการให้คุณปิดแล้วเปิด Mexerica อีกครั้งในการบันทึกหน้าจอ',
    'Open System Settings': 'เปิดการตั้งค่าระบบ',
    'Not now': 'ไว้ทีหลัง',
    'Open one of your conversations, then click Skyberga again.':
      'เปิดการสนทนาของคุณสักรายการ แล้วคลิก Skyberga อีกครั้ง',
    'Skyberga could not be switched. Try again.': 'เปลี่ยน Skyberga ไม่ได้ ลองอีกครั้ง',
  },
  'zh-CN': {
    'Skyberga: could not check. Click to try again.': 'Skyberga：无法检查。点击重试。',
    'Skyberga: on': 'Skyberga：已开启',
    'Skyberga: off': 'Skyberga：已关闭',
    'Skyberga needs a permission on this Mac': 'Skyberga 需要这台 Mac 上的一项权限',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica 需要“辅助功能”权限才能替你在其他应用中操作。',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica 需要“屏幕录制”权限才能看到它工作的窗口。',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      '更新后，macOS 需要你在“屏幕录制”中关闭再重新开启 Mexerica。',
    'Open System Settings': '打开系统设置',
    'Not now': '暂不',
    'Open one of your conversations, then click Skyberga again.':
      '请先打开你的一个对话，然后再次点击 Skyberga。',
    'Skyberga could not be switched. Try again.': '无法切换 Skyberga，请重试。',
  },
  'zh-TW': {
    'Skyberga: could not check. Click to try again.': 'Skyberga：無法檢查。點按再試一次。',
    'Skyberga: on': 'Skyberga：已開啟',
    'Skyberga: off': 'Skyberga：已關閉',
    'Skyberga needs a permission on this Mac': 'Skyberga 需要這台 Mac 上的一項權限',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica 需要「輔助使用」權限才能替你在其他 App 中操作。',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica 需要「螢幕錄製」權限才能看到它工作的視窗。',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      '更新後，macOS 需要你在「螢幕錄製」中關閉再重新開啟 Mexerica。',
    'Open System Settings': '打開系統設定',
    'Not now': '暫不',
    'Open one of your conversations, then click Skyberga again.':
      '請先開啟你的一個對話，然後再次點按 Skyberga。',
    'Skyberga could not be switched. Try again.': '無法切換 Skyberga，請再試一次。',
  },
  'es-AR': {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: no se pudo comprobar. Hacé clic para intentar de nuevo.',
    'Skyberga: on': 'Skyberga: activado',
    'Skyberga: off': 'Skyberga: desactivado',
    'Skyberga needs a permission on this Mac': 'Skyberga necesita un permiso en este Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica necesita Accesibilidad para actuar en otras apps por vos.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica necesita Grabación de pantalla para ver la ventana en la que trabaja.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Después de la actualización, macOS necesita que desactives y vuelvas a activar Mexerica en Grabación de pantalla.',
    'Open System Settings': 'Abrir Ajustes del Sistema',
    'Not now': 'Ahora no',
    'Open one of your conversations, then click Skyberga again.':
      'Abrí una de tus conversaciones y volvé a hacer clic en Skyberga.',
    'Skyberga could not be switched. Try again.': 'No se pudo cambiar Skyberga. Intentá de nuevo.',
  },
  'pt-PT': {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: não foi possível verificar. Clique para tentar novamente.',
    'Skyberga: on': 'Skyberga: ligado',
    'Skyberga: off': 'Skyberga: desligado',
    'Skyberga needs a permission on this Mac': 'O Skyberga precisa de uma permissão neste Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'O Mexerica precisa de Acessibilidade para agir noutras apps por si.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'O Mexerica precisa de Gravação do ecrã para ver a janela em que trabalha.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Após a atualização, o macOS precisa que desligue e volte a ligar o Mexerica em Gravação do ecrã.',
    'Open System Settings': 'Abrir Definições do Sistema',
    'Not now': 'Agora não',
    'Open one of your conversations, then click Skyberga again.':
      'Abra uma das suas conversas e clique novamente no Skyberga.',
    'Skyberga could not be switched. Try again.':
      'Não foi possível mudar o Skyberga. Tente novamente.',
  },
  hi: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: जाँच नहीं हो सकी। फिर कोशिश करने के लिए क्लिक करें।',
    'Skyberga: on': 'Skyberga: चालू',
    'Skyberga: off': 'Skyberga: बंद',
    'Skyberga needs a permission on this Mac': 'Skyberga को इस Mac पर एक अनुमति चाहिए',
    'Mexerica needs Accessibility to act in other apps for you.':
      'आपके लिए अन्य ऐप में काम करने हेतु Mexerica को एक्सेसिबिलिटी चाहिए।',
    'Mexerica needs Screen Recording to see the window it works in.':
      'जिस विंडो में वह काम करता है उसे देखने के लिए Mexerica को स्क्रीन रिकॉर्डिंग चाहिए।',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'अपडेट के बाद, macOS चाहता है कि आप स्क्रीन रिकॉर्डिंग में Mexerica को बंद करके फिर चालू करें।',
    'Open System Settings': 'सिस्टम सेटिंग्स खोलें',
    'Not now': 'अभी नहीं',
    'Open one of your conversations, then click Skyberga again.':
      'अपनी कोई बातचीत खोलें, फिर Skyberga पर दोबारा क्लिक करें।',
    'Skyberga could not be switched. Try again.': 'Skyberga बदला नहीं जा सका। फिर कोशिश करें।',
  },
  it: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: impossibile verificare. Fai clic per riprovare.',
    'Skyberga: on': 'Skyberga: attivo',
    'Skyberga: off': 'Skyberga: disattivato',
    'Skyberga needs a permission on this Mac': 'Skyberga richiede un’autorizzazione su questo Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica richiede Accessibilità per agire in altre app per te.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica richiede Registrazione schermo per vedere la finestra in cui lavora.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Dopo l’aggiornamento, macOS richiede di disattivare e riattivare Mexerica in Registrazione schermo.',
    'Open System Settings': 'Apri Impostazioni di Sistema',
    'Not now': 'Non ora',
    'Open one of your conversations, then click Skyberga again.':
      'Apri una delle tue conversazioni, poi fai di nuovo clic su Skyberga.',
    'Skyberga could not be switched. Try again.': 'Impossibile cambiare Skyberga. Riprova.',
  },
  bn: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: যাচাই করা যায়নি। আবার চেষ্টা করতে ক্লিক করুন।',
    'Skyberga: on': 'Skyberga: চালু',
    'Skyberga: off': 'Skyberga: বন্ধ',
    'Skyberga needs a permission on this Mac': 'এই Mac-এ Skyberga-র একটি অনুমতি দরকার',
    'Mexerica needs Accessibility to act in other apps for you.':
      'আপনার হয়ে অন্য অ্যাপে কাজ করতে Mexerica-র অ্যাক্সেসিবিলিটি দরকার।',
    'Mexerica needs Screen Recording to see the window it works in.':
      'যে উইন্ডোতে কাজ করছে তা দেখতে Mexerica-র স্ক্রিন রেকর্ডিং দরকার।',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'আপডেটের পর macOS চায় আপনি স্ক্রিন রেকর্ডিং-এ Mexerica বন্ধ করে আবার চালু করুন।',
    'Open System Settings': 'সিস্টেম সেটিংস খুলুন',
    'Not now': 'এখন নয়',
    'Open one of your conversations, then click Skyberga again.':
      'আপনার একটি কথোপকথন খুলুন, তারপর আবার Skyberga-তে ক্লিক করুন।',
    'Skyberga could not be switched. Try again.': 'Skyberga বদলানো যায়নি। আবার চেষ্টা করুন।',
  },
  ru: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: не удалось проверить. Нажмите, чтобы попробовать ещё раз.',
    'Skyberga: on': 'Skyberga: вкл.',
    'Skyberga: off': 'Skyberga: выкл.',
    'Skyberga needs a permission on this Mac': 'Skyberga нужно разрешение на этом Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica нужен Универсальный доступ, чтобы действовать в других приложениях за вас.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica нужна Запись экрана, чтобы видеть окно, в котором он работает.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'После обновления macOS требует выключить и снова включить Mexerica в разделе «Запись экрана».',
    'Open System Settings': 'Открыть Системные настройки',
    'Not now': 'Не сейчас',
    'Open one of your conversations, then click Skyberga again.':
      'Откройте одну из своих бесед и снова нажмите на Skyberga.',
    'Skyberga could not be switched. Try again.':
      'Не удалось переключить Skyberga. Попробуйте ещё раз.',
  },
  ur: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: جانچ نہیں ہو سکی۔ دوبارہ کوشش کے لیے کلک کریں۔',
    'Skyberga: on': 'Skyberga: آن',
    'Skyberga: off': 'Skyberga: بند',
    'Skyberga needs a permission on this Mac': 'Skyberga کو اس Mac پر ایک اجازت درکار ہے',
    'Mexerica needs Accessibility to act in other apps for you.':
      'آپ کے لیے دوسری ایپس میں کام کرنے کے لیے Mexerica کو رسائی درکار ہے۔',
    'Mexerica needs Screen Recording to see the window it works in.':
      'جس ونڈو میں یہ کام کرتا ہے اسے دیکھنے کے لیے Mexerica کو اسکرین ریکارڈنگ درکار ہے۔',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'اپ ڈیٹ کے بعد، macOS چاہتا ہے کہ آپ اسکرین ریکارڈنگ میں Mexerica کو بند کر کے دوبارہ آن کریں۔',
    'Open System Settings': 'سسٹم ترتیبات کھولیں',
    'Not now': 'ابھی نہیں',
    'Open one of your conversations, then click Skyberga again.':
      'اپنی کوئی گفتگو کھولیں، پھر Skyberga پر دوبارہ کلک کریں۔',
    'Skyberga could not be switched. Try again.': 'Skyberga تبدیل نہیں ہو سکا۔ دوبارہ کوشش کریں۔',
  },
  gn: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: ndaikatúi ojehecha. Eikutu eñeha’ã jey hag̃ua.',
    'Skyberga: on': 'Skyberga: myendy',
    'Skyberga: off': 'Skyberga: ogue',
    'Skyberga needs a permission on this Mac': 'Skyberga oikotevẽ ñemoneĩ ko Mac-pe',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica oikotevẽ Jeikeha omba’apo haguã ambue app-pe nderehehápe.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica oikotevẽ Pantálla ñongatu ohecha haguã ventana omba’apohápe.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Oñembohekopyahu rire, macOS oipota embogue ha emyendy jey Mexerica Pantálla ñongatúpe.',
    'Open System Settings': 'Eipe’a Sistema Ñemohenda',
    'Not now': 'Ko’ágã nahániri',
    'Open one of your conversations, then click Skyberga again.':
      'Embojuruja peteĩ ne ñemongeta ha eikutu jey Skyberga.',
    'Skyberga could not be switched. Try again.': 'Ndaikatúi oñemoambue Skyberga. Eñeha’ã jey.',
  },
  de: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: konnte nicht geprüft werden. Klicke, um es erneut zu versuchen.',
    'Skyberga: on': 'Skyberga: ein',
    'Skyberga: off': 'Skyberga: aus',
    'Skyberga needs a permission on this Mac': 'Skyberga benötigt eine Berechtigung auf diesem Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica benötigt Bedienungshilfen, um in anderen Apps für dich zu handeln.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica benötigt Bildschirmaufnahme, um das Fenster zu sehen, in dem es arbeitet.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Nach dem Update musst du Mexerica in Bildschirmaufnahme aus- und wieder einschalten.',
    'Open System Settings': 'Systemeinstellungen öffnen',
    'Not now': 'Nicht jetzt',
    'Open one of your conversations, then click Skyberga again.':
      'Öffne eine deiner Unterhaltungen und klicke dann erneut auf Skyberga.',
    'Skyberga could not be switched. Try again.':
      'Skyberga konnte nicht umgeschaltet werden. Versuch es erneut.',
  },
  pl: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: nie udało się sprawdzić. Kliknij, aby spróbować ponownie.',
    'Skyberga: on': 'Skyberga: wł.',
    'Skyberga: off': 'Skyberga: wył.',
    'Skyberga needs a permission on this Mac': 'Skyberga wymaga uprawnienia na tym Macu',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica potrzebuje Dostępności, aby działać w innych aplikacjach za ciebie.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica potrzebuje Nagrywania ekranu, aby widzieć okno, w którym pracuje.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Po aktualizacji macOS wymaga wyłączenia i ponownego włączenia Mexerica w Nagrywaniu ekranu.',
    'Open System Settings': 'Otwórz Ustawienia systemowe',
    'Not now': 'Nie teraz',
    'Open one of your conversations, then click Skyberga again.':
      'Otwórz jedną ze swoich rozmów i ponownie kliknij Skyberga.',
    'Skyberga could not be switched. Try again.':
      'Nie udało się przełączyć Skyberga. Spróbuj ponownie.',
  },
  uk: {
    'Skyberga: could not check. Click to try again.':
      'Skyberga: не вдалося перевірити. Натисніть, щоб спробувати ще раз.',
    'Skyberga: on': 'Skyberga: увімк.',
    'Skyberga: off': 'Skyberga: вимк.',
    'Skyberga needs a permission on this Mac': 'Skyberga потрібен дозвіл на цьому Mac',
    'Mexerica needs Accessibility to act in other apps for you.':
      'Mexerica потрібна Доступність, щоб діяти в інших застосунках за вас.',
    'Mexerica needs Screen Recording to see the window it works in.':
      'Mexerica потрібен Запис екрана, щоб бачити вікно, у якому він працює.',
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.':
      'Після оновлення macOS потребує вимкнути й знову ввімкнути Mexerica у «Записі екрана».',
    'Open System Settings': 'Відкрити Системні параметри',
    'Not now': 'Не зараз',
    'Open one of your conversations, then click Skyberga again.':
      'Відкрийте одну зі своїх розмов і знову натисніть на Skyberga.',
    'Skyberga could not be switched. Try again.':
      'Не вдалося перемкнути Skyberga. Спробуйте ще раз.',
  },
}

export function railText(key: RailKey, language: Locale = locale): string {
  return language === 'en' ? englishText(key) : RAIL_LOCALES[language][key]
}

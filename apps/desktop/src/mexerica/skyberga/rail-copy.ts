// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Skyberga switch on the app rail, in all 10 app locales (English keys + 9 catalogs).
import { locale } from '../../i18n/index.ts'
import { englishText } from '../../i18n/languages.ts'

import type { Locale } from '../../i18n/languages.ts'

export const RAIL_PT_BR = {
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
  'Skyberga could not be switched. Try again.': 'Não deu para mudar o Skyberga. Tente de novo.',
} as const

export type RailKey = keyof typeof RAIL_PT_BR

export const RAIL_LOCALES: Record<Exclude<Locale, 'en'>, Record<RailKey, string>> = {
  'pt-BR': RAIL_PT_BR,
  es: {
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
    'Skyberga could not be switched. Try again.':
      'No se pudo cambiar Skyberga. Inténtalo de nuevo.',
  },
  fr: {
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
    'Skyberga could not be switched. Try again.': 'Impossible de changer Skyberga. Réessayez.',
  },
  id: {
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
    'Skyberga could not be switched. Try again.': 'Skyberga tidak dapat diubah. Coba lagi.',
  },
  ja: {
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
    'Skyberga could not be switched. Try again.':
      'Skyberga を切り替えられませんでした。もう一度お試しください。',
  },
  ko: {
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
    'Skyberga could not be switched. Try again.':
      'Skyberga를 전환하지 못했습니다. 다시 시도하세요.',
  },
  th: {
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
    'Skyberga could not be switched. Try again.': 'เปลี่ยน Skyberga ไม่ได้ ลองอีกครั้ง',
  },
  'zh-CN': {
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
    'Skyberga could not be switched. Try again.': '无法切换 Skyberga，请重试。',
  },
  'zh-TW': {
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
    'Skyberga could not be switched. Try again.': '無法切換 Skyberga，請再試一次。',
  },
}

export function railText(key: RailKey, language: Locale = locale): string {
  return language === 'en' ? englishText(key) : RAIL_LOCALES[language][key]
}

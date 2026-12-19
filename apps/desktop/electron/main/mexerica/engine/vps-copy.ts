import { matchLocale } from '../../../../src/i18n/languages.ts'

import type { Locale } from '../../../../src/i18n/languages.ts'

type Problem = 'vault' | 'package'

const messages: Record<Locale, Record<Problem, string>> = {
  en: {
    vault:
      'The built-in engine is unavailable. Unlock Secret Service for the agent account and share the “mexerica-engine” vault item with this computer.',
    package: 'The built-in engine is unavailable. Check the Linux agent installation.',
  },
  'pt-BR': {
    vault:
      'O motor integrado está indisponível. Desbloqueie o Secret Service na conta do agente e compartilhe o item “mexerica-engine” do cofre com este computador.',
    package: 'O motor integrado está indisponível. Verifique a instalação do agente no Linux.',
  },
  es: {
    vault:
      'El motor integrado no está disponible. Desbloquea Secret Service en la cuenta del agente y comparte el elemento «mexerica-engine» de la bóveda con este equipo.',
    package: 'El motor integrado no está disponible. Revisa la instalación del agente en Linux.',
  },
  fr: {
    vault:
      'Le moteur intégré est indisponible. Déverrouillez Secret Service pour le compte de l’agent et partagez l’élément « mexerica-engine » du coffre avec cet ordinateur.',
    package: 'Le moteur intégré est indisponible. Vérifiez l’installation de l’agent sous Linux.',
  },
  id: {
    vault:
      'Mesin bawaan tidak tersedia. Buka kunci Secret Service untuk akun agen dan bagikan item “mexerica-engine” di brankas dengan komputer ini.',
    package: 'Mesin bawaan tidak tersedia. Periksa instalasi agen di Linux.',
  },
  ja: {
    vault:
      '内蔵エンジンを利用できません。エージェントのアカウントで Secret Service のロックを解除し、保管庫の「mexerica-engine」をこのコンピューターと共有してください。',
    package:
      '内蔵エンジンを利用できません。Linux エージェントが正しくインストールされているか確認してください。',
  },
  ko: {
    vault:
      '내장 엔진을 사용할 수 없습니다. 에이전트 계정에서 Secret Service의 잠금을 해제하고 보관함의 “mexerica-engine” 항목을 이 컴퓨터와 공유하세요.',
    package: '내장 엔진을 사용할 수 없습니다. Linux 에이전트 설치 상태를 확인하세요.',
  },
  th: {
    vault:
      'ไม่สามารถใช้เอนจินในตัวได้ โปรดปลดล็อก Secret Service สำหรับบัญชีเอเจนต์ แล้วแชร์รายการ “mexerica-engine” ในคลังลับกับคอมพิวเตอร์เครื่องนี้',
    package: 'ไม่สามารถใช้เอนจินในตัวได้ โปรดตรวจสอบการติดตั้งเอเจนต์บน Linux',
  },
  'zh-CN': {
    vault:
      '内置引擎不可用。请为代理程序账户解锁 Secret Service，并将保管库中的“mexerica-engine”项共享给此电脑。',
    package: '内置引擎不可用。请检查 Linux 代理程序的安装情况。',
  },
  'zh-TW': {
    vault:
      '無法使用內建引擎。請為代理程式帳號解鎖 Secret Service，並將保管庫中的「mexerica-engine」項目分享給這部電腦。',
    package: '無法使用內建引擎。請檢查 Linux 代理程式的安裝狀態。',
  },
  'es-AR': {
    vault:
      'El motor integrado no está disponible. Desbloqueá Secret Service en la cuenta del asistente y compartí el elemento «mexerica-engine» de la bóveda con este equipo.',
    package: 'El motor integrado no está disponible. Revisá la instalación del asistente en Linux.',
  },
  'pt-PT': {
    vault:
      'O motor integrado não está disponível. Desbloqueie o Secret Service na conta do assistente e partilhe o item “mexerica-engine” do cofre com este computador.',
    package:
      'O motor integrado não está disponível. Verifique a instalação do assistente no Linux.',
  },
  hi: {
    vault:
      'बिल्ट-इन इंजन उपलब्ध नहीं है। सहायक खाते के लिए Secret Service अनलॉक करें और वॉल्ट से “mexerica-engine” आइटम इस कंप्यूटर के साथ साझा करें।',
    package: 'बिल्ट-इन इंजन उपलब्ध नहीं है। Linux सहायक इंस्टॉलेशन की जाँच करें।',
  },
  it: {
    vault:
      'Il motore integrato non è disponibile. Sblocca Secret Service per l’account dell’assistente e condividi l’elemento “mexerica-engine” del caveau con questo computer.',
    package:
      'Il motore integrato non è disponibile. Controlla l’installazione dell’assistente su Linux.',
  },
  bn: {
    vault:
      'বিল্ট-ইন ইঞ্জিন অনুপলব্ধ। সহায়ক অ্যাকাউন্টের জন্য Secret Service আনলক করুন এবং ভল্ট থেকে “mexerica-engine” আইটেমটি এই কম্পিউটারের সাথে শেয়ার করুন।',
    package: 'বিল্ট-ইন ইঞ্জিন অনুপলব্ধ। Linux সহায়ক ইনস্টলেশন পরীক্ষা করুন।',
  },
  ru: {
    vault:
      'Встроенный движок недоступен. Разблокируйте Secret Service для аккаунта помощника и поделитесь элементом «mexerica-engine» из хранилища с этим компьютером.',
    package: 'Встроенный движок недоступен. Проверьте установку помощника в Linux.',
  },
  ur: {
    vault:
      'ان بلٹ انجن دستیاب نہیں ہے۔ اسسٹنٹ اکاؤنٹ کے لیے Secret Service ان لاک کریں اور والٹ کا “mexerica-engine” آئٹم اس کمپیوٹر کے ساتھ شیئر کریں۔',
    package: 'ان بلٹ انجن دستیاب نہیں ہے۔ Linux اسسٹنٹ کی انسٹالیشن چیک کریں۔',
  },
  gn: {
    vault:
      'Motor oĩva hyepýpe ndaipóri. Eipe’a Secret Service pytyvõhára mba’etégui ha emoherakuã “mexerica-engine” ryru ko komputador ndive.',
    package: 'Motor oĩva hyepýpe ndaipóri. Ehechajey Linux pytyvõhára ñemohenda.',
  },
  de: {
    vault:
      'Die integrierte Engine ist nicht verfügbar. Entsperre Secret Service für das Assistentenkonto und teile den Tresoreintrag „mexerica-engine“ mit diesem Computer.',
    package: 'Die integrierte Engine ist nicht verfügbar. Prüfe die Linux-Assistenteninstallation.',
  },
  pl: {
    vault:
      'Wbudowany silnik jest niedostępny. Odblokuj Secret Service dla konta asystenta i udostępnij element „mexerica-engine” z sejfu temu komputerowi.',
    package: 'Wbudowany silnik jest niedostępny. Sprawdź instalację asystenta w systemie Linux.',
  },
  uk: {
    vault:
      'Вбудований рушій недоступний. Розблокуйте Secret Service для облікового запису помічника та поділіться елементом «mexerica-engine» зі сховища з цим комп’ютером.',
    package: 'Вбудований рушій недоступний. Перевірте інсталяцію помічника в Linux.',
  },
}

export function vpsMessage(problem: Problem): string {
  const { LC_ALL, LC_MESSAGES, LANG } = process.env
  const tag = (LC_ALL || LC_MESSAGES || LANG || '').split(/[.@]/u)[0] ?? ''
  const locale = matchLocale(tag.replaceAll('_', '-')) ?? 'en'

  return messages[locale][problem]
}

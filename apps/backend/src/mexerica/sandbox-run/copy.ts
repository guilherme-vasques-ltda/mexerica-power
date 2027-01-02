import type { SupportedLanguage } from '@/mexerica/error-copy'

// Shown before the account or device label, which can be supplied by a team.
export const destinations: Record<SupportedLanguage, [string, string, string]> = {
  en: ['New paid sandbox', 'Offline container', 'Existing computer shell'],
  'pt-BR': ['Nova sandbox paga', 'Contêiner sem rede', 'Terminal do computador atual'],
  'pt-PT': ['Nova sandbox paga', 'Contentor sem rede', 'Terminal do computador atual'],
  es: ['Nueva sandbox de pago', 'Contenedor sin red', 'Terminal del equipo existente'],
  'es-AR': ['Nueva sandbox paga', 'Contenedor sin red', 'Terminal del equipo existente'],
  fr: ['Nouvelle sandbox payante', 'Conteneur hors ligne', 'Terminal de l’ordinateur existant'],
  it: ['Nuova sandbox a pagamento', 'Container senza rete', 'Terminale del computer esistente'],
  de: [
    'Neue kostenpflichtige Sandbox',
    'Container ohne Netzwerk',
    'Terminal des vorhandenen Computers',
  ],
  pl: ['Nowa płatna piaskownica', 'Kontener bez sieci', 'Terminal istniejącego komputera'],
  ru: ['Новая платная песочница', 'Контейнер без сети', 'Терминал существующего компьютера'],
  uk: ['Нова платна пісочниця', 'Контейнер без мережі', 'Термінал наявного комп’ютера'],
  hi: ['नया सशुल्क सैंडबॉक्स', 'बिना नेटवर्क का कंटेनर', 'मौजूदा कंप्यूटर का टर्मिनल'],
  bn: ['নতুন পেইড স্যান্ডবক্স', 'নেটওয়ার্কবিহীন কন্টেইনার', 'বর্তমান কম্পিউটারের টার্মিনাল'],
  ur: ['نیا بامعاوضہ سینڈ باکس', 'نیٹ ورک کے بغیر کنٹینر', 'موجودہ کمپیوٹر کا ٹرمینل'],
  gn: ['Sandbox pyahu ojepagáva', 'Contenedor ñanduti’ỹre', 'Terminal mohendaha oĩmavape'],
  id: ['Sandbox berbayar baru', 'Kontainer tanpa jaringan', 'Terminal komputer yang ada'],
  ja: ['新しい有料サンドボックス', 'ネットワークなしのコンテナ', '既存のコンピューターの端末'],
  ko: ['새 유료 샌드박스', '네트워크 없는 컨테이너', '기존 컴퓨터 터미널'],
  th: [
    'แซนด์บ็อกซ์ใหม่แบบเสียเงิน',
    'คอนเทนเนอร์แบบไม่มีเครือข่าย',
    'เทอร์มินัลของคอมพิวเตอร์ที่มีอยู่',
  ],
  'zh-Hans': ['新建付费沙箱', '无网络容器', '现有计算机终端'],
  'zh-Hant': ['新增付費沙箱', '無網路容器', '現有電腦終端機'],
}

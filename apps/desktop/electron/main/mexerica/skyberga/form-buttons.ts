// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that the Bot says belongs to a form sends it, whatever it is called: "I want to join".
// Only those known to do something else with the form do not.
import { careOf } from './careful-labels.ts'

const list = (words: string) =>
  words
    .normalize('NFKC')
    .split('|')
    .map((word) => word.trim())
/** To move inside the form, to look for something or to keep what was written. */
const ELSEWHERE = new Set(
  list(`
    next | back | previous | search | find | save | save draft | edit | clear | add | close
    | próximo | próxima | avançar | voltar | anterior | buscar | pesquisar | procurar | salvar | salvar rascunho | guardar
    | editar | limpar | adicionar | fechar | seguinte
    | siguiente | atrás | volver | añadir | agregar | cerrar
    | suivant | précédent | retour | rechercher | enregistrer | modifier | ajouter | fermer
    | avanti | indietro | cerca | salva | modifica | aggiungi | chiudi
    | weiter | zurück | suchen | speichern | bearbeiten | hinzufügen | schließen
    | dalej | wstecz | szukaj | zapisz | edytuj | dodaj | zamknij
    | далее | назад | поиск | найти | сохранить | изменить | добавить | закрыть
    | далі | пошук | знайти | зберегти | змінити | додати | закрити
    | berikutnya | kembali | cari | simpan | ubah | tambah | tutup
    | 次へ | 戻る | 検索 | 保存 | 編集 | 追加 | 閉じる | 다음 | 뒤로 | 이전 | 검색 | 저장 | 편집 | 추가 | 닫기
    | 下一步 | 上一步 | 返回 | 搜索 | 搜尋 | 儲存 | 编辑 | 編輯 | 添加 | 新增 | 关闭 | 關閉
    | ถัดไป | ย้อนกลับ | ค้นหา | บันทึก | แก้ไข | เพิ่ม | ปิด
    | अगला | वापस | खोजें | सहेजें | संपादित करें | जोड़ें | बंद करें
    | পরবর্তী | ফিরে যান | খুঁজুন | সংরক্ষণ করুন | সম্পাদনা করুন | যোগ করুন | বন্ধ করুন
    | اگلا | واپس | تلاش کریں | محفوظ کریں | ترمیم کریں | شامل کریں | بند کریں
  `),
)

export function sendsForm(label: string): boolean {
  const name = label.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
  // Without the arrow or the dots beside it.
  const bare = (name.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')
  const care = careOf(name)

  return !care.undoes && !care.denies && !ELSEWHERE.has(bare)
}

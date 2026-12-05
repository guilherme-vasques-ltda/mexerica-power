//! The language of what `mexerica` prints for the Bot's files: the terminal's locale (LC_ALL,
//! LC_MESSAGES, LANG), mapped like the app maps a language, with English when none matches.

/// The app's languages other than English, in the order of each row of `TEXTS`.
const LANGS: [&str; 9] = ["pt-BR", "es", "fr", "id", "ja", "ko", "th", "zh-CN", "zh-TW"];

#[rustfmt::skip]
const TEXTS: [(&str, [&str; 9]); 31] = [
    ("{percent}% used · {used} of {limit} · {free} free", [
        "{percent}% usado · {used} de {limit} · {free} livres",
        "{percent}% usado · {used} de {limit} · {free} libres",
        "{percent} % utilisé · {used} sur {limit} · {free} libres",
        "{percent}% terpakai · {used} dari {limit} · {free} tersisa",
        "{percent}% 使用 · {limit} 中 {used} · 空き {free}",
        "{percent}% 사용 · {limit} 중 {used} · {free} 남음",
        "ใช้ไป {percent}% · {used} จาก {limit} · ว่าง {free}",
        "已用 {percent}% · {used} / {limit} · 剩余 {free}",
        "已用 {percent}% · {used} / {limit} · 剩餘 {free}",
    ]),
    ("No space left. The Bot cannot keep new files until you free some up.", [
        "Sem espaço. O Bot não consegue guardar arquivos novos até você liberar espaço.",
        "Sin espacio. El Bot no puede guardar archivos nuevos hasta que liberes espacio.",
        "Plus d’espace. Le Bot ne peut plus garder de nouveaux fichiers tant que vous n’en libérez pas.",
        "Ruang habis. Bot tidak dapat menyimpan file baru sampai Anda mengosongkan ruang.",
        "空き容量がありません。容量を空けるまで、Bot は新しいファイルを保存できません。",
        "공간이 없습니다. 공간을 확보할 때까지 Bot이 새 파일을 보관할 수 없습니다.",
        "พื้นที่เต็ม Bot เก็บไฟล์ใหม่ไม่ได้จนกว่าคุณจะเพิ่มพื้นที่",
        "空间已满。在你释放空间之前，Bot 无法保存新文件。",
        "空間已滿。在你釋出空間之前，Bot 無法保存新檔案。",
    ]),
    ("Almost out of space. Delete files or empty the trash to free some up.", [
        "Quase sem espaço. Apague arquivos ou esvazie a lixeira para liberar espaço.",
        "Casi sin espacio. Borra archivos o vacía la papelera para liberar espacio.",
        "Presque plus d’espace. Supprimez des fichiers ou videz la corbeille pour en libérer.",
        "Ruang hampir habis. Hapus file atau kosongkan tempat sampah untuk mengosongkan ruang.",
        "空き容量がほとんどありません。ファイルを削除するか、ゴミ箱を空にしてください。",
        "공간이 거의 없습니다. 파일을 삭제하거나 휴지통을 비워 공간을 확보하세요.",
        "พื้นที่ใกล้เต็ม ลบไฟล์หรือล้างถังขยะเพื่อเพิ่มพื้นที่",
        "空间快用完了。删除文件或清空回收站以释放空间。",
        "空間快用完了。刪除檔案或清空垃圾桶以釋出空間。",
    ]),
    ("No space for files on this account. The Bot cannot keep new files.", [
        "Sem espaço para arquivos nesta conta. O Bot não consegue guardar arquivos novos.",
        "No hay espacio para archivos en esta cuenta. El Bot no puede guardar archivos nuevos.",
        "Aucun espace pour les fichiers sur ce compte. Le Bot ne peut pas garder de nouveaux fichiers.",
        "Tidak ada ruang untuk file di akun ini. Bot tidak dapat menyimpan file baru.",
        "このアカウントにはファイル用の容量がありません。Bot は新しいファイルを保存できません。",
        "이 계정에는 파일을 위한 공간이 없습니다. Bot이 새 파일을 보관할 수 없습니다.",
        "บัญชีนี้ไม่มีพื้นที่สำหรับไฟล์ Bot เก็บไฟล์ใหม่ไม่ได้",
        "此账户没有文件空间。Bot 无法保存新文件。",
        "此帳戶沒有檔案空間。Bot 無法保存新檔案。",
    ]),
    ("Moved {name} to the trash.", [
        "{name} foi para a lixeira.",
        "{name} se movió a la papelera.",
        "{name} a été placé dans la corbeille.",
        "{name} dipindahkan ke tempat sampah.",
        "{name} をゴミ箱に移動しました。",
        "{name}을(를) 휴지통으로 옮겼습니다.",
        "ย้าย {name} ไปที่ถังขยะแล้ว",
        "已将 {name} 移到回收站。",
        "已將 {name} 移到垃圾桶。",
    ]),
    ("Restored {name}.", [
        "{name} foi restaurado.",
        "{name} se restauró.",
        "{name} a été restauré.",
        "{name} dipulihkan.",
        "{name} を復元しました。",
        "{name}을(를) 복원했습니다.",
        "กู้คืน {name} แล้ว",
        "已恢复 {name}。",
        "已還原 {name}。",
    ]),
    ("The trash is empty.", [
        "A lixeira está vazia.",
        "La papelera está vacía.",
        "La corbeille est vide.",
        "Tempat sampah kosong.",
        "ゴミ箱は空です。",
        "휴지통이 비어 있습니다.",
        "ถังขยะว่างเปล่า",
        "回收站是空的。",
        "垃圾桶是空的。",
    ]),
    ("Received", [
        "Recebidos",
        "Recibidos",
        "Reçus",
        "Diterima",
        "受信済み",
        "받은 파일",
        "ได้รับ",
        "已接收",
        "已接收",
    ]),
    ("Generated", [
        "Gerados",
        "Generados",
        "Générés",
        "Dibuat",
        "生成済み",
        "생성됨",
        "สร้างแล้ว",
        "已生成",
        "已產生",
    ]),
    ("Conversations", [
        "Conversas",
        "Conversaciones",
        "Conversations",
        "Percakapan",
        "会話",
        "대화",
        "การสนทนา",
        "对话",
        "對話",
    ]),
    ("Backups", [
        "Backups",
        "Copias de seguridad",
        "Sauvegardes",
        "Cadangan",
        "バックアップ",
        "백업",
        "ข้อมูลสำรอง",
        "备份",
        "備份",
    ]),
    ("Exports", [
        "Exportações",
        "Exportaciones",
        "Exports",
        "Ekspor",
        "エクスポート",
        "내보내기",
        "การส่งออก",
        "导出",
        "匯出",
    ]),
    ("Trash", [
        "Lixeira",
        "Papelera",
        "Corbeille",
        "Tempat sampah",
        "ゴミ箱",
        "휴지통",
        "ถังขยะ",
        "回收站",
        "垃圾桶",
    ]),
    ("Not available", [
        "Indisponível",
        "No disponible",
        "Indisponible",
        "Tidak tersedia",
        "利用できません",
        "사용할 수 없음",
        "ไม่พร้อมใช้งาน",
        "不可用",
        "無法使用",
    ]),
    ("Deleted for good on {date}", [
        "Será apagado de vez em {date}",
        "Se borrará para siempre el {date}",
        "Supprimé définitivement le {date}",
        "Dihapus permanen pada {date}",
        "{date} に完全に削除されます",
        "{date}에 영구 삭제됨",
        "จะถูกลบถาวรในวันที่ {date}",
        "将于 {date} 永久删除",
        "將於 {date} 永久刪除",
    ]),
    ("{count} files", [
        "{count} arquivos",
        "{count} archivos",
        "{count} fichiers",
        "{count} file",
        "{count} ファイル",
        "파일 {count}개",
        "{count} ไฟล์",
        "{count} 个文件",
        "{count} 個檔案",
    ]),
    ("1 file", [
        "1 arquivo",
        "1 archivo",
        "1 fichier",
        "1 file",
        "ファイル 1 個",
        "파일 1개",
        "1 ไฟล์",
        "1 个文件",
        "1 個檔案",
    ]),
    ("Nothing in this folder.", [
        "Nada nesta pasta.",
        "No hay nada en esta carpeta.",
        "Rien dans ce dossier.",
        "Tidak ada apa pun di folder ini.",
        "このフォルダには何もありません。",
        "이 폴더에 아무것도 없습니다.",
        "ไม่มีอะไรในโฟลเดอร์นี้",
        "此文件夹中没有内容。",
        "此資料夾中沒有內容。",
    ]),
    ("Bot files: {size}", [
        "Arquivos do Bot: {size}",
        "Archivos del Bot: {size}",
        "Fichiers du Bot : {size}",
        "File Bot: {size}",
        "Bot のファイル: {size}",
        "Bot 파일: {size}",
        "ไฟล์ของ Bot: {size}",
        "Bot 文件：{size}",
        "Bot 檔案：{size}",
    ]),
    ("Bot files are not available on this server.", [
        "Os arquivos do Bot não estão disponíveis neste servidor.",
        "Los archivos del Bot no están disponibles en este servidor.",
        "Les fichiers du Bot ne sont pas disponibles sur ce serveur.",
        "File Bot tidak tersedia di server ini.",
        "このサーバーでは Bot のファイルを利用できません。",
        "이 서버에서는 Bot 파일을 사용할 수 없습니다.",
        "เซิร์ฟเวอร์นี้ไม่มีไฟล์ของ Bot",
        "此服务器不提供 Bot 文件。",
        "此伺服器不提供 Bot 檔案。",
    ]),
    ("{id} is not a file id.", [
        "{id} não é um id de arquivo.",
        "{id} no es un id de archivo.",
        "{id} n’est pas un identifiant de fichier.",
        "{id} bukan id file.",
        "{id} はファイル ID ではありません。",
        "{id}은(는) 파일 ID가 아닙니다.",
        "{id} ไม่ใช่ id ของไฟล์",
        "{id} 不是文件 ID。",
        "{id} 不是檔案 ID。",
    ]),
    ("The server answered without a download link.", [
        "O servidor respondeu sem um link de download.",
        "El servidor respondió sin un enlace de descarga.",
        "Le serveur a répondu sans lien de téléchargement.",
        "Server menjawab tanpa tautan unduhan.",
        "サーバーからダウンロードリンクが返されませんでした。",
        "서버가 다운로드 링크 없이 응답했습니다.",
        "เซิร์ฟเวอร์ตอบกลับโดยไม่มีลิงก์ดาวน์โหลด",
        "服务器的回应中没有下载链接。",
        "伺服器的回應中沒有下載連結。",
    ]),
    ("No file named {name}; `mexerica files list BOT` shows them.", [
        "Nenhum arquivo com o nome {name}; `mexerica files list BOT` mostra os arquivos.",
        "Ningún archivo se llama {name}; `mexerica files list BOT` los muestra.",
        "Aucun fichier nommé {name} ; `mexerica files list BOT` les affiche.",
        "Tidak ada file bernama {name}; `mexerica files list BOT` menampilkannya.",
        "{name} という名前のファイルはありません。`mexerica files list BOT` で一覧を表示できます。",
        "{name} 이름의 파일이 없습니다. `mexerica files list BOT`로 목록을 볼 수 있습니다.",
        "ไม่มีไฟล์ชื่อ {name} ใช้ `mexerica files list BOT` เพื่อดูไฟล์",
        "没有名为 {name} 的文件；用 `mexerica files list BOT` 查看文件。",
        "沒有名為 {name} 的檔案；用 `mexerica files list BOT` 查看檔案。",
    ]),
    ("More than one file is named {name}; use its id.", [
        "Mais de um arquivo tem o nome {name}; use o id.",
        "Más de un archivo se llama {name}; usa su id.",
        "Plusieurs fichiers s’appellent {name} ; utilisez son identifiant.",
        "Lebih dari satu file bernama {name}; gunakan id-nya.",
        "{name} という名前のファイルが複数あります。ID を指定してください。",
        "{name} 이름의 파일이 여러 개입니다. ID를 사용하세요.",
        "มีไฟล์ชื่อ {name} มากกว่าหนึ่งไฟล์ ใช้ id ของไฟล์แทน",
        "有多个文件名为 {name}；请使用其 ID。",
        "有多個檔案名為 {name}；請使用其 ID。",
    ]),
    ("This Bot has no id.", [
        "Este Bot não tem id.",
        "Este Bot no tiene id.",
        "Ce Bot n’a pas d’identifiant.",
        "Bot ini tidak memiliki id.",
        "この Bot には ID がありません。",
        "이 Bot에는 ID가 없습니다.",
        "Bot นี้ไม่มี id",
        "此 Bot 没有 ID。",
        "此 Bot 沒有 ID。",
    ]),
    ("Saved {path} ({size}).", [
        "{path} salvo ({size}).",
        "Se guardó {path} ({size}).",
        "{path} enregistré ({size}).",
        "{path} disimpan ({size}).",
        "{path} を保存しました（{size}）。",
        "{path}을(를) 저장했습니다({size}).",
        "บันทึก {path} แล้ว ({size})",
        "已保存 {path}（{size}）。",
        "已儲存 {path}（{size}）。",
    ]),
    ("Could not download the file: {error}", [
        "Não foi possível baixar o arquivo: {error}",
        "No se pudo descargar el archivo: {error}",
        "Impossible de télécharger le fichier : {error}",
        "Tidak dapat mengunduh file: {error}",
        "ファイルをダウンロードできませんでした: {error}",
        "파일을 다운로드할 수 없습니다: {error}",
        "ดาวน์โหลดไฟล์ไม่ได้: {error}",
        "无法下载文件：{error}",
        "無法下載檔案：{error}",
    ]),
    ("Could not download the file (status {status}).", [
        "Não foi possível baixar o arquivo (status {status}).",
        "No se pudo descargar el archivo (estado {status}).",
        "Impossible de télécharger le fichier (statut {status}).",
        "Tidak dapat mengunduh file (status {status}).",
        "ファイルをダウンロードできませんでした（ステータス {status}）。",
        "파일을 다운로드할 수 없습니다(상태 {status}).",
        "ดาวน์โหลดไฟล์ไม่ได้ (สถานะ {status})",
        "无法下载文件（状态 {status}）。",
        "無法下載檔案（狀態 {status}）。",
    ]),
    ("{path} already exists.", [
        "{path} já existe.",
        "{path} ya existe.",
        "{path} existe déjà.",
        "{path} sudah ada.",
        "{path} はすでに存在します。",
        "{path}이(가) 이미 있습니다.",
        "{path} มีอยู่แล้ว",
        "{path} 已存在。",
        "{path} 已存在。",
    ]),
    ("Could not create {path}: {error}", [
        "Não foi possível criar {path}: {error}",
        "No se pudo crear {path}: {error}",
        "Impossible de créer {path} : {error}",
        "Tidak dapat membuat {path}: {error}",
        "{path} を作成できませんでした: {error}",
        "{path}을(를) 만들 수 없습니다: {error}",
        "สร้าง {path} ไม่ได้: {error}",
        "无法创建 {path}：{error}",
        "無法建立 {path}：{error}",
    ]),
    ("Could not save {path}: {error}", [
        "Não foi possível salvar {path}: {error}",
        "No se pudo guardar {path}: {error}",
        "Impossible d’enregistrer {path} : {error}",
        "Tidak dapat menyimpan {path}: {error}",
        "{path} を保存できませんでした: {error}",
        "{path}을(를) 저장할 수 없습니다: {error}",
        "บันทึก {path} ไม่ได้: {error}",
        "无法保存 {path}：{error}",
        "無法儲存 {path}：{error}",
    ]),
];

/// The app's language for a locale such as `pt_BR.UTF-8` or `zh_TW`; None for English or unknown.
pub fn match_locale(tag: &str) -> Option<&'static str> {
    let lower = tag.split(['.', '@']).next().unwrap_or("").replace('_', "-").to_lowercase();
    let first = lower.split('-').next().unwrap_or("");
    if first == "zh" {
        let traditional = lower.split('-').skip(1).any(|part| matches!(part, "tw" | "hk" | "mo" | "hant"));
        return Some(if traditional { "zh-TW" } else { "zh-CN" });
    }
    if first == "pt" {
        return Some("pt-BR");
    }
    LANGS.iter().copied().find(|lang| *lang == first)
}

/// The terminal's language, read the way POSIX does: LC_ALL, then LC_MESSAGES, then LANG.
pub fn current() -> Option<&'static str> {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|name| std::env::var(name).ok())
        .find(|value| !value.is_empty())
        .and_then(|value| match_locale(&value))
}

/// `text` in `lang`, with each `{name}` filled; the English text when there is no translation.
pub fn tr_in(lang: Option<&str>, text: &str, vars: &[(&str, &str)]) -> String {
    let index = lang.and_then(|lang| LANGS.iter().position(|l| *l == lang));
    let found = TEXTS.iter().find(|(english, _)| *english == text);
    let mut out = match (found, index) {
        (Some((_, row)), Some(i)) => row[i].to_string(),
        _ => text.to_string(),
    };
    for (name, value) in vars {
        out = out.replace(&format!("{{{name}}}"), value);
    }
    out
}

/// `text` in the terminal's language.
pub fn tr(text: &str, vars: &[(&str, &str)]) -> String {
    tr_in(current(), text, vars)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locales_map_like_the_app() {
        assert_eq!(match_locale("pt_BR.UTF-8"), Some("pt-BR"));
        assert_eq!(match_locale("pt_PT"), Some("pt-BR"));
        assert_eq!(match_locale("zh_TW.UTF-8"), Some("zh-TW"));
        assert_eq!(match_locale("zh_CN"), Some("zh-CN"));
        assert_eq!(match_locale("ja_JP.UTF-8"), Some("ja"));
        assert_eq!(match_locale("en_US.UTF-8"), None);
        assert_eq!(match_locale("C"), None);
    }

    #[test]
    fn every_text_is_translated_and_keeps_its_placeholders() {
        for (english, row) in TEXTS {
            for (lang, text) in LANGS.iter().zip(row) {
                assert!(!text.is_empty(), "{lang}: {english}");
                for name in [
                    "{percent}",
                    "{used}",
                    "{limit}",
                    "{free}",
                    "{name}",
                    "{date}",
                    "{count}",
                    "{size}",
                    "{id}",
                    "{path}",
                    "{error}",
                    "{status}",
                ] {
                    assert_eq!(english.contains(name), text.contains(name), "{lang} {name}: {english}");
                }
            }
        }
        assert_eq!(tr_in(Some("pt-BR"), "Restored {name}.", &[("name", "a.pdf")]), "a.pdf foi restaurado.");
        assert_eq!(tr_in(None, "Restored {name}.", &[("name", "a.pdf")]), "Restored a.pdf.");
    }
}

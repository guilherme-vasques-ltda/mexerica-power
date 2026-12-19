//! A person whose account was deleted (MEP-1272). The server anonymizes them: a conversation's
//! owner carries `removed: true` and the English "Removed person". The CLI shows its own label in
//! the terminal's language; an older server never sends the flag and the name is kept.

use serde_json::Value;

use super::lang;

/// The owner's name in the terminal's language.
pub fn owner_name(owner: &Value) -> Option<String> {
    person_name(owner, lang::current())
}

/// The name to show for a person object: the label for a removed person, else its `name`.
pub fn person_name(person: &Value, lang: Option<&str>) -> Option<String> {
    if person["removed"] == true {
        return Some(lang::tr_in(lang, "Removed person", &[]));
    }
    person["name"].as_str().map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_removed_owner_shows_the_label_in_the_terminal_language() {
        let owner = json!({ "id": "u1", "name": "Removed person", "email": "", "avatarURL": "", "removed": true });
        assert_eq!(person_name(&owner, Some("pt-BR")).as_deref(), Some("Pessoa removida"));
        assert_eq!(person_name(&owner, Some("zh-TW")).as_deref(), Some("已刪除的使用者"));
        assert_eq!(person_name(&owner, None).as_deref(), Some("Removed person"));
    }

    #[test]
    fn an_owner_without_the_flag_keeps_its_name() {
        assert_eq!(person_name(&json!({ "id": "u2", "name": "Ada" }), Some("pt-BR")).as_deref(), Some("Ada"));
        assert_eq!(
            person_name(&json!({ "id": "u2", "name": "Ada", "removed": false }), Some("pt-BR")).as_deref(),
            Some("Ada")
        );
        assert_eq!(
            person_name(&json!({ "id": "u2", "name": "Ada", "removed": "true" }), Some("pt-BR")).as_deref(),
            Some("Ada")
        );
        assert_eq!(person_name(&Value::Null, Some("pt-BR")), None);
    }
}

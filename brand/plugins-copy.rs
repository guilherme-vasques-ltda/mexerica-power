const NAME: &str = "Mexerica Plugins";
const LEGACY: &str = "Composio";

fn word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

pub fn error_message(message: &str) -> String {
    let mut output = String::new();
    let mut copied = 0;
    for (start, _) in message.match_indices(LEGACY) {
        let end = start + LEGACY.len();
        let left = message[..start].as_bytes().last().copied();
        let right = message[end..].as_bytes();
        let managed = right
            .strip_prefix(b"-managed")
            .is_some_and(|rest| !rest.first().copied().is_some_and(word));
        if left.is_some_and(|byte| word(byte) || b"./-".contains(&byte))
            || (!managed
                && right.first().is_some_and(|&byte| {
                    word(byte)
                        || b"/-".contains(&byte)
                        || (byte == b'.' && right.get(1).copied().is_some_and(word))
                }))
        {
            continue;
        }
        output.push_str(&message[copied..start]);
        output.push_str(NAME);
        copied = end;
    }
    output.push_str(&message[copied..]);
    output
}

#[cfg(test)]
mod tests {
    use super::error_message;

    #[test]
    fn brands_prose_without_renaming_protocol_values() {
        let text = "Composio: Composio-managed OAuth. /teams/demo/composio/execute https://Composio.dev Composio_ID";
        assert_eq!(
            error_message(text),
            "Mexerica Plugins: Mexerica Plugins-managed OAuth. /teams/demo/composio/execute https://Composio.dev Composio_ID"
        );
    }
}

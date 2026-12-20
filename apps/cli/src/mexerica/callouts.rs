//! Renders GitHub callout markers (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`,
//! `[!CAUTION]`) as localized prefixes in the CLI terminal view.

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};

use crate::mexerica::lang::tr_in;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CalloutKind {
    Note,
    Tip,
    Important,
    Warning,
    Caution,
}

impl CalloutKind {
    pub fn english_prefix(self) -> &'static str {
        match self {
            Self::Note => "Note:",
            Self::Tip => "Tip:",
            Self::Important => "Important:",
            Self::Warning => "Warning:",
            Self::Caution => "Caution:",
        }
    }

    pub fn color(self) -> Color {
        match self {
            Self::Note => Color::Blue,
            Self::Tip => Color::Green,
            Self::Important => Color::Magenta,
            Self::Warning => Color::Yellow,
            Self::Caution => Color::Red,
        }
    }
}

/// Parses a blockquote content line starting with `[!NOTE]`..`[!CAUTION]` and optional title.
pub fn parse_marker(rest: &str) -> Option<(CalloutKind, Option<&str>)> {
    let trimmed = rest.trim();
    let after_open = trimmed.strip_prefix("[!")?;
    let close = after_open.find(']')?;
    let kind = match after_open[..close].to_ascii_uppercase().as_str() {
        "NOTE" => CalloutKind::Note,
        "TIP" => CalloutKind::Tip,
        "IMPORTANT" => CalloutKind::Important,
        "WARNING" => CalloutKind::Warning,
        "CAUTION" => CalloutKind::Caution,
        _ => return None,
    };
    let tail = &after_open[close + 1..];
    if tail.is_empty() {
        return Some((kind, None));
    }
    if !tail.starts_with(' ') && !tail.starts_with('\t') {
        return None;
    }
    let title = tail.trim();
    Some((kind, if title.is_empty() { None } else { Some(title) }))
}

/// Formats a callout header line in the given locale (`None` = English).
pub fn format_header_in(lang: Option<&str>, kind: CalloutKind, title: Option<&str>) -> Line<'static> {
    let prefix = tr_in(lang, kind.english_prefix(), &[]);
    let accent = Style::default().fg(kind.color()).add_modifier(Modifier::BOLD);
    let mut spans = vec![Span::styled("│ ", Style::default().fg(kind.color())), Span::styled(prefix, accent)];
    if let Some(t) = title {
        spans.push(Span::styled(format!(" {t}"), Style::default().add_modifier(Modifier::BOLD)));
    }
    Line::from(spans)
}

/// If `rest` (the text after `> `) is a known callout marker, returns its styled header line.
pub fn render_quote_line(rest: &str) -> Option<Line<'static>> {
    let (kind, title) = parse_marker(rest)?;
    Some(format_header_in(crate::mexerica::lang::current(), kind, title))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_five_markers_and_rejects_unknown_or_incomplete() {
        assert_eq!(parse_marker("[!NOTE]"), Some((CalloutKind::Note, None)));
        assert_eq!(parse_marker("[!tip] Shortcut"), Some((CalloutKind::Tip, Some("Shortcut"))));
        assert_eq!(parse_marker("[!IMPORTANT]"), Some((CalloutKind::Important, None)));
        assert_eq!(parse_marker("[!WARNING] Care"), Some((CalloutKind::Warning, Some("Care"))));
        assert_eq!(parse_marker("[!CAUTION]"), Some((CalloutKind::Caution, None)));
        assert_eq!(parse_marker("[!FOO]"), None);
        assert_eq!(parse_marker("[!WARN"), None);
        assert_eq!(parse_marker("Normal quote"), None);
    }

    #[test]
    fn formats_localized_prefixes_for_english_and_portuguese() {
        let en = format_header_in(None, CalloutKind::Warning, Some("Check deploy"));
        let en_text: String = en.spans.iter().map(|s| s.content.as_ref()).collect();
        assert_eq!(en_text, "│ Warning: Check deploy");

        let pt = format_header_in(Some("pt-BR"), CalloutKind::Warning, None);
        let pt_text: String = pt.spans.iter().map(|s| s.content.as_ref()).collect();
        assert_eq!(pt_text, "│ Aviso:");

        let pt_caution = format_header_in(Some("pt-BR"), CalloutKind::Caution, Some("Irreversível"));
        let pt_caution_text: String = pt_caution.spans.iter().map(|s| s.content.as_ref()).collect();
        assert_eq!(pt_caution_text, "│ Cuidado: Irreversível");
    }
}

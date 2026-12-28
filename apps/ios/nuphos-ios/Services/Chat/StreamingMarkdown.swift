// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// Markdown arrives one piece at a time, so a marker is unmatched for as long
/// as it takes the model to write its other half. Rendered literally, `**重點`
/// shows its asterisks and then reflows into bold when the closer lands —
/// the jerk that makes streamed text read as crude.
///
/// Closing the open marker instead renders the tail the way it is going to
/// end up, so the only thing that changes as the rest arrives is the text.
enum StreamingMarkdown {
    /// Only ever appends; the text itself is never altered.
    static func closingOpenMarkers(in text: String) -> String {
        guard !text.isEmpty else { return text }
        var closers = ""

        // Most deltas contain only prose. Avoid allocating every line of the reply
        // and re-scanning its paragraphs for emphasis at each update.
        if text.contains("```") || text.contains("~~~") {
            var fence: Substring?
            for line in text.split(whereSeparator: \.isNewline) {
                MarkdownFence.consume(line, open: &fence)
            }
            if let fence { return text + (text.hasSuffix("\n") ? "" : "\n") + String(fence) }
        }

        let start = text.lastIndex(where: \.isNewline).map { text.index(after: $0) } ?? text.startIndex
        let last = text[start...]
        guard last.contains("*") || last.contains("`") else { return text }
        if last.drop(while: \.isWhitespace).hasPrefix("```") { return text }
        // Inside a code span even `**` is literal, so emphasis is read only
        // from what lies outside one: a half-written span must not collect an
        // emphasis closer on its way out.
        let (prose, openCodeSpan) = outsideCodeSpans(String(last))
        if openCodeSpan { closers += "`" }
        let runs = markerRuns(in: prose)
        if emphasis(runs, width: 2) { closers += "**" }
        if emphasis(runs, width: 1) { closers += "*" }

        return closers.isEmpty ? text : text + closers
    }

    /// The line with its code spans taken out, and whether one is still open.
    private static func outsideCodeSpans(_ line: String) -> (prose: String, open: Bool) {
        let pieces = line.components(separatedBy: "`")
        // Pieces alternate outside, inside, outside…, so an odd number of
        // them means every span is closed.
        let prose = pieces.enumerated().filter { $0.offset % 2 == 0 }.map(\.element).joined(separator: " ")
        return (prose, pieces.count % 2 == 0)
    }

    /// Whether the line has an opener of this marker with no closer. A `*`
    /// followed by a space is a bullet or punctuation rather than emphasis,
    /// so only a run with text right after it counts as an opener.
    private static func emphasis(_ markers: [Run], width: Int) -> Bool {
        let runs = markers.filter { $0.width == width }
        guard runs.count % 2 == 1 else { return false }
        return runs.last?.opensText == true
    }

    private struct Run {
        let width: Int
        /// Text follows the run, so it reads as an opening marker.
        let opensText: Bool
    }

    private static func markerRuns(in line: String) -> [Run] {
        var runs: [Run] = []
        let characters = Array(line)
        var index = 0
        while index < characters.count {
            guard characters[index] == "*" else { index += 1; continue }
            let start = index
            while index < characters.count, characters[index] == "*" { index += 1 }
            let after = index < characters.count ? characters[index] : " "
            runs.append(Run(width: index - start, opensText: !after.isWhitespace))
        }
        return runs
    }
}

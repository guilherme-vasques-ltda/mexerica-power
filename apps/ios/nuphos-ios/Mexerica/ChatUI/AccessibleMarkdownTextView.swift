import MarkdownView
import UIKit

/// MarkdownView 4.8.5 draws table text with Litext. Its scroll view groups the
/// labels by column, and a streaming reply can move reused labels between rows.
class AccessibleMarkdownTextView: MarkdownTextView {
    override func layoutSubviews() {
        super.layoutSubviews()
        for block in subviews where block !== textLabelView && !block.isHidden {
            for case let scroll as UIScrollView in block.subviews {
                block.layoutIfNeeded()
                exposeCells(in: scroll)
            }
        }
    }

    private func exposeCells(in scroll: UIScrollView) {
        let columns = scroll.subviews.compactMap { column -> [TextLabelView]? in
            let labels = column.subviews.compactMap { $0 as? TextLabelView }
            return labels.isEmpty ? nil : labels.sorted { $0.frame.minY < $1.frame.minY }
        }
        guard let rows = columns.first?.count else { return }
        var order: [UIView] = []
        for row in 0..<rows {
            for column in columns where column.indices.contains(row) {
                let cell = column[row]
                cell.isAccessibilityElement = true
                cell.accessibilityLabel = spokenText(cell.attributedText)
                cell.accessibilityTraits = row == 0 ? [.staticText, .header] : .staticText
                order.append(cell)
            }
        }
        order += scroll.subviews.filter { $0.isAccessibilityElement && !$0.isHidden }
        scroll.accessibilityElements = order
    }

    private func spokenText(_ text: NSAttributedString) -> String {
        let result = NSMutableAttributedString(attributedString: text)
        text.enumerateAttribute(.litextAttachment, in: NSRange(location: 0, length: text.length), options: .reverse) { value, range, _ in
            if let attachment = value as? TextLabel.Attachment {
                result.replaceCharacters(in: range, with: attachment.attributedStringRepresentation().string)
            }
        }
        return result.string
    }
}

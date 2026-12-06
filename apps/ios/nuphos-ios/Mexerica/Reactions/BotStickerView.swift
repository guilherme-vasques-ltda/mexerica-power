import SwiftUI
import UIKit

extension BotSticker {
    /// The sticker that closes the text row `rowId`, and the row's text without its emoji.
    static func closing(row rowId: String, message: ChatMessage?) -> (sticker: BotSticker, text: String)? {
        guard let message, let index = rowIndex(rowId, messageId: message.id),
              index + 1 < message.parts.count,
              case .text(let text) = message.parts[index],
              case .data(let part) = message.parts[index + 1],
              let sticker = BotSticker(name: part.name, data: part.data),
              let rest = sticker.textBefore(text.text)
        else { return nil }
        return (sticker, rest)
    }
}

/// The bot's sticker at the end of its reply; its emoji when this build has no image for it.
struct BotStickerView: View {
    let sticker: BotSticker

    var body: some View {
        if let image = UIImage(named: sticker.assetName) {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .frame(width: 128, height: 128)
                .accessibilityLabel(sticker.emoji)
        } else {
            Text(sticker.emoji).font(.largeTitle)
        }
    }
}

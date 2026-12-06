import SwiftUI
import UIKit

extension BotSticker {
    /// The sticker the text row `rowId` stands for: the mood's emoji, right before its sticker.
    init?(row rowId: String, message: ChatMessage?) {
        guard let message, let index = Self.rowIndex(rowId, messageId: message.id),
              index + 1 < message.parts.count,
              case .text(let text) = message.parts[index],
              case .data(let part) = message.parts[index + 1],
              let sticker = BotSticker(name: part.name, data: part.data),
              text.text == sticker.emoji
        else { return nil }
        self = sticker
    }
}

/// The bot's sticker under its reply; its emoji when this build has no image for it.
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

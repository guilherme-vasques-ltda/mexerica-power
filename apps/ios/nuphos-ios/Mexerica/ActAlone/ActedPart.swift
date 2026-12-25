import Foundation

extension ActedItem {
    init?(_ part: ChatPart.ToolPart) {
        guard part.state == .outputAvailable,
              let item = ActAloneContract.acted(toolName: part.toolName, output: part.output) else { return nil }
        self = item
    }
}

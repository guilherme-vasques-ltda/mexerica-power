import Foundation

/// `message-draft@1` from `packages/chat-ui` (MEP-1742): a text the person can copy and send themselves.
struct MessageDraft: Equatable, Sendable {
    var to: String?
    var subject: String?
    var body: String

    init?(_ value: JSONValue?) {
        guard let props = UIBlock.props(of: value, type: "message-draft", keys: ["to", "subject", "body"]),
              let to = UIBlock.optional(props["to"], max: 300, read: UIBlock.plainLine),
              let subject = UIBlock.optional(props["subject"], max: 200, read: UIBlock.plainLine),
              let body = UIBlock.plainText(props["body"], max: 4_000) else { return nil }
        self.to = to
        self.subject = subject
        self.body = body
    }
}

/// `status-list@1` from `packages/chat-ui` (MEP-1742): items that are done, failed or waiting, problems first.
struct StatusList: Equatable, Sendable {
    /// In the order the list shows them.
    enum Status: String, CaseIterable, Sendable { case failed, waiting, done }

    struct Item: Equatable, Sendable {
        var label: String
        var status: Status
        var detail: String?
    }

    var title: String
    var items: [Item]

    /// How many items are in each situation, without the empty ones.
    var counts: [(status: Status, count: Int)] {
        Status.allCases.compactMap { status in
            let count = items.count { $0.status == status }
            return count > 0 ? (status, count) : nil
        }
    }

    init?(_ value: JSONValue?) {
        guard let props = UIBlock.props(of: value, type: "status-list", keys: ["title", "items"]),
              let title = UIBlock.plainLine(props["title"], max: 120),
              let raw = props["items"]?.arrayValue, (1...50).contains(raw.count) else { return nil }
        var parsed: [Item] = []
        for value in raw {
            guard let item = value.objectValue, Set(item.keys).isSubset(of: ["label", "status", "detail"]),
                  let label = UIBlock.plainLine(item["label"], max: 200),
                  let status = item["status"]?.stringValue.flatMap(Status.init(rawValue:)),
                  let detail = UIBlock.optional(item["detail"], max: 300, read: UIBlock.plainLine) else { return nil }
            parsed.append(Item(label: label, status: status, detail: detail))
        }
        self.title = title
        items = Status.allCases.flatMap { status in parsed.filter { $0.status == status } }
    }
}

extension UIBlock {
    /// Text shown exactly as written: anything invisible makes the block invalid, as in the catalog,
    /// so what the person copies is what the card shows.
    static func plainText(_ value: JSONValue?, max: Int) -> String? {
        guard let string = text(value, max: max), !string.unicodeScalars.contains(where: isHidden) else { return nil }
        return string
    }

    static func plainLine(_ value: JSONValue?, max: Int) -> String? {
        guard let string = plainText(value, max: max),
              !string.unicodeScalars.contains(where: { $0 == "\n" || $0 == "\r" }) else { return nil }
        return string
    }

    private static func isHidden(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.value {
        case 0x09, 0x0A, 0x0D: false
        case 0x00...0x1F, 0x7F...0x9F, 0x200B, 0x2028...0x202E, 0x2060...0x206F, 0xFEFF, 0xE0000...0xE007F: true
        default: false
        }
    }
}

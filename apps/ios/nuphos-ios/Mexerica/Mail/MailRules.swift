import Foundation

/// A row of the person's own folders. `folder` is nil for a parent that is no label of its own, or one hidden in Gmail.
nonisolated struct MailFolderNode: Equatable, Sendable {
    /// The names from the top down, so equal names on two branches stay apart.
    let key: String
    let label: String
    var folder: MailFolder?
    var children: [MailFolderNode] = []

    func holds(_ path: String) -> Bool { children.contains { $0.folder?.path == path || $0.holds(path) } }
}

/// The rules of E-mail that need no screen, the same as Desktop's `mexerica/mail/model.ts`.
nonisolated enum MailRules {
    /// The same shapes the server accepts for an address and for a mail server's name.
    static func isAddress(_ value: String) -> Bool {
        value.utf16.count <= 254 && matches(value, #"\A(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}\z"#)
    }

    static func isHost(_ value: String) -> Bool {
        value.utf16.count <= 253 && matches(value, #"\A(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]*\z"#)
    }

    private static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }

    /// Splits on commas, semicolons and line breaks that are not inside quotes or angle brackets.
    private static func split(_ value: String) -> [String] {
        var parts = [""]
        var quoted = false
        var angled = false
        for character in value {
            if character == "\"" { quoted.toggle() }
            else if character == "<", !quoted { angled = true }
            else if character == ">", !quoted { angled = false }
            if !quoted, !angled, character == "," || character == ";" || character.isNewline { parts.append("") }
            else { parts[parts.count - 1].append(character) }
        }
        return parts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    }

    static func parseRecipients(_ value: String) -> (people: [MailPerson], invalid: Bool) {
        var invalid = false
        var people: [MailPerson] = []
        for part in split(value) {
            var name = ""
            var address = part
            if part.hasSuffix(">"), let open = part.lastIndex(of: "<") {
                address = String(part[part.index(after: open)...].dropLast())
                name = part[..<open].trimmingCharacters(in: .whitespacesAndNewlines)
                if name.count >= 2, name.hasPrefix("\""), name.hasSuffix("\"") { name = String(name.dropFirst().dropLast()) }
            }
            address = address.trimmingCharacters(in: .whitespacesAndNewlines)
            if isAddress(address) { people.append(MailPerson(name: cut(name, 200), address: address)) } else { invalid = true }
        }
        return (people, invalid)
    }

    static func formatRecipients(_ people: [MailPerson]) -> String {
        people.map { person in
            let clean = person.name.replacingOccurrences(of: "[\"<>\\r\\n]", with: " ", options: .regularExpression)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if clean.isEmpty || clean == person.address { return person.address }
            return clean.contains(where: { $0 == "," || $0 == ";" }) ? "\"\(clean)\" <\(person.address)>" : "\(clean) <\(person.address)>"
        }.joined(separator: ", ")
    }

    static func oneLine(_ value: String) -> String {
        value.replacingOccurrences(of: "[\\r\\n\\x00]", with: " ", options: .regularExpression)
    }

    /// Cuts to the server's units, which are UTF-16, without splitting a character.
    static func cut(_ value: String, _ limit: Int) -> String {
        guard value.utf16.count > limit else { return value }
        var out = ""
        var used = 0
        for character in value {
            used += character.utf16.count
            if used > limit { break }
            out.append(character)
        }
        return out
    }

    /// What a reply starts as; `intro` is the translated "On …, … wrote:" line.
    static func reply(to message: MailMessage, intro: String, own: String) -> MailDraftInput {
        // Answering one's own sent message goes on to the people it was sent to.
        let mine = message.from.first?.address.lowercased() == own.lowercased()
        var lines = message.text.components(separatedBy: .newlines)
        while let last = lines.last, last.trimmingCharacters(in: .whitespaces).isEmpty { lines.removeLast() }
        let quoted = lines.map { $0.isEmpty ? ">" : "> \($0)" }.joined(separator: "\n")
        return MailDraftInput(
            accountId: message.accountId,
            to: message.replyTo.isEmpty ? (mine ? message.to : message.from) : message.replyTo,
            subject: message.subject.lowercased().hasPrefix("re:") ? message.subject : cut("Re: \(message.subject)", MailLimits.subjectCharacters),
            text: lines.isEmpty ? "" : cut("\n\n\(intro)\n\(quoted)", MailLimits.bodyCharacters),
            replyTo: message.id
        )
    }

    /// What a forwarded message starts as; `heading` is its translated date, people and subject.
    static func forward(_ message: MailMessage, heading: String) -> MailDraftInput {
        var text = message.text
        while text.last?.isWhitespace == true { text.removeLast() }
        let marked = message.subject.range(of: "^(?:fwd?|enc):", options: [.regularExpression, .caseInsensitive]) != nil
        return MailDraftInput(
            accountId: message.accountId,
            subject: marked ? message.subject : cut("Fwd: \(message.subject)", MailLimits.subjectCharacters),
            text: cut("\n\n\(heading)\n\n\(text)", MailLimits.bodyCharacters),
            forward: message.id
        )
    }

    /// `hiddenCopy`: the person is in neither To nor Cc, so they may have been a hidden recipient.
    struct Everyone: Equatable {
        let to: [MailPerson]
        let cc: [MailPerson]
        let hiddenCopy: Bool
    }

    /// Who an answer to everyone goes to; `own` is every address the person connected. The cases are Desktop's.
    static func everyone(_ message: MailMessage, own: [String]) -> Everyone {
        let mine = Set(own.map { $0.lowercased() })
        let isMine = { (person: MailPerson) in mine.contains(person.address.lowercased()) }
        let written = message.from.contains(where: isMine)
        var seen = mine
        func take(_ people: [MailPerson]) -> [MailPerson] {
            people.filter { isAddress($0.address) && seen.insert($0.address.lowercased()).inserted }
        }
        let to = take(written ? message.to : (message.replyTo.isEmpty ? message.from : message.replyTo) + message.to)
        let cc = take(message.cc)
        return Everyone(to: to.isEmpty ? cc : to, cc: to.isEmpty ? [] : cc, hiddenCopy: !written && !(message.to + message.cc).contains(where: isMine))
    }

    /// The way of writing a day that every provider reads.
    static func searchDay(_ daysAgo: Int, today: Date = Date(), zone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let day = calendar.dateComponents([.year, .month, .day], from: calendar.date(byAdding: .day, value: -daysAgo, to: today) ?? today)
        return String(format: "%04d/%02d/%02d", locale: Locale(identifier: "en_US_POSIX"), day.year ?? 0, day.month ?? 0, day.day ?? 0)
    }

    static func date(_ value: String) -> Date? {
        (try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(value)) ?? (try? Date.ISO8601FormatStyle().parse(value))
    }

    /// One page per account and request as the one list on screen, each message once. With several accounts, a
    /// message older than the oldest one loaded of an account that has more stays back, so loading more never
    /// puts a message above one already shown.
    static func merge(_ loaded: [String: [MailSummary]], cursors: [String: String]) -> [MailSummary] {
        var seen = Set<MailKey>()
        let all = loaded.keys.sorted().flatMap { loaded[$0] ?? [] }.filter { seen.insert($0.key).inserted }
        guard loaded.count > 1 else { return all }
        let dated = all.map { (message: $0, at: date($0.date) ?? .distantPast) }
        let boundary = cursors.keys.compactMap { account in dated.filter { $0.message.accountId == account }.map(\.at).min() }.max() ?? .distantPast
        return dated.filter { $0.at >= boundary }.sorted { $0.at > $1.at }.map(\.message)
    }

    private static let roles = ["inbox", "sent", "drafts", "archive", "junk", "trash"]

    /// Known folders first, in the order Desktop shows them.
    static func ordered(_ folders: [MailFolder]) -> [MailFolder] {
        let rank = { (folder: MailFolder) in roles.firstIndex(of: folder.role) ?? roles.count }
        return folders.enumerated().sorted { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }.map(\.element)
    }

    /// What the short list keeps.
    static func inCompactList(_ folder: MailFolder) -> Bool { ["inbox", "sent", "junk"].contains(folder.role) }

    /// Gmail writes a nested label as "Parent/Child" in its name. This turns those names into a tree for the screen
    /// only: every label keeps its own id, and nothing changes in the mailbox. Any other provider keeps the server's
    /// flat list and order. Desktop's `folder-tree.ts`, same cases.
    static func folderTree(_ folders: [MailFolder], nested: Bool, locale: Locale = .current) -> [MailFolderNode] {
        let own = folders.filter { $0.role == "other" }
        guard nested else { return own.map { MailFolderNode(key: $0.path, label: $0.name, folder: $0) } }
        var top: [MailFolderNode] = []
        for folder in own {
            let split = folder.name.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
            let names = split.allSatisfy { !$0.trimmingCharacters(in: .whitespaces).isEmpty } ? split : [folder.name]
            place(folder, names[...], under: nil, in: &top)
        }
        return alphabetical(top, locale)
    }

    private static func place(_ folder: MailFolder, _ names: ArraySlice<String>, under parent: String?, in level: inout [MailFolderNode]) {
        guard let label = names.first else { return }
        let key = parent.map { "\($0)/\(label)" } ?? label
        let known = level.firstIndex { $0.key == key }
        let at = known ?? level.count
        if known == nil { level.append(MailFolderNode(key: key, label: label)) }
        if names.count == 1 { level[at].folder = folder } else { place(folder, names.dropFirst(), under: key, in: &level[at].children) }
    }

    private static func alphabetical(_ nodes: [MailFolderNode], _ locale: Locale) -> [MailFolderNode] {
        nodes.enumerated().sorted { one, other in
            let order = one.element.label.compare(other.element.label, options: [.caseInsensitive, .diacriticInsensitive], range: nil, locale: locale)
            return order == .orderedSame ? one.offset < other.offset : order == .orderedAscending
        }.map { pair in
            var node = pair.element
            node.children = alphabetical(node.children, locale)
            return node
        }
    }

    static func inboxPath(_ folders: [MailFolder]) -> String { folders.first { $0.role == "inbox" }?.path ?? "INBOX" }

    /// A file's own name, cut to what the server takes with its extension kept.
    static func fileName(_ name: String) -> String {
        let line = oneLine(name)
        let clean = line.trimmingCharacters(in: .whitespaces).isEmpty ? "file" : line
        guard clean.utf16.count > MailLimits.fileNameCharacters else { return clean }
        let ending = clean.range(of: #"\.[^.]{1,16}\z"#, options: .regularExpression).map { String(clean[$0]) } ?? ""
        return cut(clean, MailLimits.fileNameCharacters - ending.utf16.count) + ending
    }

    enum FileProblem: Equatable { case tooMany, tooLarge, tooLargeTogether }

    /// The first limit the files would pass, said before anything is uploaded.
    static func fileProblem(current: [MailAttachment], sizes: [Int]) -> FileProblem? {
        if current.count + sizes.count > MailLimits.attachments { return .tooMany }
        if sizes.contains(where: { $0 > MailLimits.attachmentBytes }) { return .tooLarge }
        return current.reduce(0) { $0 + $1.bytes } + sizes.reduce(0, +) > MailLimits.attachmentsBytes ? .tooLargeTogether : nil
    }
}

nonisolated struct MailPreset: Identifiable, Sendable {
    let id: String
    let label: String
    let imap: MailEndpoint
    let smtp: MailEndpoint

    /// Only the providers' published server names, as on Desktop.
    static let all = [
        MailPreset(id: "icloud", label: "iCloud", imap: .init(host: "imap.mail.me.com", port: 993, security: "tls"), smtp: .init(host: "smtp.mail.me.com", port: 587, security: "starttls")),
        MailPreset(id: "yahoo", label: "Yahoo", imap: .init(host: "imap.mail.yahoo.com", port: 993, security: "tls"), smtp: .init(host: "smtp.mail.yahoo.com", port: 465, security: "tls")),
        MailPreset(id: "fastmail", label: "Fastmail", imap: .init(host: "imap.fastmail.com", port: 993, security: "tls"), smtp: .init(host: "smtp.fastmail.com", port: 465, security: "tls")),
        MailPreset(id: "zoho", label: "Zoho Mail", imap: .init(host: "imap.zoho.com", port: 993, security: "tls"), smtp: .init(host: "smtp.zoho.com", port: 465, security: "tls")),
    ]
}

import Foundation
import Observation

/// The one short notice an administrator shows to everyone in the team (MEP-1794). It is written on Desktop.
nonisolated struct TeamNotice: Equatable, Sendable {
    let text: String
    let until: Date
    let revision: String

    private struct Answer: Decodable {
        struct Notice: Decodable { let text: String; let until: String; let revision: String }
        let version: Int
        let notice: Notice?
    }

    /// Nil when there is none, it is over, or this version does not know the answer.
    static func parse(_ data: Data, now: Date = .now) -> TeamNotice? {
        let format = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        guard let answer = try? JSONDecoder().decode(Answer.self, from: data), answer.version == 1, let notice = answer.notice,
              !notice.text.isEmpty, let until = try? format.parse(notice.until), until > now else { return nil }
        return TeamNotice(text: notice.text, until: until, revision: notice.revision)
    }
}

/// The team's notice until this device closes it; another one has another revision, and shows again.
@MainActor @Observable final class TeamNoticeModel {
    private(set) var notice: TeamNotice?
    @ObservationIgnored private let read: () async throws -> Data
    @ObservationIgnored private let closed: () -> String?
    @ObservationIgnored private let close: (String) -> Void

    init(read: @escaping () async throws -> Data, closed: @escaping () -> String?, close: @escaping (String) -> Void) {
        self.read = read
        self.closed = closed
        self.close = close
    }

    /// An older server refuses, and nothing shows; a failure keeps what is on screen.
    func load() async {
        guard let data = try? await read(), !Task.isCancelled else { return }
        let fresh = TeamNotice.parse(data)
        notice = fresh?.revision == closed() ? nil : fresh
    }

    func dismiss() {
        if let notice { close(notice.revision) }
        notice = nil
    }
}

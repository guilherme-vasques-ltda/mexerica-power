import Foundation

/// What `GET /teams/:teamId/mexerica-home/capabilities` announces (MEP-413). A server without the
/// route (older, or self-hosted and not updated) announces nothing: the Bots list stays as it was and
/// the Agenda is hidden. A key that is absent, or a version this app does not read, is off.
struct MexericaHomeCapabilities: Equatable, Sendable {
    var botSections = false
    var automationCalendar = false

    static let none = MexericaHomeCapabilities()

    init(botSections: Bool = false, automationCalendar: Bool = false) {
        self.botSections = botSections
        self.automationCalendar = automationCalendar
    }

    /// The versions of each feature this app reads.
    static let botSectionsVersion = 1
    static let automationCalendarVersion = 1

    private struct Wire: Decodable {
        let botSections: Int?
        let automationCalendar: Int?

        private enum CodingKeys: String, CodingKey { case botSections, automationCalendar }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            botSections = try? c.decodeIfPresent(Int.self, forKey: .botSections)
            automationCalendar = try? c.decodeIfPresent(Int.self, forKey: .automationCalendar)
        }
    }

    init(data: Data) {
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return }
        botSections = wire.botSections == Self.botSectionsVersion
        automationCalendar = wire.automationCalendar == Self.automationCalendarVersion
    }
}

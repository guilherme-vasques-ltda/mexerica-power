import Foundation

/// What `GET /teams/:teamId/mexerica-home/capabilities` announces (MEP-413). A server without the
/// route (older, or self-hosted and not updated) announces nothing: the Bots list stays as it was and
/// the Agenda is hidden. A key that is absent, or a version this app does not read, is off.
struct MexericaHomeCapabilities: Equatable, Sendable {
    var botSections = false
    var automationCalendar = false
    /// Automations that start on arriving somewhere or leaving (MEP-1912).
    var placeAutomations = false

    static let none = MexericaHomeCapabilities()

    init(botSections: Bool = false, automationCalendar: Bool = false, placeAutomations: Bool = false) {
        self.botSections = botSections
        self.automationCalendar = automationCalendar
        self.placeAutomations = placeAutomations
    }

    /// The versions of each feature this app reads.
    static let botSectionsVersion = 1
    static let automationCalendarVersion = 1
    static let placeAutomationsVersion = 1

    private struct Wire: Decodable {
        let botSections: Int?
        let automationCalendar: Int?
        let placeAutomations: Int?

        private enum CodingKeys: String, CodingKey { case botSections, automationCalendar, placeAutomations }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            botSections = try? c.decodeIfPresent(Int.self, forKey: .botSections)
            automationCalendar = try? c.decodeIfPresent(Int.self, forKey: .automationCalendar)
            placeAutomations = try? c.decodeIfPresent(Int.self, forKey: .placeAutomations)
        }
    }

    init(data: Data) {
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return }
        botSections = wire.botSections == Self.botSectionsVersion
        automationCalendar = wire.automationCalendar == Self.automationCalendarVersion
        placeAutomations = wire.placeAutomations == Self.placeAutomationsVersion
    }
}

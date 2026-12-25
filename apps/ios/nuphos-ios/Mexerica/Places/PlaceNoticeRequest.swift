import Foundation

/// The notice that a border was crossed for one automation (MEP-1912): which one, and arrival or
/// departure. The name of the place, its address and its coordinates never leave this device.
nonisolated enum PlaceNoticeRequest {
    static func path(_ start: PlaceStart) -> String {
        "teams/\(start.teamId)/mexerica-home/place-automations/\(start.automationId)/crossings"
    }

    static func body(_ start: PlaceStart) throws -> Data {
        try JSONSerialization.data(withJSONObject: ["requestId": start.id, "event": start.event.rawValue], options: .sortedKeys)
    }

    /// What the answer settles; nil when the same notice may be sent again later.
    static func outcome(status: Int, data: Data) -> PlaceStart.Outcome? {
        switch status {
        case 200..<300:
            let answer = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            guard let started = answer?["started"] as? Bool else { return .refused }
            return started ? .started : .paused
        case 408, 425, 429, 500...: return nil
        default: return .refused
        }
    }
}

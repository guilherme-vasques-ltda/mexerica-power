#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import ActivityKit
import Foundation

/// The Live Activity of the car's call, which CarPlay shows on its Dashboard. Kept by the app alone:
/// no push starts or changes it.
@MainActor
final class CarPlayCallCard {
    private var activity: Activity<CallActivityAttributes>?
    private var state = CallActivityAttributes.ContentState()

    /// Starts the card, or says what changed. One the system refused to start is asked for again with the next change.
    func show(_ name: String, live: Bool, waiting: Int) {
        var next = state
        if live, next.since == nil { next.since = .now }
        next.waiting = waiting
        guard activity == nil || next != state else { return }
        state = next
        // Over the card of what runs, which has no score.
        let content = ActivityContent(state: next, staleDate: nil, relevanceScore: 100)
        if let activity {
            Task { await activity.update(content) }
        } else {
            activity = try? Activity.request(attributes: CallActivityAttributes(name: name, icon: AppIconPicker.current), content: content)
        }
    }

    func end() {
        state = .init()
        activity = nil
        Self.clear()
    }

    /// Also one left by an app that was closed during a call.
    static func clear() {
        for activity in Activity<CallActivityAttributes>.activities {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
    }
}
#endif

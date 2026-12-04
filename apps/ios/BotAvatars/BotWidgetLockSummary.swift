import Foundation

/// What the Lock Screen widget may show: how many Bots wait on the viewer, run a turn or have an
/// unread post. Never a Bot's name, face or post, and never anyone's name: a locked phone shows
/// counts and state only. Foundation only, so `tests/run.sh` checks it without the app.
struct BotWidgetLockSummary: Equatable {
    var waiting = 0
    var running = 0
    var unread = 0

    init(waiting: Int = 0, running: Int = 0, unread: Int = 0) {
        self.waiting = waiting
        self.running = running
        self.unread = unread
    }

    /// Counts the states, one per Bot; a read Bot counts nowhere.
    init<States: Sequence>(states: States) where States.Element == String {
        for state in states {
            switch state {
            case "waiting": waiting += 1
            case "running": running += 1
            case "unread": unread += 1
            default: break
            }
        }
    }

    /// The one thing the widget leads with, most important first.
    enum Headline: Equatable {
        case needsYou(Int)
        case working(Int)
        case unread(Int)
        case caughtUp
    }

    var headline: Headline {
        if waiting > 0 { return .needsYou(waiting) }
        if running > 0 { return .working(running) }
        if unread > 0 { return .unread(unread) }
        return .caughtUp
    }

    /// The number on the round widget: what waits on the viewer, else what is unread.
    var badge: Int { waiting > 0 ? waiting : unread }
}

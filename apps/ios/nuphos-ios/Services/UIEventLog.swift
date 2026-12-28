// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import CoreGraphics
import OSLog

/// Structured UI diagnostics that can be filtered in Console.app with the
/// `ui-events` category.
enum UIEventLog {
    private static let logger = Logger(subsystem: "ai.nuphos.ios", category: "ui-events")

    static func turnLatency(sessionId: String, streamId: String, action: TurnLatency.Action,
                            continuing previous: TurnLatency? = nil) -> TurnLatency {
        TurnLatency(action: action, streamId: streamId, continuing: previous) { fields in
            logger.info(
                "turn_latency session_id=\(sessionId, privacy: .private(mask: .hash)) turn_id=\(streamId, privacy: .private(mask: .hash)) \(fields, privacy: .public)"
            )
        }
    }

    #if DEBUG
    static func regression(name: String, passed: Bool, detail: String) {
        logger.notice("scroll_regression name=\(name, privacy: .public) passed=\(passed) \(detail, privacy: .public)")
    }
    #endif

    static func pageTransition(from: String, to: String) {
        logger.info("page_transition from=\(from, privacy: .public) to=\(to, privacy: .public)")
    }

    static func chatScroll(sessionId: String, contentOffset: CGPoint) {
        logger.info(
            "chat_scroll session_id=\(sessionId, privacy: .private(mask: .hash)) x=\(Double(contentOffset.x), privacy: .public) y=\(Double(contentOffset.y), privacy: .public)"
        )
    }
}

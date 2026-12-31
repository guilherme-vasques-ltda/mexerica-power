"""Adds to AuthSession.swift what open.sh needs from a Release app: a made-up session, a chat to
open, and how much of the main thread's stack was used. Never commit the changed file."""
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
source = path.read_text()
start = "        try? savedAccounts.reload()\n        #if DEBUG\n"
if source.count(start) != 1:
    sys.exit("AuthSession.init changed: update apps/ios/mexerica/ios18/hook.py")
source = source.replace(
    start,
    """        try? savedAccounts.reload()
        let rehearsal = ProcessInfo.processInfo.environment
        if let file = rehearsal["REHEARSAL_STACK"] { Rehearsal.measureStack(into: file) }
        if let token = rehearsal["REHEARSAL_TOKEN"], !token.isEmpty, !savedAccounts.hasRegistry {
            try? Keychain.write(token, for: Self.tokenKey)
        }
        if let chat = rehearsal["REHEARSAL_CHAT"], !chat.isEmpty {
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(9))
                PushNotifications.shared.pendingTarget = PushTarget(teamId: "64b5f1c2e4b0a1d2c3e4f5a6", sessionId: chat)
            }
        }
        #if DEBUG
""",
)
source += """
nonisolated enum Rehearsal {
    /// Writes "<size> <used>" in KB: a stack page counts as used once it was touched.
    static func measureStack(into file: String) {
        let main = pthread_self()
        let top = UInt(bitPattern: pthread_get_stackaddr_np(main))
        let size = Int(pthread_get_stacksize_np(main)), page = Int(getpagesize())
        Thread.detachNewThread {
            while true {
                var pages = [CChar](repeating: 0, count: size / page + 1)
                _ = mincore(UnsafeRawPointer(bitPattern: top - UInt(size)), size, &pages)
                let first = pages.firstIndex { UInt8(bitPattern: $0) & 0x21 != 0 } ?? size / page
                try? "\\(size / 1024) \\((size - first * page) / 1024)".write(toFile: file, atomically: true, encoding: .utf8)
                usleep(150_000)
            }
        }
    }
}
"""
path.write_text(source)

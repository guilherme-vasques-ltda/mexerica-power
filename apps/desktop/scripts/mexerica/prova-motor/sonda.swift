import AppKit
import CoreGraphics
let front = NSWorkspace.shared.frontmostApplication
print("PROBE front", front?.localizedName ?? "nil", front?.processIdentifier ?? 0, "screenAccess", CGPreflightScreenCaptureAccess(), "axTrusted", AXIsProcessTrusted())
let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
for r in rows.prefix(14) {
  let pid = r[kCGWindowOwnerPID as String] as? Int32 ?? 0
  let app = NSRunningApplication(processIdentifier: pid)
  print("PROBE row layer", r[kCGWindowLayer as String] ?? "nil", "owner", r[kCGWindowOwnerName as String] ?? "nil", "pid", pid, "id", r[kCGWindowNumber as String] ?? 0, "title", r[kCGWindowName as String].map { "\"\($0)\"" } ?? "MISSING", "active", app?.isActive ?? false, "bundle", app?.bundleIdentifier ?? "nil", "bounds", (r[kCGWindowBounds as String] as? [String: Any]).map { "\($0["Width"] ?? 0)x\($0["Height"] ?? 0)" } ?? "")
}

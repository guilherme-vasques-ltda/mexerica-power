import AppKit
// Throwaway proof: what is on the screen, front to back, at the moment the gate says no.
let front = NSWorkspace.shared.frontmostApplication
print("      front app \(front?.localizedName ?? "none") pid \(front?.processIdentifier ?? 0) active \(front?.isActive ?? false)")
let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
for row in rows.prefix(9) {
  let b = row[kCGWindowBounds as String] as? [String: Double] ?? [:]
  let title = row[kCGWindowName as String] as? String
  print("      layer \(row[kCGWindowLayer as String] as? Int ?? -1) \(row[kCGWindowOwnerName as String] as? String ?? "?") pid \(row[kCGWindowOwnerPID as String] as? Int32 ?? 0) title \(title.map { "\"" + $0.prefix(30) + "\"" } ?? "none") at \(Int(b["X"] ?? -1)) \(Int(b["Y"] ?? -1)) \(Int(b["Width"] ?? -1))x\(Int(b["Height"] ?? -1))")
}

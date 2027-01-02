// Disposable proof, never merged: only this copy of the helper tells where it stopped.
import { readFileSync, writeFileSync } from 'node:fs'
const file = process.argv[2]
let source = readFileSync(file, 'utf8')
const swap = (from, to) => { if (source.split(from).length !== 2) throw new Error('not once: ' + from); source = source.replace(from, () => to) }
swap('private func clickSeen(', 'private func trace(_ what: String) -> Bool { if let f = fopen("/tmp/lab/rastro", "a") { fputs(what + "\\n", f); fclose(f) }; return true }\nprivate func clickSeen(')
swap('          let window = windowFrame(request), window.contains(seen.area.rect),\n          let expected', '          trace("at capture"), let window = windowFrame(request), window.contains(seen.area.rect), trace("at png"),\n          let expected')
swap('    guard clear(point), let now = SeenLook.now(request, window, seen.area.rect) else { return refused }', '    _ = trace("at clear \\(uncovered(request, point)) \\(ahead(request, window)) \\(partAt(point, request).map { CFEqual($0.control, hit) } ?? false) \\(DispatchTime.now().uptimeNanoseconds < deadline)")\n    guard clear(point), trace("at look"), let now = SeenLook.now(request, window, seen.area.rect) else { return refused }')
swap('    guard difference <= SeenLook.limit else', '    _ = trace("difference \\(difference)")\n    guard difference <= SeenLook.limit else')
swap('return lit.map {', 'if let lit { _ = trace("arrived \\(SeenLook.difference(expected, lit, lit: true))") }\n                           return lit.map {')
swap('          let (hit, leaf) = partAt(point, request),', '          trace("at hit"), let (hit, leaf) = partAt(point, request), trace("at part"),')
swap('NSRunningApplication(processIdentifier: owner)?.bundleIdentifier != "com.apple.dock" { return false }\n    }\n    return false\n}\n\n/// A name', 'NSRunningApplication(processIdentifier: owner)?.bundleIdentifier != "com.apple.dock" { _ = trace("covered by \\(row[kCGWindowOwnerName as String] ?? "") \\(bounds)"); return false }\n    }\n    return false\n}\n\n/// A name')
swap('let seen = request.seen, seen.area.valid, seen.area.rect.contains(point),\n          let deadline = UInt64(request.deadlineNs), allowedProcess(request), CGPreflightScreenCaptureAccess(),', 'let seen = request.seen, seen.area.valid, seen.area.rect.contains(point), trace("at request"),\n          let deadline = UInt64(request.deadlineNs), trace("time left \\(Int64(bitPattern: deadline &- DispatchTime.now().uptimeNanoseconds) / 1_000_000)"), allowedProcess(request), trace("at process"), CGPreflightScreenCaptureAccess(),')
writeFileSync(file, source)

const guard = file.replace('skyberga-executor', 'skyberga-guard')
source = readFileSync(guard, 'utf8')
swap('func surface(_ target: (Int32, Int)?, _ pageApps: String?,', `func surface(_ target: (Int32, Int)?, _ pageApps: String?,
             _ wanted: (address: String, opens: Bool)? = nil) -> [String: Any]? {
    let seen = surfaceRead(target, pageApps, wanted)
    if seen == nil {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
        let front = NSWorkspace.shared.frontmostApplication
        let rows = (list ?? []).prefix(12).map { row -> String in
            let pid = row[kCGWindowOwnerPID as String] as? Int32 ?? 0
            let app = NSRunningApplication(processIdentifier: pid)
            return "\\(row[kCGWindowOwnerName as String] ?? "?")/\\(pid)/layer \\(row[kCGWindowLayer as String] ?? "?")/active \\(app?.isActive ?? false)/title \\((row[kCGWindowName as String] as? String)?.count ?? -1)"
        }
        if let f = fopen("/tmp/lab/rastro", "a") {
            fputs("surface nil target \\(target.map { "\\($0)" } ?? "none") front \\(front?.localizedName ?? "none")/\\(front?.processIdentifier ?? 0)/active \\(front?.isActive ?? false) list \\(list?.count ?? -1) work \\(workWindows(list ?? []).first?[kCGWindowOwnerName as String] ?? "none") rows \\(rows)\\n", f); fclose(f)
        }
    }
    return seen
}
func surfaceRead(_ target: (Int32, Int)?, _ pageApps: String?,`)
swap('    let seen = surfaceRead(target, pageApps, wanted)', '    passed = []; let seen = surfaceRead(target, pageApps, wanted); let went = passed')
swap('fputs("surface nil target', 'fputs("passed \\(went) surface nil target')
swap('func surfaceRead(', 'var passed: [String] = []\nfunc lookup(_ pid: Int32) -> Bool {\n    if NSRunningApplication(processIdentifier: pid) == nil, let f = fopen("/tmp/lab/perdas", "a") { let w = NSWorkspace.shared.frontmostApplication; fputs("lookup nil \\(pid) front \\(w?.processIdentifier ?? 0) bundle \\(w?.bundleIdentifier ?? "nil") active \\(w?.isActive ?? false)\\n", f); fclose(f) }\n    return true\n}\nfunc step(_ what: String) -> Bool { passed.append(what); return true }\nfunc surfaceRead(')
swap('          let app = appOf(pid), target != nil || app.isActive,\n          let bundle = app.bundleIdentifier, let name = app.localizedName,\n          let process = ProcessIdentity.find(pid)?.identity,\n          let id = window[kCGWindowNumber as String] as? Int,\n          let title = titleOf(window, in: list),\n', '          step("window of \\(pid) front \\(NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0)"), lookup(pid), let app = appOf(pid), step("app active \\(app.isActive) bundle \\(app.bundleIdentifier ?? "nil") name \\(app.localizedName ?? "nil") done \\(app.isTerminated) policy \\(app.activationPolicy.rawValue)"), target != nil || app.isActive, step("front"),\n          let bundle = app.bundleIdentifier, step("bundle"), let name = app.localizedName, step("name"),\n          let process = ProcessIdentity.find(pid)?.identity, step("process"),\n          let id = window[kCGWindowNumber as String] as? Int,\n          let title = titleOf(window, in: list), step("title"),\n')
writeFileSync(guard, source)

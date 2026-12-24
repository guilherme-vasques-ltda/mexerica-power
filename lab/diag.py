# Throwaway (MEP-1923): a copy of the executor that also writes, to a local file, which of its own
# checks refused a step and how much time was left. No text typed or read is written.
import sys

src = open(sys.argv[1]).read().split('\n')
start = next(i for i, l in enumerate(src) if l.startswith('private func perform(_ request: Request) -> Evidence {'))
end = next(i for i, l in enumerate(src) if i > start and l.startswith('/// A mark of the file open'))
LOGGER = '''private func labLog(_ text: String) {
    let line = "\\(Int(Date().timeIntervalSince1970 * 1000)) \\(text)\\n"
    let path = "/tmp/exec.log"
    if !FileManager.default.fileExists(atPath: path) { FileManager.default.createFile(atPath: path, contents: nil) }
    if let handle = FileHandle(forWritingAtPath: path) {
        handle.seekToEndOfFile()
        handle.write(Data(line.utf8))
        handle.closeFile()
    }
}
private func labFocus(_ pid: pid_t, _ hit: AXUIElement) -> String {
    let app = AXUIElementCreateApplication(pid)
    guard let item = element(attr(app, kAXFocusedUIElementAttribute)) else { return "focused none" }
    let role = attr(item, kAXRoleAttribute) as? String ?? "?"
    var sameFrame = false
    if let a = frame(item), let b = frame(hit) { sameFrame = near(a, b) }
    return "focused \\(role) same \\(CFEqual(item, hit)) sameFrame \\(sameFrame)"
}
'''
HELPERS = '''    let labDeadline = UInt64(request.deadlineNs) ?? 0
    func labLeft() -> Int {
        let n = DispatchTime.now().uptimeNanoseconds
        return labDeadline > n ? Int((labDeadline - n) / 1_000_000) : -Int((n - labDeadline) / 1_000_000)
    }
    func refusedAt(_ line: Int) -> Evidence { labLog("refused at \\(line) left_ms \\(labLeft())"); return refused }
    labLog("perform \\(request.action) \\(request.role) left_ms \\(labLeft())")'''
out = src[:start] + [LOGGER]
changed = 0
marks = 0
for i in range(start, end):
    line = src[i]
    if 'let refused = Evidence(verified: false, via: nil, observedSummary: nil)' in line:
        out += [line, HELPERS]
        marks += 1
        continue
    if 'guard hasFocus(), permitsWrite() else { return index == 0 ? refused : unsure }' in line:
        out.append('            labLog("before keys \\(index) has \\(hasFocus()) permits \\(permitsWrite()) \\(labFocus(request.pid, hit)) left_ms \\(labLeft())")')
        marks += 1
    if 'if isText && (expected == nil || expected == prior.value) { return refused }' in line:
        out.append('    labLog("text expected nil \\(expected == nil) same \\(expected == prior.value) left_ms \\(labLeft())")')
        marks += 1
    if i > start + 2:
        new = line.replace('return refused', 'return refusedAt(%d)' % (i + 1)).replace('? refused :', '? refusedAt(%d) :' % (i + 1))
        changed += new != line
        line = new
    if 'for _ in 0..<10 where !hasFocus() { Thread.sleep(forTimeInterval: 0.02) }' in line:
        out.append('        labLog("focus asked, \\(labFocus(request.pid, hit)) left_ms \\(labLeft())")')
        out.append(line)
        out.append('        labLog("focus waited, \\(labFocus(request.pid, hit)) left_ms \\(labLeft())")')
        marks += 1
        continue
    out.append(line)
assert changed >= 15 and marks == 4, (changed, marks)
open(sys.argv[2], 'w').write('\n'.join(out + src[end:]))
print('diag executor: %d refusals named' % changed)

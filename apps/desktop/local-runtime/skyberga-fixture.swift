// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import Carbon
import Darwin
import Foundation

private final class Canvas: NSView {
    var changed = false
    override func draw(_ dirtyRect: NSRect) {
        (changed ? NSColor.systemOrange : NSColor.systemGreen).setFill()
        dirtyRect.fill()
        NSColor.systemBlue.setFill()
        CGRect(x: 24, y: 20, width: 80, height: 45).fill()
    }
}

private final class Fixture: NSObject {
    let window = NSWindow(contentRect: CGRect(x: 140, y: 160, width: 540, height: 340),
                          styleMask: [.titled, .closable], backing: .buffered, defer: false)
    let canvas = Canvas(frame: CGRect(x: 20, y: 20, width: 500, height: 130))
    let label = NSTextField(labelWithString: "Ready")
    let plain = NSTextField(frame: CGRect(x: 20, y: 210, width: 500, height: 26))
    let secret = NSSecureTextField(frame: CGRect(x: 20, y: 164, width: 500, height: 26))
    var button: NSButton!
    var presses = 0

    override init() {
        super.init()
        window.title = "Skyberga Fixture"
        window.isReleasedWhenClosed = false
        button = NSButton(checkboxWithTitle: "Change canvas", target: self, action: #selector(toggle))
        button.frame = CGRect(x: 20, y: 255, width: 160, height: 34)
        label.frame = CGRect(x: 200, y: 255, width: 160, height: 34)
        plain.placeholderString = "Ordinary text"
        secret.placeholderString = "Secure text"
        plain.setAccessibilityIdentifier("fixture-plain")
        secret.setAccessibilityIdentifier("fixture-secure")
        button.setAccessibilityIdentifier("fixture-change")
        [canvas, button, label, plain, secret].forEach { window.contentView?.addSubview($0) }
    }

    @objc func toggle() {
        presses += 1
        canvas.changed.toggle()
        label.stringValue = canvas.changed ? "Changed" : "Ready"
        canvas.needsDisplay = true
    }

    func replaceControl() {
        let replacement = NSButton(checkboxWithTitle: "Replacement", target: self, action: #selector(toggle))
        replacement.frame = button.frame
        replacement.setAccessibilityIdentifier("fixture-replacement")
        button.removeFromSuperview()
        window.contentView?.addSubview(replacement)
        button = replacement
    }

    func report() {
        let id = CGWindowID(window.windowNumber)
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(getpid(), PROC_PIDTBSDINFO, 0, &info, size) == size,
              let rows = CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]],
              let row = rows.first(where: { $0[kCGWindowNumber as String] as? CGWindowID == id }),
              let bounds = row[kCGWindowBounds as String] as? [String: Double],
              let x = bounds["X"], let y = bounds["Y"], let width = bounds["Width"], let height = bounds["Height"]
        else { exit(1) }
        let buttonFrame = button.accessibilityFrame()
        let plainFrame = plain.accessibilityFrame()
        let top = NSScreen.screens.first?.frame.maxY ?? 0
        let result: [String: Any] = [
            "windowId": id, "process": ["pid": getpid(),
                "startTime": "\(info.pbi_start_tvsec):\(info.pbi_start_tvusec)"],
            "bounds": ["x": x - 12, "y": y - 12, "width": width + 24, "height": height + 24],
            "excludedWindows": [], "excludedProcess": getppid(), "grid": true,
            "actionBounds": ["x": buttonFrame.minX, "y": top - buttonFrame.maxY,
                             "width": buttonFrame.width, "height": buttonFrame.height],
            "textBounds": ["x": plainFrame.minX, "y": top - plainFrame.maxY,
                           "width": plainFrame.width, "height": plainFrame.height],
            "windowBounds": ["x": x, "y": y, "width": width, "height": height],
        ]
        let data = try! JSONSerialization.data(withJSONObject: result)
        FileHandle.standardOutput.write(data + Data([10]))
    }
}

private final class PracticeCanvas: NSView {
    var changed = false
    var clicks = 0

    override func mouseDown(with event: NSEvent) {
        toggleColor()
    }

    func toggleColor() {
        clicks += 1
        changed.toggle()
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        (changed ? NSColor.systemOrange : NSColor.systemTeal).setFill()
        dirtyRect.fill()
        NSColor.systemBlue.setFill()
        CGRect(x: 20, y: 16, width: 96, height: 42).fill()
    }
}

private struct PracticeCopy {
    let save: String
    let cancel: String
    let changeColor: String
    let ready: String
    let saved: String
    let dialogButton: String
    let dialogTitle: String
    let dialogMessage: String
    let dialogClose: String
    let plainPlaceholder: String
    let securePlaceholder: String
    let items: [String]

    static func forLocale(_ code: String) -> PracticeCopy {
        if code.lowercased().hasPrefix("pt") {
            return PracticeCopy(
                save: "Salvar",
                cancel: "Cancelar",
                changeColor: "Mudar cor",
                ready: "Pronto",
                saved: "Salvo",
                dialogButton: "Abrir diálogo",
                dialogTitle: "Diálogo Practice",
                dialogMessage: "Diálogo modal de teste",
                dialogClose: "Fechar",
                plainPlaceholder: "Texto comum",
                securePlaceholder: "Texto seguro",
                items: ["Item 1", "Item 2", "Item 3"]
            )
        }
        return PracticeCopy(
            save: "Save",
            cancel: "Cancel",
            changeColor: "Change color",
            ready: "Ready",
            saved: "Saved",
            dialogButton: "Open dialog",
            dialogTitle: "Practice Dialog",
            dialogMessage: "Modal test dialog",
            dialogClose: "Close",
            plainPlaceholder: "Ordinary text",
            securePlaceholder: "Secure text",
            items: ["Item 1", "Item 2", "Item 3"]
        )
    }
}

private final class Practice: NSObject, NSTableViewDataSource, NSTableViewDelegate {
    let locale: String
    let copy: PracticeCopy
    let window = NSWindow(
        contentRect: CGRect(x: 180, y: 140, width: 600, height: 420),
        styleMask: [.titled, .closable],
        backing: .buffered,
        defer: false
    )
    let dialogPanel = NSPanel(
        contentRect: CGRect(x: 260, y: 240, width: 300, height: 120),
        styleMask: [.titled, .closable],
        backing: .buffered,
        defer: false
    )
    let saveButton: NSButton
    let duplicateSaveButton: NSButton
    let cancelButton: NSButton
    let colorToggle: NSButton
    let dialogToggle: NSButton
    let statusLabel: NSTextField
    let plain = NSTextField(frame: CGRect(x: 20, y: 292, width: 260, height: 26))
    let secret = NSSecureTextField(frame: CGRect(x: 300, y: 292, width: 280, height: 26))
    let canvas = PracticeCanvas(frame: CGRect(x: 300, y: 24, width: 280, height: 190))
    let tableView = NSTableView(frame: CGRect(x: 0, y: 0, width: 260, height: 190))
    let scrollView = NSScrollView(frame: CGRect(x: 20, y: 24, width: 260, height: 190))
    var saveCount = 0
    var silentSave = false
    var duplicateSave = false
    var dialogOpen = false

    init(locale: String) {
        self.locale = locale
        self.copy = PracticeCopy.forLocale(locale)
        self.saveButton = NSButton(title: copy.save, target: nil, action: nil)
        self.duplicateSaveButton = NSButton(title: copy.save, target: nil, action: nil)
        self.cancelButton = NSButton(title: copy.cancel, target: nil, action: nil)
        self.colorToggle = NSButton(checkboxWithTitle: copy.changeColor, target: nil, action: nil)
        self.dialogToggle = NSButton(checkboxWithTitle: copy.dialogButton, target: nil, action: nil)
        self.statusLabel = NSTextField(labelWithString: copy.ready)
        super.init()

        window.title = "Skyberga Practice"
        window.isReleasedWhenClosed = false

        saveButton.frame = CGRect(x: 20, y: 360, width: 110, height: 32)
        saveButton.target = self
        saveButton.action = #selector(pressSave)
        saveButton.setAccessibilityIdentifier("practice-save")

        cancelButton.frame = CGRect(x: 140, y: 360, width: 110, height: 32)
        cancelButton.target = self
        cancelButton.action = #selector(pressCancel)
        cancelButton.setAccessibilityIdentifier("practice-cancel")

        duplicateSaveButton.frame = CGRect(x: 260, y: 360, width: 110, height: 32)
        duplicateSaveButton.target = self
        duplicateSaveButton.action = #selector(pressSave)
        duplicateSaveButton.setAccessibilityIdentifier("practice-save-duplicate")
        duplicateSaveButton.isHidden = true

        statusLabel.frame = CGRect(x: 385, y: 364, width: 195, height: 24)
        statusLabel.setAccessibilityIdentifier("practice-status")

        colorToggle.frame = CGRect(x: 20, y: 326, width: 170, height: 26)
        colorToggle.target = self
        colorToggle.action = #selector(pressColor)
        colorToggle.setAccessibilityIdentifier("practice-color")

        dialogToggle.frame = CGRect(x: 200, y: 326, width: 190, height: 26)
        dialogToggle.target = self
        dialogToggle.action = #selector(pressDialogToggle)
        dialogToggle.setAccessibilityIdentifier("practice-dialog")

        plain.placeholderString = copy.plainPlaceholder
        plain.setAccessibilityIdentifier("fixture-plain")
        secret.placeholderString = copy.securePlaceholder
        secret.setAccessibilityIdentifier("fixture-secure")
        canvas.setAccessibilityIdentifier("practice-canvas")

        let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("practice-col"))
        column.width = 240
        tableView.addTableColumn(column)
        tableView.headerView = nil
        tableView.dataSource = self
        tableView.delegate = self
        tableView.setAccessibilityIdentifier("practice-list")
        scrollView.documentView = tableView
        scrollView.hasVerticalScroller = true
        tableView.reloadData()

        [
            saveButton,
            cancelButton,
            duplicateSaveButton,
            statusLabel,
            colorToggle,
            dialogToggle,
            plain,
            secret,
            scrollView,
            canvas,
        ].forEach { window.contentView?.addSubview($0) }

        dialogPanel.title = copy.dialogTitle
        dialogPanel.isReleasedWhenClosed = false
        let message = NSTextField(labelWithString: copy.dialogMessage)
        message.frame = CGRect(x: 20, y: 66, width: 260, height: 24)
        let closeButton = NSButton(title: copy.dialogClose, target: self, action: #selector(closeDialog))
        closeButton.frame = CGRect(x: 190, y: 20, width: 90, height: 30)
        closeButton.setAccessibilityIdentifier("practice-dialog-close")
        [message, closeButton].forEach { dialogPanel.contentView?.addSubview($0) }
    }

    func numberOfRows(in tableView: NSTableView) -> Int {
        copy.items.count
    }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        let cell = NSTextField(labelWithString: copy.items[row])
        cell.setAccessibilityIdentifier("practice-item-\(row + 1)")
        return cell
    }

    @objc func pressSave() {
        saveCount += 1
        if !silentSave {
            statusLabel.stringValue = copy.saved
        }
    }

    @objc func pressCancel() {
        statusLabel.stringValue = copy.ready
    }

    @objc func pressColor() {
        canvas.toggleColor()
    }

    @objc func pressDialogToggle() {
        setDialog(open: dialogToggle.state == .on)
    }

    @objc func closeDialog() {
        setDialog(open: false)
    }

    func setSilentSave(_ silent: Bool) {
        silentSave = silent
        statusLabel.stringValue = copy.ready
    }

    func setDuplicateSave(_ duplicate: Bool) {
        duplicateSave = duplicate
        duplicateSaveButton.isHidden = !duplicate
    }

    func setDialog(open: Bool) {
        dialogOpen = open
        dialogToggle.state = open ? .on : .off
        if open && window.isVisible {
            dialogPanel.makeKeyAndOrderFront(nil)
        } else {
            dialogPanel.orderOut(nil)
        }
    }

    func statePayload() -> [String: Any] {
        [
            "mode": "practice",
            "locale": locale,
            "status": statusLabel.stringValue,
            "saveCount": saveCount,
            "silentSave": silentSave,
            "duplicateSave": duplicateSave,
            "colorChanged": canvas.changed,
            "canvasClicks": canvas.clicks,
            "listCount": copy.items.count,
            "selectedRow": tableView.selectedRow,
            "dialogOpen": dialogOpen,
        ]
    }
}

private func writeJSON(_ object: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: object)
    FileHandle.standardOutput.write(data + Data([10]))
}

let args = Array(CommandLine.arguments.dropFirst())
let localeIndex = args.firstIndex(of: "--locale")
let requestedLocale =
    (localeIndex != nil && localeIndex! + 1 < args.count) ? args[localeIndex! + 1] : "en"
let startInPractice = args.contains("--practice")

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
private let fixture = Fixture()
private let practice = Practice(locale: requestedLocale)
if args.contains("--self-test") {
    fixture.button.performClick(nil)
    precondition(fixture.canvas.changed && fixture.label.stringValue == "Changed")
    precondition(fixture.plain.accessibilityIdentifier() == "fixture-plain")
    precondition(fixture.secret.accessibilityIdentifier() == "fixture-secure")

    for code in ["en", "pt-BR"] {
        let board = Practice(locale: code)
        let expectedSaved = code == "pt-BR" ? "Salvo" : "Saved"
        let expectedReady = code == "pt-BR" ? "Pronto" : "Ready"
        precondition(board.window.title == "Skyberga Practice")
        precondition(board.plain.accessibilityIdentifier() == "fixture-plain")
        precondition(board.secret.accessibilityIdentifier() == "fixture-secure")
        precondition(board.tableView.numberOfRows == 3)
        board.saveButton.performClick(nil)
        precondition(board.saveCount == 1 && board.statusLabel.stringValue == expectedSaved)
        board.cancelButton.performClick(nil)
        precondition(board.statusLabel.stringValue == expectedReady)
        board.setSilentSave(true)
        board.saveButton.performClick(nil)
        precondition(board.saveCount == 2 && board.statusLabel.stringValue == expectedReady)
        board.colorToggle.performClick(nil)
        precondition(board.canvas.changed && board.canvas.clicks == 1)
        board.setDuplicateSave(true)
        precondition(!board.duplicateSaveButton.isHidden)
        board.setDialog(open: true)
        precondition(board.dialogOpen)
        board.closeDialog()
        precondition(!board.dialogOpen)
    }
    print("Skyberga fixture and practice checks passed")
} else {
    let previous = NSWorkspace.shared.frontmostApplication
    if startInPractice {
        practice.window.makeFirstResponder(practice.plain)
        practice.window.makeKeyAndOrderFront(nil)
    } else {
        fixture.window.makeFirstResponder(fixture.plain)
        fixture.window.makeKeyAndOrderFront(nil)
    }
    app.activate(ignoringOtherApps: true)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
        if startInPractice {
            writeJSON(practice.statePayload())
        } else {
            fixture.report()
        }
    }
    DispatchQueue.global().async {
        while let command = readLine(), !command.isEmpty {
            DispatchQueue.main.async {
                switch command {
                case "replace":
                    fixture.replaceControl()
                    FileHandle.standardOutput.write(Data("{\"replaced\":true}\n".utf8))
                case "presses":
                    FileHandle.standardOutput.write(Data("{\"presses\":\(fixture.presses)}\n".utf8))
                case "secure":
                    let focused = fixture.window.makeFirstResponder(fixture.secret)
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        let result = "{\"focused\":\(focused),\"secureInput\":\(IsSecureEventInputEnabled())}\n"
                        FileHandle.standardOutput.write(Data(result.utf8))
                    }
                case "plain", "blur":
                    let focused = fixture.window.makeFirstResponder(command == "plain" ? fixture.plain : nil)
                    fixture.window.makeKeyAndOrderFront(nil)
                    app.activate(ignoringOtherApps: true)
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        FileHandle.standardOutput.write(Data("{\"focused\":\(focused)}\n".utf8))
                    }
                case "practice":
                    practice.window.makeFirstResponder(practice.plain)
                    practice.window.makeKeyAndOrderFront(nil)
                    writeJSON(practice.statePayload())
                case "practice:save":
                    practice.pressSave()
                    writeJSON(practice.statePayload())
                case "practice:cancel":
                    practice.pressCancel()
                    writeJSON(practice.statePayload())
                case "practice:color":
                    practice.pressColor()
                    writeJSON(practice.statePayload())
                case "practice:silent":
                    practice.setSilentSave(!practice.silentSave)
                    writeJSON(practice.statePayload())
                case "practice:duplicate":
                    practice.setDuplicateSave(!practice.duplicateSave)
                    writeJSON(practice.statePayload())
                case "practice:dialog":
                    practice.setDialog(open: !practice.dialogOpen)
                    writeJSON(practice.statePayload())
                case "practice:state":
                    writeJSON(practice.statePayload())
                default: break
                }
            }
        }
        DispatchQueue.main.async {
            practice.dialogPanel.orderOut(nil)
            practice.window.orderOut(nil)
            fixture.window.orderOut(nil)
            if app.isActive { previous?.activate() }
            exit(0)
        }
    }
    app.run()
}

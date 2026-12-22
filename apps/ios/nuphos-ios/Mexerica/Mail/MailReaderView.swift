import SwiftUI
import UniformTypeIdentifiers

struct MailReaderView: View {
    let api: MailAPI
    let key: MailKey
    let account: MailAccount?
    let answers: MailAnswers
    let answer: (MailMessage, MailAnswer) -> Void
    let act: (MailAction) async -> Bool
    let say: (String) -> Void

    @Environment(\.openURL) private var openURL
    @State private var message: MailMessage?
    /// Whether the person asked for the images outside.
    @State private var asked = false
    /// The images that came with `message`, so the page never allows more than what was asked and answered.
    @State private var shown = false
    @State private var attempt = 0
    @State private var failure: MailFailure?
    @State private var drawingFailed = false
    @State private var headerHeight: CGFloat = 0
    @State private var downloading: String?
    @State private var exporting: ExportedFile?

    private struct Reading: Equatable {
        let images: Bool
        let attempt: Int
    }

    var body: some View {
        Group {
            if let message { page(message) } else {
                MailBlank(text: failure.map(MailText.why), retry: failure == nil ? nil : { attempt += 1 })
            }
        }
        .background(Theme.canvas)
        .navigationTitle(MailText.s("message"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { if let message { bar(message) } }
        .task(id: Reading(images: asked, attempt: attempt)) { await read() }
        .fileExporter(isPresented: Binding(get: { exporting != nil }, set: { if !$0 { exporting = nil } }),
                      document: exporting, contentType: .data, defaultFilename: exporting?.name) { result in
            exporting = nil
            if case .success = result { say(MailText.s("file_saved")) }
        }
    }

    private func read() async {
        // Coming back from a reply does not read the same message again.
        if message != nil, shown == asked, failure == nil { return }
        failure = nil
        let images = asked
        do {
            message = try await api.message(key, images: images)
            shown = images
            drawingFailed = false
        } catch { failure = MailFailure(error) }
    }

    @ToolbarContentBuilder private func bar(_ message: MailMessage) -> some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            let offered = answers.offered(message)
            Group {
                if offered.count > 1 {
                    Menu {
                        ForEach(offered) { choice in
                            Button { answer(message, choice) } label: { MailLabel(choice.label, choice.icon) }
                                .accessibilityIdentifier("mail-answer-\(choice.rawValue)")
                        }
                    } label: { LucideIcon("reply", size: 18).frame(width: 44, height: 44) }
                } else {
                    Button { answer(message, .reply) } label: { LucideIcon("reply", size: 18).frame(width: 44, height: 44) }
                }
            }
            .accessibilityLabel(MailText.s("reply"))
            .accessibilityIdentifier("mail-reply")
        }
        ToolbarItemGroup(placement: .bottomBar) {
            barButton(message.starred ? .unstar : .star, tint: message.starred ? Theme.actionPrimary : Theme.heading) { self.message?.starred.toggle() }
            Spacer()
            barButton(message.read ? .unread : .read) { self.message?.read.toggle() }
            Spacer()
            barButton(.archive)
            Spacer()
            barButton(.trash)
        }
    }

    private func barButton(_ action: MailAction, tint: Color = Theme.heading, done: @escaping () -> Void = {}) -> some View {
        Button { Task { if await act(action) { done() } } } label: {
            LucideIcon(action.icon, size: 18).foregroundStyle(tint).frame(width: 44, height: 44)
        }
        .accessibilityLabel(action.label)
        .accessibilityIdentifier("mail-\(action.rawValue)")
    }

    @ViewBuilder private func page(_ message: MailMessage) -> some View {
        if let html = message.html, MailFrame.fits(html), !drawingFailed {
            // The message scrolls and zooms on its own, so a long header never takes more than half the page.
            GeometryReader { space in
                VStack(spacing: 0) {
                    ScrollView {
                        header(message).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { headerHeight = $0 }
                    }
                    .scrollBounceBehavior(.basedOnSize)
                    .frame(height: min(headerHeight, space.size.height / 2))
                    MailMessageFrame(html: html, images: shown) { openURL($0) } failed: { drawingFailed = true }
                        .id(shown)
                }
            }
        } else {
            ScrollView {
                header(message)
                Text(verbatim: message.text).font(.body).foregroundStyle(Theme.heading).textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(16)
                    .accessibilityIdentifier("mail-text")
            }
        }
    }

    private func header(_ message: MailMessage) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(verbatim: MailText.subject(message.subject)).font(.title3.weight(.semibold)).foregroundStyle(Theme.heading)
                .accessibilityAddTraits(.isHeader)
            let from = message.from.first
            Text(verbatim: from?.shown ?? MailText.s("unknown_sender")).font(.subheadline.weight(.medium)).foregroundStyle(Theme.heading)
            // The address is always written: a name alone can say anything.
            if let from, from.shown != from.address { quiet(from.address) }
            if !message.to.isEmpty { quiet(MailText.s("to_people", message.to.map(\.full).joined(separator: ", "))).lineLimit(2) }
            if !message.cc.isEmpty { quiet(MailText.s("cc_people", message.cc.map(\.full).joined(separator: ", "))).lineLimit(2) }
            quiet(MailDates.long(message.date))
            if let account { MailAddress(account: account) }
            ForEach(message.attachments) { attachment($0) }
            if message.blockedImages > 0, !shown {
                MailNote(text: asked && failure != nil ? MailText.why(failure!) : MailText.s("images_hidden"),
                         action: asked && failure == nil ? MailText.s("loading") : MailText.s("show_images"), identifier: "mail-show-images") {
                    asked = true
                    attempt += 1
                }
            }
            if message.truncated { MailNote(text: MailText.s("truncated"), attention: true) }
            if drawingFailed { MailNote(text: MailText.s("error_other"), attention: true) }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func quiet(_ text: String) -> some View {
        Text(verbatim: text).font(Theme.Text.caption).foregroundStyle(Theme.muted)
    }

    private func attachment(_ file: MailAttachment) -> some View {
        HStack(spacing: 8) {
            LucideIcon("paperclip", size: 16).foregroundStyle(Theme.muted)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: file.name).font(.subheadline).foregroundStyle(Theme.heading).lineLimit(1).truncationMode(.middle)
                quiet(downloading == file.id ? MailText.s("downloading") : file.bytes.formatted(.byteCount(style: .file)))
            }
            Spacer(minLength: 8)
            Button { download(file) } label: { LucideIcon("download", size: 18).foregroundStyle(Theme.heading).frame(width: 44, height: 44) }
                .buttonStyle(.plain)
                .disabled(downloading != nil)
                .accessibilityLabel(MailText.s("download_name", file.name))
                .accessibilityIdentifier("mail-download")
        }
    }

    /// The bytes stay in memory until the person picks where the file goes.
    private func download(_ file: MailAttachment) {
        downloading = file.id
        Task {
            defer { downloading = nil }
            do {
                let bytes = try await api.download(key, attachmentId: file.id)
                exporting = ExportedFile(name: MailRules.fileName(file.name).replacingOccurrences(of: "[/:\\\\]", with: "_", options: .regularExpression), bytes: bytes)
            } catch { say(MailText.failed(MailText.s("download_failed"), error)) }
        }
    }
}

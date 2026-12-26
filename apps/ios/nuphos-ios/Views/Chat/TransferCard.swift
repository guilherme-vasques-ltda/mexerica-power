// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import QuickLook
import SwiftUI

/// The files in one transfer group: what the agent sent, or what the user
/// uploaded. Images and videos are one grid of fixed squares, so nothing
/// grows once it loads; a video shows its first frame under a play glyph.
/// A lone image shows whole, fitted within a 260pt square, so a portrait
/// screenshot is not cropped and a wide one is not boxed in empty space.
/// An image draws from the local copy its tap opens, so the tap reads nothing
/// again. Images and videos open in the pager, which swipes through all of
/// them in grid order. Other files (chips) open in Quick Look from a freshly signed
/// link, with Save and Share.
struct TransferCard: View {
    /// One message's groups, drawn as one grid so its images sit in one row.
    let groupIds: [String]
    let fromUser: Bool
    /// A group's files with fresh links: a conversation's or a chat's.
    let resolve: (String) async throws -> TransferDownloadGroup
    /// Shown as plain chips once the files can no longer be fetched (the
    /// transfer expired, or it belongs to someone else).
    private let names: [String: [String]]

    init(groupId: String, fromUser: Bool, session: ChatSession, names: [String] = []) {
        self.init(groupIds: [groupId], fromUser: fromUser, names: [groupId: names]) { try await session.transferGroup($0) }
    }

    /// `files`, when already read, are drawn from the first frame, so the card
    /// never grows under the reader; missing groups are read when it appears. Files
    /// the caller reads later, after a failed first read, still show.
    init(groupIds: [String], fromUser: Bool, names: [String: [String]] = [:], files: [String: [TransferDownloadGroup.File]] = [:],
         resolve: @escaping (String) async throws -> TransferDownloadGroup) {
        self.groupIds = groupIds
        self.fromUser = fromUser
        self.names = names
        self.resolve = resolve
        given = files
    }

    private let given: [String: [TransferDownloadGroup.File]]
    private enum Failure { case gone, unread }
    private struct Read {
        var files: [TransferDownloadGroup.File]?
        var failure: Failure?
        var attempt = 0
        var retrying = false
    }
    @State private var reads: [String: Read] = [:]

    private var files: [TransferDownloadGroup.File] {
        groupIds.flatMap { given[$0] ?? reads[$0]?.files ?? [] }
    }

    private func failure(for id: String) -> Failure? {
        if let files = given[id] { return files.isEmpty ? .gone : nil }
        return reads[id]?.failure
    }

    @State private var opening: String?
    @State private var preview: URL?
    /// What the preview can swipe through: the message's media, or the one file.
    @State private var previewItems: [URL] = []
    /// The image or video the full-screen pager opens on.
    @State private var pagerStart: URL?
    @State private var failed = false

    var body: some View {
        VStack(alignment: fromUser ? .trailing : .leading, spacing: 8) {
            if thumbnails.count == 1, let lone = thumbnails.first, lone.isImage {
                openButton(lone, lone: true)
            } else if !thumbnails.isEmpty {
                let columns = Array(repeating: GridItem(.fixed(84), spacing: 6), count: min(thumbnails.count, 3))
                LazyVGrid(columns: columns, spacing: 6) {
                    ForEach(thumbnails) { file in openButton(file) }
                }
                .fixedSize()
            }
            ForEach(others) { file in openButton(file) }
            ForEach(groupIds, id: \.self) { id in
                groupNotice(id)
            }
            if failed {
                HintRow(text: String(localized: "Couldn't open the file. Try again."), isError: true)
            }
        }
        .background {
            ZStack {
                ForEach(groupIds, id: \.self) { id in
                    let attempt = reads[id]?.attempt ?? 0
                    Color.clear.task(id: attempt) { await read(id, attempt: attempt) }
                }
            }
            .accessibilityHidden(true)
        }
        .quickLookPreview($preview, in: previewItems)
        #if os(iOS)
        .fullScreenCover(isPresented: Binding(get: { pagerStart != nil }, set: { if !$0 { pagerStart = nil } })) {
            if let pagerStart {
                MediaPager(urls: previewItems, current: pagerStart) { url in
                    // A video plays from its local copy, fetched through the host guard.
                    guard !FileManager.default.fileExists(atPath: url.path),
                          let video = media.first(where: { TransferFiles.path($0) == url }) else { return url }
                    let fresh = try await fetch().flatMap(\.files)
                    guard let local = try await TransferFiles.localCopies(of: [video], tapped: video, links: { fresh })[video.id] else {
                        throw URLError(.fileDoesNotExist)
                    }
                    return local
                }
            }
        }
        #endif
    }

    @ViewBuilder private func groupNotice(_ id: String) -> some View {
        if let failure = failure(for: id) {
            let names = names[id, default: []]
            if reads[id]?.files?.isEmpty != false {
                ForEach(names, id: \.self) { name in chip(name, icon: "doc") }
            }
            if failure == .unread {
                HintRow(text: String(localized: "Could not load the files"), isError: true, onRetry: {
                    reads[id, default: Read()].retrying = true
                    reads[id, default: Read()].attempt += 1
                })
                .disabled(reads[id]?.retrying == true)
            } else if names.isEmpty {
                HintRow(text: String(localized: "File expired — no longer available."), isError: false)
            }
        }
    }

    private func read(_ id: String, attempt: Int) async {
        guard !Task.isCancelled, (reads[id]?.attempt ?? 0) == attempt,
              given[id] == nil, reads[id]?.files == nil, reads[id]?.failure != .gone else { return }
        defer {
            if reads[id]?.attempt == attempt { reads[id]?.retrying = false }
        }
        let group = await TransferFiles.retrying(failed: { error in
            guard (reads[id]?.attempt ?? 0) == attempt else { return }
            let gone = TransferFiles.isGone(error)
            reads[id, default: Read()].failure = gone ? .gone : .unread
        }) { try await resolve(id) }
        guard !Task.isCancelled, (reads[id]?.attempt ?? 0) == attempt, let group else { return }
        reads[id, default: Read()].files = group.readyFiles
        reads[id]?.failure = nil
    }

    private var media: [TransferDownloadGroup.File] { files.filter { $0.isImage || $0.isVideo } }
    /// Images and videos with a link show as thumbnails; without one, as a chip
    /// with their name, which a thumbnail's square has no room for.
    private var thumbnails: [TransferDownloadGroup.File] { media.filter { $0.downloadUrl.flatMap(URL.init(string:)) != nil } }
    private var others: [TransferDownloadGroup.File] { files.filter { !thumbnails.contains($0) } }

    /// The lone image's widest and tallest.
    private static let loneSide: CGFloat = 260

    private func openButton(_ file: TransferDownloadGroup.File, lone: Bool = false) -> some View {
        Button { Task { await open(file) } } label: { label(file, lone: lone) }
            .buttonStyle(.plain)
            .disabled(opening != nil)
            .accessibilityLabel("Open \(file.fileName)")
    }

    @ViewBuilder
    private func label(_ file: TransferDownloadGroup.File, lone: Bool = false) -> some View {
        if lone {
            let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
            FitWithin(side: Self.loneSide) {
                CopiedImage(file: file) { image in
                    image.resizable().scaledToFit()
                        .clipShape(shape)
                        .overlay(shape.strokeBorder(Theme.bubble))
                        .overlay { if opening == file.id { ProgressView() } }
                } placeholder: {
                    shape.fill(Theme.bubble).frame(width: Self.loneSide * 0.75)
                }
            }
        } else if file.isImage || file.isVideo, file.downloadUrl.flatMap(URL.init(string:)) != nil {
            let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
            Group {
                if file.isVideo {
                    // A video draws only from its local copy, fetched through the host guard; black until then.
                    let copy = TransferFiles.path(file)
                    if FileManager.default.fileExists(atPath: copy.path) {
                        VideoFrame(url: copy)
                    } else {
                        Color.black
                    }
                } else {
                    CopiedImage(file: file) { image in
                        image.resizable().scaledToFill()
                    } placeholder: {
                        Theme.bubble
                    }
                }
            }
            .frame(width: 84, height: 84)
            .clipShape(shape)
            // A wide image fills past its square; clipping hides the rest but
            // still takes taps there, which would open it instead of its neighbour.
            .contentShape(shape)
            // Screenshots are mostly white; the outline keeps them off the page.
            .overlay(shape.strokeBorder(Theme.bubble))
            .overlay {
                if opening == file.id {
                    ProgressView()
                } else if file.isVideo {
                    PlayGlyph()
                }
            }
        } else {
            chip(file.fileName, icon: file.isVideo ? "play.rectangle.fill" : file.isImage ? "photo" : "doc", busy: opening == file.id)
        }
    }

    private func chip(_ name: String, icon: String, busy: Bool = false) -> some View {
        HStack(spacing: 8) {
            if busy {
                ProgressView().controlSize(.small)
            } else {
                LucideIcon(systemName: icon)
            }
            Text(name).lineLimit(1).truncationMode(.middle)
        }
        .font(Theme.Text.label)
        .foregroundStyle(Theme.heading)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Theme.bubble, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func open(_ file: TransferDownloadGroup.File) async {
        opening = file.id
        failed = false
        defer { opening = nil }
        do {
            // A file already on disk opens at once; only missing ones are
            // re-signed (presigned links expire) and fetched. The message's
            // other images come along so the pager can swipe between them;
            // its videos are copied once their page shows, the tapped one too.
            let shown = media.contains(file) ? media : [file]
            #if os(iOS)
            let streamed = file.isVideo
            #else
            let streamed = false
            #endif
            let locals = try await TransferFiles.localCopies(
                of: shown.filter { !$0.isVideo || ($0 == file && !streamed) }, tapped: streamed ? nil : file
            ) {
                try await fetch().flatMap(\.files)
            }
            previewItems = shown.compactMap { $0.isVideo ? TransferFiles.path($0) : locals[$0.id] }
            #if os(iOS)
            // Anything the pager can't show (an SVG, say) stays with Quick Look.
            let pageable = previewItems.filter(MediaPager.shows)
            if let start = streamed ? TransferFiles.path(file) : locals[file.id], pageable.contains(start) {
                previewItems = pageable
                pagerStart = start
                return
            }
            #endif
            previewItems = previewItems.filter { FileManager.default.fileExists(atPath: $0.path) }
            preview = locals[file.id]
        } catch {
            failed = true
        }
    }

    /// Every group; one that can't be read drops out, and only all of them fail: as gone when every one is.
    private func fetch() async throws -> [TransferDownloadGroup] {
        var groups: [TransferDownloadGroup] = []
        var failure: Error?
        for id in groupIds {
            do { groups.append(try await resolve(id)) } catch {
                if failure.map(TransferFiles.isGone) ?? true { failure = error }
            }
        }
        if groups.isEmpty, let failure { throw failure }
        return groups
    }
}

/// Offers its content a square of `side` and takes the size the content
/// picks, so a lone image is as wide and as tall as it fits: no empty band
/// above and below a wide one, as a fixed-height frame would leave.
private struct FitWithin: Layout {
    let side: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(ProposedViewSize(width: min(proposal.width ?? side, side), height: side)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
}

/// An image's thumbnail, drawn from its local copy: the copy its tap opens.
private struct CopiedImage<Content: View, Placeholder: View>: View {
    let file: TransferDownloadGroup.File
    @ViewBuilder let content: (Image) -> Content
    @ViewBuilder let placeholder: () -> Placeholder
    @State private var copy: URL?

    var body: some View {
        AsyncImage(url: copy) { phase in
            if let image = phase.image { content(image) } else { placeholder() }
        }
        // Again when the card reads a new link: the old one may have run out before it worked.
        .task(id: file) {
            guard let locals = await TransferFiles.retrying({
                try await TransferFiles.localCopies(of: [file], tapped: file) { [file] }
            }) else { return }
            copy = locals[file.id]
        }
    }
}

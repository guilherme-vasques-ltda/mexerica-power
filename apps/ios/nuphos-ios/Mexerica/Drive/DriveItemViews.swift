import SwiftUI

/// The folder with its emblem and lock, or the symbol of what the item is (MEP-2204).
struct DriveItemIcon: View {
    let item: DriveItem
    let locked: Bool
    let size: CGFloat

    var body: some View {
        switch item {
        case .folder(let path):
            Image(systemName: "folder.fill")
                .resizable().scaledToFit()
                .foregroundStyle(Theme.brand)
                .overlay { if let emblem = driveEmblem(path) { symbol(emblem, size * 0.34).foregroundStyle(Theme.brandText).offset(y: size * 0.05) } }
                .frame(width: size, height: size)
                .overlay(alignment: .bottomTrailing) {
                    if locked {
                        symbol("lock.fill", size * 0.28).padding(2).foregroundStyle(Theme.muted).background(Theme.raised, in: Circle())
                    }
                }
        case .document:
            symbol("doc.text", size * 0.8).foregroundStyle(Theme.link).frame(width: size, height: size)
        case .file(let file):
            symbol(driveFileKind(file.name, contentType: file.contentType).symbol, size * 0.8)
                .foregroundStyle(tone(driveFileKind(file.name, contentType: file.contentType)))
                .frame(width: size, height: size)
        }
    }

    private func symbol(_ name: String, _ side: CGFloat) -> some View {
        Image(systemName: name).resizable().scaledToFit().frame(width: side, height: side)
    }

    private func tone(_ kind: DriveFileKind) -> Color {
        switch kind {
        case .pdf: Theme.danger
        case .sheet: Theme.success
        case .archive: Theme.warning
        case .image, .text: Theme.link
        case .video, .audio, .code, .other: Theme.muted
        }
    }
}

/// One item as a card of the grid or a row of the list. `picked` is nil outside a selection.
struct DriveItemCell<Actions: View>: View {
    let item: DriveItem
    let grid: Bool
    let locked: Bool
    let detail: String
    var picked: Bool?
    /// False for what cannot be moved, while picking.
    var selectable = true
    var hasActions = true
    let onTap: () -> Void
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        Group {
            if grid { card } else { row }
        }
        .opacity(picked != nil && !selectable ? 0.4 : 1)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(identifier)
    }

    private var card: some View {
        Button(action: onTap) {
            VStack(spacing: 6) {
                DriveItemIcon(item: item, locked: locked, size: 52)
                Text(item.name).font(.subheadline).foregroundStyle(Theme.heading).lineLimit(2).multilineTextAlignment(.center)
                if !detail.isEmpty { Text(detail).font(.caption2).foregroundStyle(.secondary).lineLimit(2).multilineTextAlignment(.center) }
            }
            .frame(maxWidth: .infinity, minHeight: 116, alignment: .top)
            .padding(.top, 20)
            .padding([.horizontal, .bottom], 6)
            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(picked == true ? Theme.actionPrimary : Theme.hairline, lineWidth: picked == true ? 2 : 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .modifier(Spoken(item: item, locked: locked, detail: detail, picked: picked))
        .disabled(picked != nil && !selectable)
        .overlay(alignment: .topTrailing) { if picked == nil { menu } else if selectable { check.padding(8) } }
        .contextMenu { if picked == nil { actions() } }
    }

    private var row: some View {
        HStack(spacing: 10) {
            if picked != nil { check.opacity(selectable ? 1 : 0) }
            Button(action: onTap) {
                HStack(spacing: 12) {
                    DriveItemIcon(item: item, locked: locked, size: 28)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(item.name).foregroundStyle(Theme.heading).lineLimit(1)
                        if !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(.secondary) }
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .modifier(Spoken(item: item, locked: locked, detail: detail, picked: picked))
            .disabled(picked != nil && !selectable)
            if picked == nil { menu }
        }
        .contextMenu { if picked == nil { actions() } }
    }

    @ViewBuilder private var menu: some View {
        if hasActions {
            Menu { actions() } label: { Image(systemName: "ellipsis").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle()) }
                .accessibilityLabel(Text("Actions for \(item.name)"))
                .accessibilityIdentifier(isFile ? "mexerica-files-menu" : "mexerica-item-menu")
        }
    }

    private var check: some View {
        Image(systemName: picked == true ? "checkmark.circle.fill" : "circle")
            .foregroundStyle(picked == true ? Theme.actionPrimary : Theme.muted)
            .accessibilityHidden(true)
    }

    private var isFile: Bool { if case .file = item { true } else { false } }

    private var identifier: String {
        switch item {
        case .folder: "mexerica-folders-row"
        case .document: "mexerica-drive-document"
        case .file: "mexerica-files-row"
        }
    }

    /// The name alone names the control; the lock and the details are what it says about itself.
    private struct Spoken: ViewModifier {
        let item: DriveItem
        let locked: Bool
        let detail: String
        let picked: Bool?

        func body(content: Content) -> some View {
            content
                .accessibilityLabel(Text(item.name))
                .accessibilityValue(Text([locked ? String(localized: "Locked folder") : "", detail].filter { !$0.isEmpty }.joined(separator: ", ")))
                .accessibilityAddTraits(picked == true ? .isSelected : [])
        }
    }
}

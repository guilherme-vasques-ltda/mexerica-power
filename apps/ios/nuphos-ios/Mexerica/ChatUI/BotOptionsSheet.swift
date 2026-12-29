import SwiftUI

struct BotOption: Identifiable {
    let id: String
    let title: String
    let symbol: String
    var count: Int? = nil
    var section: String? = nil
}

struct BotOptionsSheet: View {
    let title: String
    let items: [BotOption]
    let pick: (BotOption) -> Void
    let close: () -> Void

    @State private var search = ""
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var iconWidth: CGFloat = 22

    private struct OptionsSection: Identifiable {
        let id: String?
        var options: [BotOption]
    }

    private var sections: [OptionsSection] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        var result: [OptionsSection] = []
        for item in items {
            guard query.isEmpty || item.title.localizedStandardContains(query)
                    || item.section?.localizedStandardContains(query) == true else { continue }
            if let index = result.firstIndex(where: { $0.id == item.section }) {
                result[index].options.append(item)
            } else {
                result.append(OptionsSection(id: item.section, options: [item]))
            }
        }
        return result
    }

    var body: some View {
        let visible = sections
        NavigationStack {
            List {
                ForEach(visible) { section in
                    Section {
                        ForEach(section.options) { option in
                            row(option)
                        }
                    } header: {
                        if let name = section.id {
                            Text(verbatim: name).textCase(nil).foregroundStyle(Theme.muted)
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .listSectionSpacing(.compact)
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .scrollDismissesKeyboard(.interactively)
            .overlay {
                if visible.isEmpty {
                    ContentUnavailableView("No matches", systemImage: "magnifyingglass")
                }
            }
            .navigationTitle(Text(verbatim: title))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: close) {
                        Image(systemName: "xmark")
                            .font(.callout.weight(.medium))
                            .foregroundStyle(Theme.heading)
                            .frame(minWidth: 44, minHeight: 44)
                            .background {
                                if #available(iOS 26, *) {
                                    // The navigation bar supplies the circular glass background.
                                    EmptyView()
                                } else {
                                    Circle().fill(Theme.surface).frame(width: 36, height: 36)
                                }
                            }
                            .contentShape(Circle())
                    }
                    .accessibilityLabel("Close")
                    .accessibilityIdentifier("bot.options.close")
                }
            }
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search")
        }
    }

    private func row(_ option: BotOption) -> some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        return Button { pick(option) } label: {
            HStack(spacing: 12) {
                Image(systemName: option.symbol)
                    .font(.body.weight(.light))
                    .frame(width: iconWidth)
                    .accessibilityHidden(true)
                layout {
                    Text(verbatim: option.title)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if let count = option.count {
                        Text(count, format: .number)
                            .monospacedDigit()
                            .foregroundStyle(Theme.muted)
                            .fixedSize()
                    }
                }
                Image(systemName: "chevron.forward")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Theme.muted)
                    .accessibilityHidden(true)
            }
            .font(Theme.Text.body)
            .foregroundStyle(Theme.heading)
            .multilineTextAlignment(.leading)
            .padding(.vertical, 8)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("bot.option.\(option.id)")
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
        .listRowBackground(Theme.surface)
    }
}

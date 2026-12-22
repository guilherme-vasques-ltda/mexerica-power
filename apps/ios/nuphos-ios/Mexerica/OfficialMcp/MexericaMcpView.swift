import SwiftUI

/// Dedicated MCP connections screen opened from the Atalhos drawer ("MCP") and Account sheet.
/// Reuses `MexericaOfficialMcpModel`, `MexericaOfficialMcpRow` and `.mexericaOfficialMcpPrompts`.
struct MexericaMcpView: View {
    let token: String
    let teamId: String
    let openPlugins: () -> Void
    let onClose: () -> Void

    @State private var model: MexericaOfficialMcpModel
    @State private var loaded = false

    init(token: String, teamId: String, openPlugins: @escaping () -> Void, onClose: @escaping () -> Void) {
        self.token = token
        self.teamId = teamId
        self.openPlugins = openPlugins
        self.onClose = onClose
        let login = MexericaChatConnectLogin()
        _model = State(initialValue: MexericaOfficialMcpModel { url in
            switch await login.open(url, allowed: { _ in true }) {
            case .returned(let callback): .returned(callback)
            case .cancelled: .cancelled
            case .failed: .failed
            }
        })
    }

    var body: some View {
        NavigationStack {
            Group {
                if !loaded {
                    ProgressView()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(Theme.canvas)
                } else if let providers = model.providers, !providers.isEmpty {
                    List {
                        MexericaOfficialMcpNoticeRow(model: model)
                        Section("Official MCP") {
                            ForEach(MexericaOfficialMcp.workingFirst(providers)) { provider in
                                MexericaOfficialMcpRow(model: model, provider: provider)
                            }
                        }
                        .listRowBackground(Theme.surface)

                        Section {
                            Button {
                                onClose()
                                openPlugins()
                            } label: {
                                HStack {
                                    Text("Open Mexerica Plugins")
                                        .foregroundStyle(Theme.link)
                                    Spacer()
                                    MexericaIcon("chev-r", size: 14)
                                        .foregroundStyle(Theme.muted)
                                }
                            }
                        }
                        .listRowBackground(Theme.surface)
                    }
                    .scrollContentBackground(.hidden)
                    .background(Theme.canvas)
                    .refreshable {
                        await model.load(server: MexericaOfficialMcpAPI(token: token), teamId: teamId)
                    }
                } else {
                    VStack(spacing: 14) {
                        MexericaIcon("mcp", size: 36)
                            .foregroundStyle(Theme.muted)
                        Text("MCP not available yet")
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("This workspace doesn't have official MCP connections turned on yet.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                        Button("Open Mexerica Plugins") {
                            onClose()
                            openPlugins()
                        }
                        .prominentButton()
                        .padding(.top, 4)
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)
                }
            }
            .navigationTitle(Text(verbatim: "MCP"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: onClose) {
                        MexericaIcon("x", size: 17)
                            .foregroundStyle(Theme.heading)
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Close")
                }
            }
            .task(id: teamId) {
                loaded = false
                if !teamId.isEmpty {
                    await model.load(server: MexericaOfficialMcpAPI(token: token), teamId: teamId)
                }
                loaded = true
            }
            .mexericaOfficialMcpPrompts(model)
        }
    }
}

import Foundation
import Speech
@main struct App { static func main() async {
  let l = Locale(identifier: "pt-BR")
  do {
    let d = DictationTranscriber(locale: l, preset: .shortDictation)
    print("ditado antes", await AssetInventory.status(forModules: [d]))
    if let r = try await AssetInventory.assetInstallationRequest(supporting: [d]) { try await r.downloadAndInstall() }
    print("ditado depois", await AssetInventory.status(forModules: [d]), await DictationTranscriber.installedLocales.map(\.identifier))
  } catch { print("ditado erro", error) }
  do {
    let s = SpeechTranscriber(locale: l, preset: .transcription)
    if let r = try await AssetInventory.assetInstallationRequest(supporting: [s]) { try await r.downloadAndInstall() }
    print("fala depois", await AssetInventory.status(forModules: [s]), await SpeechTranscriber.installedLocales.map(\.identifier))
  } catch { print("fala erro", error) }
} }

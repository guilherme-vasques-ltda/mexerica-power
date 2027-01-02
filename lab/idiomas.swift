import AVFoundation
import Speech
print("permissao mic", AVCaptureDevice.authorizationStatus(for: .audio).rawValue, "fala", SFSpeechRecognizer.authorizationStatus().rawValue)
print("microfone", AVCaptureDevice.default(for: .audio)?.localizedName ?? "nenhum")
let all = SFSpeechRecognizer.supportedLocales().map(\.identifier).sorted()
print("neste Mac:", all.filter { SFSpeechRecognizer(locale: Locale(identifier: $0))?.supportsOnDeviceRecognition ?? false })
print("total", all.count)

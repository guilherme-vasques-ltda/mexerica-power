import AVFoundation
import Foundation
import Speech
print(AVCaptureDevice.authorizationStatus(for: .audio).rawValue, SFSpeechRecognizer.authorizationStatus().rawValue)
let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = ["/tmp/tudo.sh"]
try! p.run(); p.waitUntilExit()

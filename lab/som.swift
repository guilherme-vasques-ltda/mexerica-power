// What Apple's own sound classifier makes of short sounds.
import AVFoundation
import SoundAnalysis
final class Got: NSObject, SNResultsObserving { var r: [[String: Double]] = []
  func request(_ q: SNRequest, didProduce x: SNResult) { guard let c = x as? SNClassificationResult else { return }; var d: [String: Double] = [:]; for k in c.classifications.prefix(6) { d[k.identifier] = (k.confidence * 1000).rounded() / 1000 }; for s in ["speech", "whispering", "singing", "shout"] { if let k = c.classification(forIdentifier: s) { d[s] = (k.confidence * 1000).rounded() / 1000 } }; r.append(d) } }
let files = CommandLine.arguments.dropFirst(); let q0 = try! SNClassifySoundRequest(classifierIdentifier: .version1); print("JANELAS", q0.windowDurationConstraint)
for w in [0.5, 0.975] { for f in files {
  guard let a = try? AVAudioFile(forReading: URL(fileURLWithPath: f)) else { continue }
  let fmt = a.processingFormat, n = AVAudioFrameCount(a.length), pad = AVAudioFrameCount(fmt.sampleRate * w / 2)
  let b = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: n + 2 * pad)!, x = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: n)!; try! a.read(into: x); b.frameLength = x.frameLength + 2 * pad
  for i in 0..<Int(b.frameLength) { b.floatChannelData![0][i] = Float.random(in: -0.0003...0.0003) }; for i in 0..<Int(x.frameLength) { b.floatChannelData![0][Int(pad) + i] += x.floatChannelData![0][i] }
  let q = try! SNClassifySoundRequest(classifierIdentifier: .version1); q.windowDuration = CMTime(seconds: w, preferredTimescale: 48000); q.overlapFactor = 0.5
  let s = SNAudioStreamAnalyzer(format: fmt), g = Got(); try! s.add(q, withObserver: g); let t = Date(); s.analyze(b, atAudioFramePosition: 0); s.completeAnalysis()
  print("SOM", String(data: try! JSONSerialization.data(withJSONObject: ["f": (f as NSString).lastPathComponent, "w": w, "ms": Date().timeIntervalSince(t) * 1000, "dur": Double(n) / fmt.sampleRate, "r": g.r] as [String: Any]), encoding: .utf8)!)
} }

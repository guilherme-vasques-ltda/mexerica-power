// Writes when sound begins and ends on the virtual microphone, in milliseconds of the clock.
import AVFoundation
let engine = AVAudioEngine(), input = engine.inputNode, format = input.outputFormat(forBus: 0)
var on = false, quiet = 0.0
input.installTap(onBus: 0, bufferSize: 480, format: format) { b, t in
    let n = Int(b.frameLength), p = b.floatChannelData![0]
    let host = AVAudioTime.seconds(forHostTime: t.hostTime) - AVAudioTime.seconds(forHostTime: mach_absolute_time())
    let begin = Date().timeIntervalSince1970 + host
    for i in 0..<n {
        let loud = abs(p[i]) > 0.01, at = (begin + Double(i) / format.sampleRate) * 1000
        if loud { quiet = 0; if !on { on = true; print("som", Int(at)); fflush(stdout) } }
        else if on { quiet += 1 / format.sampleRate; if quiet > 0.12 { on = false; print("fim", Int(at - 120)); fflush(stdout) } }
    }
}
try! engine.start()
RunLoop.main.run()

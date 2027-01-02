import CoreAudio
import Foundation
var pid = pid_t(CommandLine.arguments[1])!, object = AudioObjectID(0), size = UInt32(4)
var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
let a = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, UInt32(MemoryLayout<pid_t>.size), &pid, &size, &object)
var on = [UInt32(9), UInt32(9)]
for (i, s) in [kAudioProcessPropertyIsRunningInput, kAudioProcessPropertyIsRunningOutput].enumerated() {
    address.mSelector = s; size = 4
    _ = AudioObjectGetPropertyData(object, &address, 0, nil, &size, &on[i])
}
print("entrada \(on[0]) saida \(on[1]) erro \(a) objeto \(object)")

import AppKit
let a = CommandLine.arguments
if a.count == 3, let x = Double(a[1]), let y = Double(a[2]) { CGWarpMouseCursorPosition(CGPoint(x: x, y: y)); CGAssociateMouseAndMouseCursorPosition(1) }
let p = CGEvent(source: nil)!.location
print("\(Int(p.x)) \(Int(p.y))")

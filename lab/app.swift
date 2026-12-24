import Foundation
let p = Process()
p.executableURL = URL(fileURLWithPath: "/bin/bash")
p.arguments = ["/tmp/tudo.sh"]
try! p.run()
p.waitUntilExit()

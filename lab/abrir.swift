import Foundation
DistributedNotificationCenter.default().postNotificationName(.init("prova.abrir"), object: CommandLine.arguments[1], userInfo: nil, deliverImmediately: true)

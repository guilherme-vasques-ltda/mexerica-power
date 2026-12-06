import Foundation

#if os(Linux)
// Foundation on Linux has no CFGetTypeID; tests built there tell a JSON true or false from a number by its type code.
func CFGetTypeID(_ number: NSNumber) -> Int { String(cString: number.objCType) == "c" ? CFBooleanGetTypeID() : 0 }
func CFBooleanGetTypeID() -> Int { 1 }
#endif

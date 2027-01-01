import Darwin
import Testing

/// An iPhone gives the main thread 1 MB of stack and the Simulator 8 MB, so a Home whose type was too
/// deep opened in every test and closed on every phone (0.84.0). The project asks the linker for the
/// iPhone's size on the Simulator too, which makes every test that opens the app a test of this.
@MainActor
struct LaunchStackTests {
    @Test func theSimulatorHasTheStackOfAnIPhone() {
        #expect(pthread_main_np() == 1)
        #expect(pthread_get_stacksize_np(pthread_self()) <= 1024 * 1024)
    }
}

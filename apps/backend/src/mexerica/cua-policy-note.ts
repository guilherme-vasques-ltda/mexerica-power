// What the computer-side Computer Use guard does (MEP-712), told to the model
// so a refusal is expected. The computer enforces it; this text grants nothing.
export const CUA_POLICY_NOTE =
  'The computer enforces its own guard: unless the owner switched on app control there, calls run in observe mode, which only reads (no clicks, typing, keys or JavaScript). ' +
  'With app control on, this is how to act (it wins over get_guide): open the app with launch_app {bundle_id} or {name} (on a Mac also urls with local document files); take pid and window_id from list_windows; read the window with get_window_state; then click, double_click, right_click, scroll, drag, type_text, press_key, hotkey or set_value. ' +
  'Every action names pid and window_id, and the element_token from the latest read of that window; pointer actions may use x and y instead, except where the window has a password or payment field. Read again when the window changes, and when a refusal asks for it. ' +
  'When you already know the next steps, send them together: run_steps {steps: [{tool, args}], observe: {}} takes up to 50 and returns the window as it ended. ' +
  'In a browser window only tab shortcuts and scrolling run; the page itself goes through the chrome_ tools or local_browser. Terminals and code editors take no input here; use local_exec. JavaScript, run_script and the clipboard are not available for input. ' +
  'Password, vault and payment fields and system settings are left to the person: ask for that step and continue with the rest. ' +
  'Password, keychain and system sign-in apps are always refused. When the session has allowed apps, only those apps can be reached and whole-screen captures are refused; capture one window instead.'

// What the computer-side Computer Use guard does (MEP-712), told to the model
// so a refusal is expected. The computer enforces it; this text grants nothing.
export const CUA_POLICY_NOTE =
  'The computer enforces its own guard: unless the owner switched on app control there, calls run in observe mode, which only reads (no clicks, typing, keys or JavaScript). ' +
  'Password, keychain and system sign-in apps are always refused. When the session has allowed apps, only those apps can be reached and whole-screen captures are refused; capture one window instead.'

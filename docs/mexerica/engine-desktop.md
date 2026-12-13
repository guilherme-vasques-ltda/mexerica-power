# Mexerica Engine on Desktop

Desktop runs a verified JavaScript module with the Electron executable shipped in the app.
The engine files live in `resources/mexerica-engine` (`Contents/Resources/mexerica-engine`
on macOS). The module and third-party notices have separate SHA-256 values in
`apps/desktop/electron/main/mexerica/engine/inventory.ts`. All targets use the same bytes.
The app verifies the module before use. A missing or changed module makes the engine unavailable.

## System requirements

- The packaging targets are macOS, Linux and Windows on x64 and ARM64.
  For x64 the supported CPU floor is AVX2. There is no separate native engine binary.
- The minimum supported Linux runtime is glibc 2.36. Linux distributions based on musl
  are unsupported. If Electron can start, Connect your AI explains this limitation.
  A system without the dynamic loader required by Electron can fail before the UI opens.
- The desktop session needs a working system credential store. On Linux, provide a Secret
  Service implementation for the account running the app.
- A server supporting the first Mac pilot can still serve Mac clients. For Windows and
  Linux, the server must advertise the corresponding platform in `mexericaEnginePlatforms`
  alongside `mexericaEngine: 1`. Existing external connections keep their own profiles.

## Package verification

From `apps/desktop`, use Node 22.18 or newer with TypeScript stripping enabled, the locked
Desktop dependencies and the Rust toolchain required by the local runtime. Prepare each
target with `node local-runtime/prepare.mjs --targets <target> --desktop-engine --require`.
Use `linux-x64`, `linux-arm64`, `win32-x64`, `win32-arm64`, `darwin-x64` or `darwin-arm64`
on a matching builder. The first preparation needs network access to fetch the pinned
sources and notices. The packaging hooks verify the cache and the actual copied resources.
For an invalid cache, remove only `build/local-runtime/.cache/mexerica-engine` and
`build/local-runtime/.cache/mexerica-engine.stamp`, then repeat preparation.

For example, build the Linux x64 package locally with `pnpm exec vite build` and
`pnpm exec electron-builder --linux AppImage deb --x64 --publish never`.
Repeat with `--arm64` on an ARM64 builder. Check both formats as an ordinary user.
After installing or extracting each artifact, use an empty disposable home and run
the local provider fixtures with the packaged executable. For example, on Linux:

```sh
ELECTRON_RUN_AS_NODE=1 "$APP/mexerica" local-runtime/mexerica/engine/session.test.mjs "$APP" x64
```

Set `APP` to the absolute application directory containing the executable and `resources`.
On Windows use `Mexerica.exe`. For macOS pass the app bundle directory and run
`Contents/MacOS/Mexerica`. Pass the actual target architecture as the last argument.
The test checks the process path, CPU, module and notices, and exercises streaming,
tools, cancellation and resumption with local providers. Repeat the installation and
upgrade checks on each native operating system, including an active session and a path
with spaces and accented characters. Keep system protections enabled.

## Windows installer checks

Use a fresh build directory per version to avoid replacing read-only cache files.
For a test-only NSIS package on a Windows x64 builder, use PowerShell in `apps/desktop`.
Use `win32-arm64` and `nsis:arm64` on an ARM64 builder.

```powershell
node local-runtime/prepare.mjs --targets win32-x64 --desktop-engine --require
pnpm exec vite build
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
pnpm exec electron-builder --win nsis:x64 --publish never
Get-FileHash -Algorithm SHA256 release/*.exe
```

Install on a disposable standard account with system protections enabled. Check a path
with spaces and accents. From the same checkout, set `$app` to the installed directory.
Run the following checks with an empty test profile. The executable must come from the
installation under test. Exit Node mode before opening the normal app.

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
try {
  & (Join-Path $app 'Mexerica.exe') local-runtime/mexerica/engine/session.test.mjs $app x64 | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Installed engine check failed' }
} finally {
  Remove-Item Env:ELECTRON_RUN_AS_NODE
}
```

Use `arm64` as the final argument on ARM64. Test a long model list, restart, sign out
and remove the test connection. During an active reply, apply the next test installer.
Confirm the active session finishes before replacement and the next session uses the
expected package. Keep installer signing and release publication out of this check.

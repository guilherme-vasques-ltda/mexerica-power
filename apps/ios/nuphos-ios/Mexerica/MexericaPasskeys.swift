/// Passkeys need the app to declare `webcredentials` for the relying party's domain
/// (Associated Domains) and that domain to publish `apple-app-site-association`. Test builds
/// declare neither, so the app neither offers nor runs a passkey ceremony until a store build
/// declares them.
enum MexericaPasskeys {
    static let enabled = false
}

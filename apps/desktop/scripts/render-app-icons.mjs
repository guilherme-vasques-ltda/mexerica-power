// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// Upstream Nuphos icon rendering is disabled in Mexerica so upstream trademark
// artwork is never regenerated into apps/desktop/public/ or apps/desktop/build/.
//
// Mexerica manages app icons directly from brand/assets/logo/05-icone-app/:
// - Desktop: brand/assets/logo/05-icone-app/opcoes/ (electron-builder extraResources)
//   and apps/desktop/build/{icon.png,AppIcon.icon}
// - iOS:     python3 apps/ios/mexerica/render-app-icons.py
// - Android: python3 apps/android/mexerica/render-brand-art.py

console.error(
  [
    'apps/desktop/scripts/render-app-icons.mjs is disabled in Mexerica.',
    'Do not regenerate upstream Nuphos icons into apps/desktop/public/ or apps/desktop/build/.',
    'Use brand/assets/logo/05-icone-app/ for Desktop,',
    'apps/ios/mexerica/render-app-icons.py for iOS,',
    'and apps/android/mexerica/render-brand-art.py for Android.',
  ].join('\n'),
)
process.exitCode = 1

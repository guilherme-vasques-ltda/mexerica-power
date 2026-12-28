#!/bin/bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail
cd "$(dirname "$0")/.."
test_dir=$(mktemp -d)
trap 'rm -rf "$test_dir"' EXIT
swiftc -parse-as-library nuphos-ios/Services/SavedAccounts.swift nuphos-ios/Services/AuthSession.swift nuphos-ios/Mexerica/LegalConsent/LegalConsentAPI.swift nuphos-ios/Views/OnboardingLanguage.swift BotAvatars/BotWidgetSnapshot.swift BotAvatars/SingleTilde.swift nuphos-ios/Models/NuphosUser.swift \
  tests/support/AuthSessionStubs.swift tests/AuthSessionTests.swift -o "$test_dir/auth-session"
"$test_dir/auth-session"

# A launch asks for the user and both consents together, and tells the consents only after the user.
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/SavedAccounts.swift nuphos-ios/Services/AuthSession.swift nuphos-ios/Mexerica/LegalConsent/LegalConsentAPI.swift nuphos-ios/Views/OnboardingLanguage.swift BotAvatars/BotWidgetSnapshot.swift BotAvatars/SingleTilde.swift nuphos-ios/Models/NuphosUser.swift \
  tests/support/AuthSessionStubs.swift tests/LaunchConsentTests.swift -o "$test_dir/launch-consent"
"$test_dir/launch-consent"

swiftc -parse-as-library nuphos-ios/Services/SavedAccounts.swift nuphos-ios/Models/NuphosUser.swift \
  tests/support/AuthSessionStubs.swift tests/SavedAccountsTests.swift -o "$test_dir/saved-accounts"
"$test_dir/saved-accounts"

swiftc -parse-as-library nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift tests/AccountOriginTests.swift -o "$test_dir/account-origins"
"$test_dir/account-origins"

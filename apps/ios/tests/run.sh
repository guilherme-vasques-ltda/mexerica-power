#!/bin/bash
# Proof branch only: archives the Release app without signing, as the store build does up to the signature, and checks the package.
set -uo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d); version=$(node -p "require('./package.json').version"); build=$(date -u +%Y%m%d%H%M)
echo "versao $version build $build $(xcodebuild -version | tr '\n' ' ')"
falhou=0
echo "== perfis trocados pelo script de envio"
for n in "iOS" "Widgets" "Notifications" "Share"; do
  c=$(grep -c "PROVISIONING_PROFILE_SPECIFIER = \"Nuphos $n App Store" nuphos-ios.xcodeproj/project.pbxproj); echo "Nuphos $n App Store: $c"; [ "$c" -ge 1 ] || falhou=1
done
echo "== testes do script do TestFlight"
node --test mexerica/loja/testflight-interno.test.mjs 2>&1 | tail -12 || falhou=1
echo "== archive Release sem assinatura"
xcodebuild -project nuphos-ios.xcodeproj -scheme nuphos-ios -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$out/M.xcarchive" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= DEVELOPMENT_TEAM= archive > "$out/a.log" 2>&1
s=$?; echo "archive $s"; [ "$s" = 0 ] || { grep -E 'error:' "$out/a.log" | sort -u | head -20; exit 1; }
mkdir -p "$out/Payload" && cp -R "$out/M.xcarchive/Products/Applications/"*.app "$out/Payload/"
(cd "$out" && zip -qry ensaio.ipa Payload); ls -l "$out/ensaio.ipa"
echo "== conferidor"
python3 -I tests/conferir-pacote.py "$out/ensaio.ipa" --versao "$version" --build "$build" --sem-assinatura || falhou=1
echo "== o conferidor recusa um pacote sem manifesto"
rm "$out/Payload/"*.app/PlugIns/NuphosShare.appex/PrivacyInfo.xcprivacy
(cd "$out" && zip -qry sem.ipa Payload)
python3 -I tests/conferir-pacote.py "$out/sem.ipa" --versao "$version" --sem-assinatura > "$out/sem.txt"; s=$?
grep FALHA "$out/sem.txt"
if [ "$s" = 1 ] && [ "$(grep -c FALHA "$out/sem.txt")" = 1 ] && grep -q "NuphosShare: manifesto de privacidade: não existe" "$out/sem.txt"; then echo "recusou"; else echo "NAO recusou"; falhou=1; fi
exit "$falhou"

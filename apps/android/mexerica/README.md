# Mexerica no Android

O que a pessoa vê com a marca Mexerica, sem reescrever os arquivos que vêm da origem.

- `res/`: arte do Mexerica (ícone do app, ícones alternativos, logo da tela de entrada, ícone de notificação) e os nomes dos ícones no seletor. Entra nos builds debug e release por cima dos recursos de mesmo nome em `app/src/main/res` (`app/build.gradle.kts`).
- `render-brand-art.py`: gera os PNG de `res/` a partir de `brand/assets/logo`. Rode da raiz do repositório depois de mudar a arte.
- Textos: cada build grava em `app/build/generated/res/mexericaBrandStrings*` os textos de `app/src/main/res/values*/strings*.xml` que dizem "Nuphos", já com "Mexerica" (mesma regra do `brandText` do Desktop). Texto novo que chegar da origem já sai com a marca.

A arte segue `brand/LICENCA-DA-ARTE.md`.

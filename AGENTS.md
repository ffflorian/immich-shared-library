# AGENTS.md

## This is a private fork

This repository is `ffflorian/immich-shared-library`, a privately hosted fork of Immich based on upstream release tags. Read `FORK.md` and `SHARED_LIBRARY_PLAN.md` before changing anything.

- Never open pull requests, issues or discussions on `immich-app/immich`. Anything on GitHub targets `ffflorian/immich-shared-library` only; pass `--repo ffflorian/immich-shared-library` explicitly to `gh`.
- Never push to any remote other than `origin`.
- The database must stay compatible with upstream: no migrations, no schema changes, no new keys in the system config JSON. Fork data lives under `ffflorian.*` keys in `system_metadata` and `asset_metadata`.
- Upstream's feature freeze on sharing/asset ownership does not apply to this fork.
- Every push to `shared-library` runs CI and, once the tests pass, publishes the image `ghcr.io/ffflorian/immich-server:v<version>-shared-library-<commit>`. Add `[ci skip]` to the commit message of docs-only commits.
- Push over SSH (`git push origin`). The `gh` token lacks the `workflow` scope, so HTTPS pushes that touch `.github/workflows/` are rejected.
- Weblate never translates fork-only strings. Every new fork key in `i18n/en.json` also gets a German translation in `i18n/de.json` (du, "Datei/Dateien" for items, Apple's terms "Geteilte Mediathek" / "Persönliche Mediathek"). Other locales and upstream keys stay untouched.

Immich monorepo: `server/` (NestJS API + job workers), `web/` (SvelteKit SPA), `mobile/` (Flutter), `native/` (Rust core for mobile), `machine-learning/` (FastAPI + ONNX), `e2e/` (API + Playwright tests), `packages/` (`@immich/sdk`, `@immich/cli`, plugin SDK/core, release scripts), `open-api/`, `i18n/`, `docs/`. Before changing code in `server/`, `web/`, `mobile/`, `native/`, `machine-learning/` or `e2e/`, read that folder's `AGENTS.md`.

## Rules

- Run every build, lint, test and codegen task through mise: `mise //<dir>:<task>`, root tasks as `mise //:<task>`. `mise tasks ls --all` lists them.
- Never hand-edit generated files: `open-api/immich-openapi-specs.json`, `packages/sdk/src/fetch-client.ts`, `mobile/generated/openapi/`, `server/src/queries/*.sql`, and Dart codegen (`*.g.dart`, `*.drift.dart`, `*.freezed.dart`, `router.gr.dart`, `lib/generated/`, `lib/platform/*.g.dart`).
- Only edit `i18n/en.json`; the other locale files come from Weblate (fork exception: see `i18n/de.json` above).
- Do not add code comments. Make the code self-explanatory through naming and structure instead.
- Commit messages are conventional commits.
- Renaming or removing a docs page requires an entry in `docs/static/_redirects`.

## Skills

- **Regenerate the API clients**: after any change to a server controller or DTO, run `mise //:open-api`. It rebuilds the server, rewrites the OpenAPI spec, regenerates the TypeScript SDK and the Dart client. The fork's CI job "OpenAPI" fails if the spec or the TypeScript SDK is stale.
- **Add a translation string**: add the key to `i18n/en.json`, then run `mise //:i18n:format-fix` so the file stays key-sorted (the fork's CI job "i18n" fails otherwise). Web keys are typed against `en.json`, so the key must exist before `tsc` passes.

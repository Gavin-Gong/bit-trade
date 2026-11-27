# Repository Guidelines

## Project Structure & Module Organization

This repository contains a minimal NSH app written in TypeScript/TSX.

- `App.tsx`: application entry point; defines the UI and calls `mount(App)`.
- `App.test.tsx`: headless interaction test for the counter.
- `nsh.json`: application name, identifier, version, and build metadata.
- `tsconfig.json`: project configuration extending NSH-generated TypeScript settings.
- `.nsh/`: generated declarations, configuration, and build output; ignored by Git.

Source and tests currently live at the repository root. Keep related tests alongside new modules. App icon assets live in `assets/` (`assets/icon.svg` editable vector source and `assets/icon.png` 1024×1024 packaged icon referenced by `nsh.json`).

## Build, Test, and Development Commands

Install the `nsh` CLI and run commands from the repository root:

- `./scripts/dev.sh`: launch the native development host with Bitget credentials from the Git-ignored `.env.local` in the repository root. This shell file exports `BITGET_API_KEY`, `BITGET_SECRET_KEY`, and `BITGET_PASSPHRASE`. The account dialog prefills a complete set in development builds.
- `nsh dev`: launch the native development host with hot reload.
- `nsh dev --target web`: run the browser development host.
- `nsh check`: type-check the app using the configured TypeScript settings.
- `nsh test`: run all headless tests.
- `nsh test App.test.tsx`: run the existing interaction test.
- `nsh build`: bundle the app into `.nsh/out`.
- `nsh build --release`: produce a minified build without debug information.
- `./scripts/install-macos.sh`: build a release macOS app and install it to `/Applications`; pass another directory as the first argument to change the destination.

## Coding Style & Naming Conventions

Follow the existing two-space indentation, double quotes, semicolons, and named imports. Use PascalCase for components and camelCase for variables and functions. TypeScript strict mode is enabled.

Use NSH components, signals, and the existing `class` styling convention. Preserve safe-area handling and semantic roles for interactive views. Keep UI labels concise; tooltips should add information beyond visible text.

No formatter or linter is configured. Match surrounding code and run `nsh check` before submitting changes. Edit root configuration files rather than generated `.nsh/` files.

## Testing Guidelines

Use `test`, `expect`, and `open` from `nsh/test`. Name files `*.test.tsx` or `*.test.ts` and describe observable behavior in test names, such as `counts taps`. Open the app, perform interactions, and assert resulting state. Add coverage for changed behavior; no numerical coverage threshold is configured.

## Commit & Pull Request Guidelines

There are no commits yet, so no established commit-message convention exists. Use concise, imperative subjects, such as `Add counter reset action`.

Keep pull requests focused. Describe the behavior change, link relevant issues, and list validation performed. Include screenshots for UI changes. Run `nsh check`, `nsh test`, and `nsh build` before requesting review. Keep generated `.nsh/` and `target/` artifacts out of commits.

## Documentation References

- [Bitget UTA API documentation](https://www.bitget.com/docs/uta/catalog)
- [NSH documentation](https://nsh.dev/docs/)

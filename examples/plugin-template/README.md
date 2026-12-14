# Local plugin template

This template is for a developer building FolioWorks from source. It is not
loaded automatically and does not install or distribute code.

1. Copy `index.ts` into a new `src/plugins/<id>/` directory. Change the
   manifest ID and the `example/hello` command namespace together. Change
   the import from `../../src/sdk` to `../../sdk` in its new location.
2. Request only the SDK capabilities the feature needs. Import FolioWorks
   contracts from `src/sdk`, and use view-scoped resources for view work.
3. Add the plugin explicitly to the bundled catalogue in `src/plugins/index.ts`
   in your local build. Run focused tests, `npm run typecheck` and the relevant
   quality gates. Build to an isolated target before testing in a disposable
   Development vault.
4. Test activation, disable and view closure. The host releases registered
   contributions and rejects callbacks from stopped plugins; the plugin must
   also stop its own timers or asynchronous work when its resources end.

The SDK is currently draft version 0.2.2. See
[the SDK specification](../../docs/architecture/PLUGIN_SDK_SPEC.md) and the
[ecosystem scope](../../docs/architecture/PLUGIN_ECOSYSTEM.md). This template
does not provide third-party code loading, installation or publication.

## Check the SDK declarations

Generate declarations into a new task-owned directory:

```sh
sdk_types_dir=$(mktemp -d /private/tmp/finenotes-sdk-types.XXXXXXXX)
npx tsc -p tsconfig.sdk.json --outDir "$sdk_types_dir"
```

The output contains declarations for the public SDK only. It does not contain
JavaScript, a standalone runtime or an installable package. SDK 0.2 remains a
draft while the migration and compatibility review continue.

## Rehearse package consumption locally

Run `npm run sdk:rehearse` to build a private `@folioworks/foliokit` package in
a fresh temporary directory. It checks that the bundled runtime only uses
SDK source, compiles a separate TypeScript consumer using bundler resolution,
and runs the JavaScript entry in Node. The script prints the package path.
The artifact contains SDK helpers and declarations. Plugin activation and
services still run inside a FolioWorks development build.

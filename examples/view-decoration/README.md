# View decoration example

This local-build example adds a screen-only label to each open notebook view.
Coordinates and font size are in page millimetres. The host removes the
view-scoped decoration when the view closes, its document changes, or the
plugin stops. The label is not written to the notebook or included in export.

To experiment, follow the [local plugin template](../plugin-template/README.md):
copy this file into a new bundled plugin folder, update its SDK import and ID,
register it explicitly in a local build, and use a disposable Development
vault. The example is not loaded automatically and does not install or
distribute executable code.

Run `npx vitest run tests/sdk/view-decoration-example.test.ts` to check the
screen/export boundary and view/plugin cleanup. See the
[SDK specification](../../docs/architecture/PLUGIN_SDK_SPEC.md) for decoration
targets, lifetime and drawing limits.

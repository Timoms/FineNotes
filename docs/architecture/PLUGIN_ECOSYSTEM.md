# Plugin ecosystem and Obsidian distribution constraints

## Initial scope

Compile-time bundled FineNotes feature plugins only. Enable/disable/settings UI
does not download code. All migrated existing features start enabled. Reference
watermark starts unconfigured/disabled; when enabled it is screen-only until
export or print is explicitly opted in.

Standalone packages and companion Obsidian plugins are later compatibility/
distribution milestones. No executable third-party store is implemented or
authorized by this architecture pass.

## Verified public policy sources

Official documentation retrieved during this architecture pass:

1. [Obsidian developer policies](https://docs.obsidian.md/community-directory/developer-policies)
   ([official Markdown source](https://github.com/obsidianmd/obsidian-developer-docs/blob/main/en/Community%20directory/Developer%20policies.md)):
   community-directory plugins must not obfuscate purpose, include client-side
   telemetry, or install/update themselves **or their dependencies**. Network
   use, accounts, payment, outside-vault file access and certain telemetry
   require README disclosure; copyright/licenses must be respected.
2. [Plugin security](https://help.obsidian.md/plugin-security)
   ([official source](https://github.com/obsidianmd/obsidian-help/blob/master/en/Extending%20Obsidian/Plugin%20security.md)):
   Restricted Mode prevents third-party plugin execution. Obsidian cannot
   reliably enforce per-plugin permissions; plugins inherit its access levels.
   The current source describes automatic scans/scorecards and manual review
   for popular, featured and flagged plugins. Review is not a sandbox or a
   guarantee of every future version.
3. [Submission requirements](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)
   ([official source](https://github.com/obsidianmd/obsidian-developer-docs/blob/main/en/Community%20directory/Submission%20requirements%20for%20plugins.md)):
   minimum app compatibility, command-ID conventions and desktop-only native
   dependencies are part of distribution review.

These sources do not establish blanket approval for arbitrary remote-code
loading or a nested executable store. Do not invent a universal remote-import
ban either. Installing/updating executable dependencies conflicts with the
stated directory policy; any different distribution model needs explicit
policy review and maintainer approval before design becomes implementation.
Policies can change: recheck them at that milestone.

## Delivery models

| Model                               | Safe initial scope / limitation                                                                                | Installation and updates                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Bundled feature modules             | Reviewed source built into the same `main.js`; same mobile target and SDK as built-ins                         | Normal FineNotes release/update through the user's existing installation path         |
| Standalone npm developer package    | Development/build-time SDK and feature package, not fetched by running FineNotes                               | Developer installs dependencies in their own build; no host self-update               |
| Declarative template/data catalogue | Existing `.finetemplate`/`.finepaper` patterns; strict parsers/size/path limits, no executable scripts         | User-triggered data import; retain existing consent/disclosure and archive safeguards |
| Companion Obsidian plugin           | Later: independently installed executable plugin calls a documented FineNotes bridge when present              | Obsidian/manual user install and updates; no FineNotes installer                      |
| Remote executable modules/store     | Out of initial scope; same-process permissions are not isolation; policy and supply-chain questions unresolved | No FineNotes fetch/eval/import/install/update path                                    |

Template gallery precedent does not authorize a code gallery. Model downloads
are separately validated data/WASM infrastructure; acquiring a speech WASM
runtime still deserves its own disclosure and policy review, not a generic
plugin-loader exception.

## Manifest and compatibility

Use one readable manifest with stable IDs, plugin version, SDK compatibility,
capabilities and optional/required dependencies. No speculative package solver:
the bundled manifest table is statically validated. See
[PLUGIN_SDK_SPEC](./PLUGIN_SDK_SPEC.md) for draft types.

Later standalone packages may add package metadata and build entrypoints
without exposing a vault-script path. Required dependency cycles, missing host,
SDK mismatch, denied permission and unsupported mobile features have distinct
disabled reasons. A companion unload detaches its FineNotes registration; host
unload invalidates its bridge handles. Load-order-independent bridge discovery
requires public ready/disposed notifications, not `app.plugins.plugins` digging.
That bridge is designed and tested only at the later milestone.

SDK API version, plugin package version, persisted settings schema and notebook
schema are separate. A compatible plugin update does not change notebook bytes
unless the user makes an edit. Future incompatible settings must be preserved
with a visible incompatibility status, never silently defaulted and overwritten.

## Permission honesty

Capabilities guard **host service calls** and provide user-facing disclosure.
They are useful for least-privilege architecture, accidental misuse, tests and
consent. They do not stop JavaScript from using globals, network or Obsidian
objects obtained outside the SDK.

- Built-ins request capabilities too; only host implementation holds vault/
  secrets/native handles.
- Never give provider code reusable credentials. Host network service resolves
  an opaque configured connection and applies existing consent.
- AI tools need the same document-edit permissions and destructive-action
  confirmations as human UI. A network permission is not document-write consent.
- Dependency service access intersects both plugins' declared capabilities.
  It cannot upgrade the caller by delegating to a more privileged plugin.
- Integrity hashes/signatures establish bytes/identity, not benign behavior.

A real sandbox would require different execution and transport boundaries,
especially for DOM and low-latency ink. It is not a prerequisite to the bundled
migration and is not promised by this design.

## Local development foundation

The [typechecked template and declaration build](../../examples/plugin-template/README.md) show a
manifest, command and lifecycle cleanup test for a feature compiled into a
local FineNotes build. The Bundled plugins settings page shows status, version,
SDK range and capabilities and persists local enable/disable choices. The
catalogue remains explicit: this does not discover or execute external code. A
[view-decoration example](../../examples/view-decoration/README.md) shows
screen-only rendering and view/plugin cleanup with a focused lifecycle test.
The local SDK package check (`npm run sdk:rehearse`) produces a private
temporary package and checks independent declaration and JavaScript consumers.
It uses the draft compatibility version and adds no runtime plugin discovery.

Run **Copy bundled plugin diagnostics** from the command palette to copy the
FineNotes version, SDK version, live resource count and compiled-in plugin
status as JSON. The report includes stable error codes when available and
omits exception messages, stack traces, notebook data and credentials. The
command writes to the local clipboard.

## Future developer experience

After reference contracts pass and the SDK surface is frozen:

1. Ship declarations and a small build-time SDK package plus headless test
   utilities; avoid runtime singleton and Obsidian dependencies in declarations.
2. Publish examples for pen, geometry accessory and watermark; document
   supported rendering primitives and data limitations prominently.
3. Supply a minimal template: manifest, entrypoint, dedicated style/template
   files for specialized UI, focused contract test and compatibility declaration.
   Use existing TypeScript/esbuild/Vitest patterns, not a new framework.
4. Document error handling, cleanup, capability/consent rules, mobile validation,
   byte-preserving persistence, export targets, upgrade/deprecation policy and
   GPL-compatible licensing/attribution requirements.
5. Consider a **links/metadata-only** discovery directory separately. It may
   direct users to installation documentation but must not install executable
   dependencies. Do not add analytics, ranking/marketplace payments or an
   executable auto-update service without a new scope decision.

Repository notices distinguish FineNotes GPL-3.0-or-later, Grape/model
Apache-2.0 and speech components with their own licenses. SDK licensing and
redistribution terms need maintainer review; this is not legal advice and does
not silently relicense the SDK or reference examples.

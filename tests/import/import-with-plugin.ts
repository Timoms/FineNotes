import {
  importNotebooks as readNotebooks,
  type ImportOptions,
} from "../../src/import/import-notebook";
import {
  selectArchiveFormat,
  selectSingleFormat,
  visitBackup,
} from "../../src/plugins/notebook-import";

/** Exercise the host parser with the same policy supplied by the built-in plugin. */
export function importNotebooks(
  bytes: Uint8Array,
  name: string,
  options: Partial<ImportOptions> = {},
) {
  return readNotebooks(bytes, name, {
    selectSingle: selectSingleFormat,
    selectArchive: selectArchiveFormat,
    visitBackup,
    ...options,
  });
}

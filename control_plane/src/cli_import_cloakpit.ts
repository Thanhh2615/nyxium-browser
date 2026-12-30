/**
 * CLI: bun run control_plane/src/cli_import_cloakpit.ts --import-cloakpit --source <dir> [--profile-root <dir>] [--db <dir>/<db>] [--state <dir>]
 */
import path from "node:path";
import { ProfileStore } from "./runtime/profile_store";
import { importCloakpit } from "./runtime/import_export";
import { readStorageConfig } from "./runtime/settings_store";

function flag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function main(): number {
  const args = process.argv.slice(2);
  if (!args.includes("--import-cloakpit")) {
    console.error("Usage: --import-cloakpit --source <cloakpit-dir> [--profile-root <dir>] [--db <file>] [--state <dir>] [--allow-private-proxy]");
    return 2;
  }
  const source = flag(args, "source") ?? flag(args, "src");
  if (!source) {
    console.error("Missing required --source <cloakpit-dir>");
    return 2;
  }
  const defaultDataRoot =
    flag(args, "state") ??
    (process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Nyxium")
      : path.join(process.cwd(), ".nyxium-state"));
  const storage = readStorageConfig(defaultDataRoot);
  const store = new ProfileStore(storage.dbPath, {
    allowPrivateProxyForTesting: args.includes("--allow-private-proxy"),
  });
  try {
    const result = importCloakpit({
      sourceDir: source,
      profileRoot: flag(args, "profile-root"),
      dbPath: flag(args, "db"),
      store,
      userDataRoot: storage.profilesDir,
      allowPrivateProxyForTesting: args.includes("--allow-private-proxy"),
    });
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  } finally {
    store.close();
  }
}

process.exit(main());

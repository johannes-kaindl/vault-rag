import { defineConfig, configDefaults } from "vitest/config";
import path from "path";
export default defineConfig({
  test: {
    environment: "happy-dom",
    globals: true,
    // Locale und Zeitzone pinnen. Die frühere `poolMatchGlobs`-Bindung auf
    // tests/index_delta.test.ts entfällt: die Datei liegt nicht mehr in diesem Repo (Umzug ins
    // Kit), und `poolMatchGlobs` gibt es ab vitest 2 nicht mehr.
    env: { TZ: "Europe/Berlin", LC_ALL: "de-DE", LANG: "de-DE" },
    // Default-Excludes + .claude/ (Agent-Worktrees enthalten Repo-Kopien inkl. tests/ →
    // würden sonst jede Test-Datei doppelt einsammeln).
    exclude: [...configDefaults.exclude, ".claude/**"],
  },
  resolve: { alias: { obsidian: path.resolve(__dirname, "./tests/__mocks__/obsidian.ts") } },
});

import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/sv.ts"],
    format: "esm",
    dts: false,
    deps: { neverBundle: ["sv", "@sveltejs/sv-utils"] },
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
  lint: {
    ignorePatterns: ["dist/**", "templates/**"],
    options: { typeAware: true, typeCheck: true },
  },
});

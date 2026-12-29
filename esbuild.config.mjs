import { context } from "esbuild";
import { readFileSync } from "node:fs";

const production = process.argv.includes("--production");
const build = await context({
  entryPoints: ["src/main.ts"],
  outfile: "main.js",
  bundle: true,
  external: ["obsidian", "@codemirror/*", "@lezer/*"],
  format: "cjs",
  target: "es2021",
  footer: { js: "/*\n" + readFileSync("node_modules/marked/LICENSE", "utf8") + "\n*/" },
  sourcemap: production ? false : "inline",
  minify: production,
  logLevel: "info",
});

if (production) {
  try {
    await build.rebuild();
  } finally {
    await build.dispose();
  }
} else {
  await build.watch();
}

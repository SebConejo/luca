// @ts-nocheck
// Builds the canvas vendor modules at dist/canvas-vendor: one React that
// every canvas page, project component and vendored library shares.
//
// React ships CommonJS only, so unpkg can't hand a page a usable ES module,
// and two copies of React on one page break hooks. Each specifier gets its
// own entry, and splitting puts React in one shared chunk.
//
// `export * from 'react'` on a CommonJS module yields only a default export,
// so each entry lists the module's names explicitly, read here at build time.
import path from "path"

const root = path.resolve(import.meta.dir, "..")
const out = path.resolve(root, "dist/canvas-vendor")
const entries = path.resolve(root, "node_modules/.cache/canvas-vendor-entries")

/** Specifier -> entry file name. The page's import map is built from this list (src/workbench/canvas-vendor.ts). */
const COMMONJS: Record<string, string> = {
  "react": "react",
  "react/jsx-runtime": "react-jsx-runtime",
  "react/jsx-dev-runtime": "react-jsx-dev-runtime",
  "react-dom": "react-dom",
  "react-dom/client": "react-dom-client",
}

const IDENT = /^[A-Za-z_$][\w$]*$/

const fs = await import("fs")
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(entries, { recursive: true })

const files: string[] = []
for (const [spec, name] of Object.entries(COMMONJS)) {
  const mod = await import(spec)
  const names = Object.keys(mod.default ?? mod).filter((k) => IDENT.test(k) && k !== "default")
  const file = path.join(entries, `${name}.ts`)
  fs.writeFileSync(file, [
    `import M from ${JSON.stringify(spec)}`,
    `export default M`,
    names.length ? `export const { ${names.join(", ")} } = M` : "",
  ].join("\n"))
  files.push(file)
}

// luca/react: the container hooks. ES source, so a plain re-export keeps its names.
const lucaReact = path.join(entries, "luca-react.ts")
fs.writeFileSync(lucaReact, `export * from ${JSON.stringify(path.resolve(root, "src/react/index.ts"))}`)
files.push(lucaReact)

// Excalidraw is ES source. In the same split build it shares the one React.
// mermaid-to-excalidraw turns Mermaid source into editable shapes; pinned to
// the version Excalidraw itself uses, so Mermaid is bundled once.
const excalidraw = path.join(entries, "excalidraw.ts")
fs.writeFileSync(excalidraw, [
  `export * from "@excalidraw/excalidraw"`,
  `export { parseMermaidToExcalidraw } from "@excalidraw/mermaid-to-excalidraw"`,
].join("\n"))
files.push(excalidraw)

// Excalidraw adds https://esm.sh/... after EXCALIDRAW_ASSET_PATH as a font
// fallback, always. The canvas CSP blocks esm.sh, so each font range logs an
// error. Point the fallback at the fonts beside this bundle instead: a chunk's
// import.meta.url is in dist/canvas-vendor, local or on unpkg alike.
const ESM_SH_FALLBACK = /`https:\/\/esm\.sh\/[\s\S]*?\/dist\/prod\/`/g
const excalidrawFallback = {
  name: "excalidraw-local-fonts",
  setup(build) {
    build.onLoad({ filter: /@excalidraw[\/\\]excalidraw[\/\\]dist[\/\\]prod[\/\\].*\.js$/ }, async (args) => {
      const text = await Bun.file(args.path).text()
      return { contents: text.replace(ESM_SH_FALLBACK, `new URL("./excalidraw/", import.meta.url).href`), loader: "js" }
    })
  },
}

const result = await Bun.build({
  plugins: [excalidrawFallback],
  entrypoints: files,
  root: entries,
  outdir: out,
  target: "browser",
  format: "esm",
  splitting: true,
  minify: true,
  naming: { entry: "[name].mjs", chunk: "chunk-[hash].mjs" },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "process.env.IS_PREACT": JSON.stringify("false"),
    // Bun inlines the build folder here otherwise. Nothing reads it in a browser,
    // and it put a local path in the package and made every build's bytes differ.
    "__dirname": JSON.stringify("/"),
  },
})

if (!result.success) {
  console.error("Canvas vendor build failed:")
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

// Excalidraw's stylesheet, and the fonts it fetches from EXCALIDRAW_ASSET_PATH
// (a CDN by default, which the canvas CSP blocks). All of them, Xiaolai (12MB
// of CJK) too: a missing font makes Excalidraw retry esm.sh for every glyph
// range, and the CSP turns each retry into a console error.
const prod = path.resolve(root, "node_modules/@excalidraw/excalidraw/dist/prod")
fs.mkdirSync(path.join(out, "excalidraw"), { recursive: true })
fs.copyFileSync(path.join(prod, "index.css"), path.join(out, "excalidraw", "excalidraw.css"))
fs.cpSync(path.join(prod, "fonts"), path.join(out, "excalidraw", "fonts"), { recursive: true })

const total = result.outputs.reduce((n, o) => n + o.size, 0)
console.log(`Built canvas vendor: dist/canvas-vendor (${result.outputs.length} modules, ${(total / 1024 / 1024).toFixed(1)}MB, plus Excalidraw css and fonts)`)

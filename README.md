# Kiwi by Notra

Copy any DOM element to the clipboard as native Figma or Paper layers. Paste it into a Figma or Paper file and you get frames, text and vectors instead of a flat image.

```sh
bun add @usenotra/kiwi
```

## Figma

```ts
import { copyAsFigma } from "@usenotra/kiwi";

await copyAsFigma(document.querySelector("#card"), { name: "Card" });
```

`copyAsFigma` walks the rendered element, builds a Figma scene and writes it to the clipboard in Figma's paste format. Call it from a user gesture such as a click, since browsers only allow clipboard writes then.

To get the paste HTML without touching the clipboard, use `buildFigmaPasteHtml(element, options)`.

| Option     | Default           | What it does                          |
| ---------- | ----------------- | ------------------------------------- |
| `name`     | element name      | Name of the top-level frame           |
| `label`    | `name`            | Label shown in the paste metadata     |
| `fileKey`  | `"html-to-figma"` | File key written into the paste data  |

Text is laid out with the browser's computed styles. Glyph outlines fall back to a bundled copy of Inter (SIL Open Font License, see `Inter-OFL.txt`), which loads lazily the first time text needs it.

## Paper

```ts
import { copyAsPaper } from "@usenotra/kiwi/paper";

await copyAsPaper(document.querySelector("#card"));
```

A wrapper with a single child is unwrapped by default. Pass `{ unwrapSingleChild: false }` to keep it. An element that only contains an SVG is copied as `image/svg+xml` where the browser supports it.

## Lower-level entry points

| Import                          | Exports                                 |
| ------------------------------- | --------------------------------------- |
| `@usenotra/kiwi/kiwi`           | Kiwi schema parser and binary codec     |
| `@usenotra/kiwi/packer`         | Figma clipboard buffer and HTML packing |
| `@usenotra/kiwi/scene-builder`  | Scene graph builder                     |
| `@usenotra/kiwi/dom-to-scene`   | DOM to scene conversion                 |
| `@usenotra/kiwi/schema`         | Bundled Figma schema bytes              |

The package runs in the browser and in Bun. It needs a bundler (Vite, webpack, Bun) because `opentype.js` only ships ESM through its `module` field.

## Releasing

Bump `version` in `package.json` and merge to `main`. The publish workflow stages the release on npm with provenance, and a maintainer approves it with `npm stage approve` or on npmjs.com.

## License

MIT

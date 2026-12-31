<p align="center">
  <a href="https://kiwijs.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/usenotra/kiwi/main/.github/banner-dark.png" />
      <img src="https://raw.githubusercontent.com/usenotra/kiwi/main/.github/banner-light.png" width="100%" alt="Kiwi: copy any DOM element into Figma, Paper or Wonder" />
    </picture>
  </a>
</p>

# Kiwi by Notra

Copy any DOM element to the clipboard as native Figma, Paper or Wonder layers. Paste it into an open file and you get frames, text and vectors instead of a flat image.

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
| `fonts`    | none              | Font files to draw text with, keyed by family name |

Figma draws pasted text from the glyph outlines in the paste data, so kiwi needs the font files to reproduce a font exactly. Pass them through `fonts`, keyed by family name, as an `ArrayBuffer` or `Uint8Array` or a list of them for several weights and styles:

```ts
await copyAsFigma(card, {
  fonts: { Gelasio: [regular, bold] },
});
```

Common system fonts are named after metric-compatible fonts Figma has: Georgia becomes Gelasio, Arial and Helvetica become Arimo, Times New Roman becomes Tinos, Courier New becomes Cousine, Calibri becomes Carlito and Cambria becomes Caladea. Without font files, text falls back to a bundled copy of Inter (SIL Open Font License, see `Inter-OFL.txt`) stretched to the browser's letter spacing. It loads lazily the first time text needs it.

Flex containers become auto layout, including reversed directions, baseline alignment and per-child `align-self`. SVG markers, dashes and curves are kept.

## Paper

```ts
import { copyAsPaper } from "@usenotra/kiwi/paper";

await copyAsPaper(document.querySelector("#card"));
```

Paper gets its own layer format, so tables, transforms, bullets and wrapped text match the browser. Pass `{ mode: "html" }` to use Paper's HTML import instead. Text uses the font the browser actually draws, so a page that asks for a font it hasn't loaded still wraps the same way in Paper.

A wrapper with a single child is unwrapped by default. Pass `{ unwrapSingleChild: false }` to keep it. An element that only contains an SVG is copied as `image/svg+xml` where the browser supports it.

## Wonder

```ts
import { copyAsWonder } from "@usenotra/kiwi/wonder";

await copyAsWonder(document.querySelector("#card"));
```

The element lands on the [Wonder](https://wonder.design) canvas as frames, editable text and SVG layers. Flex and grid containers keep their layout, mixed styles stay in one text layer, and tables, transforms, bullets and images match the browser. Use `buildWonderPasteHtml(element, options)` to get the paste HTML without touching the clipboard.

A wrapper with a single child is unwrapped by default, as in Paper. Wonder names pasted layers itself, so layer names are not kept. It also only accepts components copied from its own canvas, so `data-kiwi-component` elements arrive as plain layers.

## What gets captured

Every target reads what the browser draws, not only the elements in the DOM:

- `::before` and `::after` become layers of their own, or join the text they sit in. Pseudo-elements that use CSS counters are skipped.
- Inputs, textareas and selects keep their value or placeholder. Passwords are copied as dots. Native checkboxes and radio buttons are redrawn as vectors.
- `<use>` icons are resolved, including symbols defined elsewhere on the page.
- SVG text stays editable, including styled and positioned `<tspan>`s, rotated labels and text on a path. Figma gets one text layer per line, or per letter where letters are turned individually.
- SVG gradients become Figma gradients. Patterns, repeating gradients and off-center focal points become image fills in Figma. A pattern on a stroke becomes a solid color there.
- Open shadow roots and slots are read like any other element. Closed shadow roots can't be.
- `text-overflow: ellipsis` and `line-clamp` keep their ellipsis. Figma gets the full text with truncation turned on, and so does Paper for single lines. Everywhere else the text is shortened to what is visible.
- `outline`, `text-shadow` and collapsed table borders match the browser. A 50% radius becomes an ellipse in Figma.

The page is changed for a moment while Kiwi measures it and put back before the browser paints.

## Components

Mark an element with `data-kiwi-component="Name"` to copy it as a component. In Figma, the first copy becomes the main component and the rest become instances. In Paper, copies that differ only in text or color become instances with text and color props.

```html
<button data-kiwi-component="Button">Save</button>
<button data-kiwi-component="Button">Publish</button>
```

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

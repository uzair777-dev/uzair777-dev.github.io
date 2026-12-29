# [uzair777-dev.github.io](http://uzairshaikh.pages.dev)

<sub><sup>Click on the above heading to visit the site</sup></sub>

---------------------

This is my portfolio website source code.

You can use it for your own website under the licence GPLv3 (if you know what that means)

I'll explain everything below if I don't get distracte- *Ooo a butterfly* 🦋 ✨

---------------------

## Running Locally (Zero Build Step, Zero npm, Zero API Keys)

Everything lives flat in the repo root (`index.html`, `clipped.css`, `clipped.js`, `pages.js`, `tags.js`, `turn.css`, `turn.js`, `sw.js`, `data/`, `res/`, `devlogs/`). No bundler, no `.env`, no API keys.

Serve the root folder with any static file server (needed so the browser can `fetch()` the JSON/XML files and register the Service Worker on localhost):

```bash
# Python 3 (built into macOS/Linux/Windows)
python3 -m http.server 8000
# Then open http://localhost:8000
```

Or use VS Code Live Server, or push directly to GitHub Pages / Cloudflare Pages with no build command and output directory `/`.

### Tests

```bash
node --test tests/site.test.mjs
node --test tests/browser.test.mjs   # uses system Chrome/Chromium; skips if unavailable
```

## How stuff works

The site is drawn from data files at runtime; visual design is free to change, the data architecture is the point.

| File | Role |
|---|---|
| `index.html`, `404.html`, `devlogs/index.html` | Thin shells: metadata, inline theme bootstrap (before CSS paints), route/asset preloads, cover, shared script tags |
| `clipped.js` | Shell: fetch/receipt, SPA hash routing (`#about`, `#devlogs/1`), tabs, sheet fronts/backs, lazy props, theme toggle, Clippy, cover/boot, silent prefetch |
| `pages.js` | Page renderers from JSON: home, about, experience, contact, resources, 404, generic; GitHub metadata cache/snapshot |
| `tags.js` | Shared content tags (`<censor>`, `<PCensor>`, `<glitch>`), HTML sanitizer, glitch font loader (shares the media cache) |
| `turn.js` / `turn.css` | Page-peel and dark-board wipe transitions (old snapshot overlay over the already-rendered new sheet) |
| `clipped.css` | All styling for the main site and standalone devLOGS page |
| `sw.js` | Service Worker: domain-wide cache `clipped-media-v1` for `/res/**` and `/data/fonts/**` (stale-while-revalidate; range requests bypass) |
| `devlogs/devlogs.js` | devLOGS list (all entries, search/type filter/date sort), entry reader, composer link; reads `devlogs/logs.xml` |
| `devlogs/logs.xml` | All blog posts live here |
| `devlogs/editor.html` | Internal Custom XML Composer (uses legacy `styles.css` + `theme-engine.js`; not part of the public shell) |
| `data/global.json` | Site-wide settings/nav/footer/cover/UI strings/desk+wall props |
| `data/pages/*.json` | Page content |
| `res/` | Images, SVG props, resume PDF/ODT/XML |

### Caching model

- `sw.js` owns cache `clipped-media-v1` (all same-origin `/res/**` and `/data/fonts/**`). It serves cache hits immediately and refreshes in the background; first-visit requests are cached once the worker controls the page.
- On the first cold load, `clipped.js` mounts the active room's props, preloads the current route's images/fonts, warms the current page's media into `clipped-media-v1`, and only then lets the preloader dismiss; other page JSONs prefetch in the background after the first sheet.
- `tags.js` writes glitch fonts into the same cache so even first-visit entry views are picked up by the worker.
- When changing media cache behavior or layout, bump the shared cache name in `sw.js`, `clipped.js` (`C.ASSET_CACHE`), and `tags.js` (`FONT_CACHE`) together.
- Data JSON/XML is intentionally not intercepted by the Service Worker; `clipped.js` memoizes data per page and uses normal fetch timing for the file receipt.

### Routing

- Main pages use hash routes: `/#home`, `/#about`, `/#experience`, `/#contact`, `/#resources`, `/#devlogs`, `/#devlogs/<id>`.
- The nav devLOGS tab uses the SPA route (`#devlogs`) so switching is instant; direct `/devlogs/` and old `/devlogs/#<id>` links load the standalone shell.
- From a standalone page, sheet links point back to `/#<page>`.

### Theme & preloader

- An inline `<head>` script on the three shells applies `data-theme` from `localStorage['clipped.theme']` / `prefers-color-scheme` and `data-light` from the visitor's clock before CSS paints.
- The cover is a minimum-delay loader: dismissal starts at `max(sheetReadyAt, coverStart + preloader.minShow)`; slow loads keep the cover until the sheet is ready, then start the existing unclip/open/remove exit.

## devLOGS (Blog)

`devlogs/logs.xml` is a custom XML feed (inspired by RSS but different):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <channel>
    <item>
      <title>Post title</title>
      <id>1</id>                          <!-- unique identifier -->
      <type></type>                       <!-- optional category for filters -->
      <heading>Card heading</heading>
      <description><![CDATA[Short preview text.]]></description>
      <content>
        Full content shown on entry page. Supports HTML + custom tags.
      </content>
      <pubDate>
        <date>1770976574</date>           <!-- Unix timestamp -->
        <timezone>IST</timezone>
      </pubDate>
    </item>
  </channel>
</feed>
```

### Custom tags (inside `<content>`)

| Tag | What it does |
| --- | --- |
| `<censor>text</censor>` | Replaces every character with `█` (U+2588); screen readers hear "redacted" |
| `<PCensor>text</PCensor>` | Partial censor — first and second-to-last char visible, rest is `*` |
| `<glitch intensity="N">text</glitch>` | Random font + random letter per character. Intensity (2-10) controls animation speed. Empty tag → 3-7 random chars. Fonts load only when an entry containing a glitch tag is opened. |

HTML inside `<content>` is sanitized by `tags.js` with an allowlist. Use XML self-closing syntax for void elements (`<br/>`, `<hr/>`, `<img src="x"/>`).

### List controls

The list renders every entry; there is no pagination. Search (title/heading/description/content/type), type filter buttons (All + each distinct type), and a newest/oldest sort toggle are styled in the sheet's paper/ink look; labels live in `data/pages/devlogs.json` → `controls`.

### Adding a new post

1. Open `devlogs/logs.xml`.
2. Add a new `<item>` inside `<channel>` with a unique numeric `id`, `title`, `heading`, `description`, `content`, and `pubDate`.
3. Done — the list, entry page and composer link update automatically.

## GitHub repo cards

`home.json` lists repo URLs and an optional `github.snapshot` metadata map used as fallback. Repo metadata is cached in `localStorage` under `clipped.github.v2` for 24 hours; stale/missing cache triggers API fetch with a 10s timeout, and failures fall back to cache/snapshot/bare names. OG thumbnails are lazy-loaded when rows approach the viewport.

## TODO

- [x] Make a repository
- [x] Make shi look presentable (hopefully)
- [x] Do styling
- [x] Add resume / download PDF
- [x] Link socials
- [x] Add notes for subjects
- [x] Add a blog + composer
- [x] Document architecture
- [x] Cache fonts/media domain-wide
- [ ] Keep optimizing (measure before changing)

## Mirrors and backup

[Main and original](https://uzairshaikh.pages.dev)
[Github pages mirror](https://uzair777-dev.github.io)

## Credits

### Fonts used

- Atkinson Hyperlegible Next / Mono (SIL OFL; licence texts in `data/fonts/`)
- Caveat (SIL OFL)
- 4-Sided
- Black clouds white sky
- Nazox-nAr0Y
- VahyoneLight-ZpXYl
- Vaticanus
- XCRobot
- zalgo

Credits to their own authors.

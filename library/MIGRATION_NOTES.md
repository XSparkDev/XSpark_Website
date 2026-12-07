# Library migration notes

**Source:** `X_SPARK_WEB-main` (Next.js 16 App Router project)
**Target:** `X SPARK Website  2/library/` (plain HTML5 / CSS / JS)
**Export date:** 7 December 2026
**Items migrated:** **3 documents** (plus the library hub/index page)

The `/library` section was rendered once from the original React components into static
HTML, then all links, styles, fonts and explanation data were extracted and rewritten to
relative paths. The result has **no Next.js, React, framework, or build step** — only
`.html`, `.css`, `.js` and `.woff2` files. The original project was **not modified**;
the render/export ran in a disposable copy outside the project.

---

## 1. What is included

| Output | Purpose |
| --- | --- |
| `index.html` | Library hub: hero, stats, search, category chips, document cards |
| `devops-strategy.html` | *DevOps, DevSecOps & AI-First Engineering Strategy* |
| `xs-card-gtm-strategy.html` | *XS Card Go To Market Strategy* |
| `delivery-framework.html` | *X Spark Software Delivery Framework* |
| `data/library.json` | Full library data — a top-level **array** of all 3 documents |
| `data/categories.json` | Categories, tags, navigation and search-field metadata |
| `assets/library.css` | The original scoped design system, copied verbatim |
| `assets/globals.css` | The compiled global reset/preflight used by the original build |
| `assets/fonts.css` | Local `@font-face` rules for Montserrat + Lora |
| `assets/fonts/*.woff2` | 19 font files (Montserrat 400–900, Lora 400–600 + italics) |
| `assets/library.js` | Dependency-free replacement for the 3 React client components |
| `assets/favicon.png` | Favicon used by the pages |

No images, PDFs, videos or other binary documents were referenced anywhere in the
library source, so none were required. Total: **31 files, ≈1.4 MB**.

### Documents and counts

| Slug | Title | Category | Read | Sections |
| --- | --- | --- | --- | --- |
| `devops-strategy` | DevOps, DevSecOps & AI-First Engineering Strategy | Engineering Strategy | 18 min | 16 |
| `xs-card-gtm-strategy` | XS Card Go To Market Strategy | Go-To-Market | 32 min | 21 |
| `delivery-framework` | X Spark Software Delivery Framework | Delivery Process | 34 min | 25 |

### URL mapping

| Original Next.js route | Static file |
| --- | --- |
| `/library` | `library/index.html` |
| `/library/devops-strategy` | `library/devops-strategy.html` |
| `/library/xs-card-gtm-strategy` | `library/xs-card-gtm-strategy.html` |
| `/library/delivery-framework` | `library/delivery-framework.html` |
| `/` | `../index.html` (the existing site home) |

`xspark.co.za ↗` in the sticky nav is kept as an external link. All other internal links
(including cross-document and in-page `#anchor` links) are relative and were verified to
resolve.

---

## 2. `data/library.json`

A **JSON array**. Each element is one document. Field names are consistent across all
items; `slug` is stable and doubles as the page filename.

```jsonc
[
  {
    "slug": "devops-strategy",
    "title": "DevOps, DevSecOps & AI-First Engineering Strategy",
    "navLabel": "DevOps Strategy",
    "description": "One-paragraph summary shown on the hub card.",
    "category": "Engineering Strategy",
    "updated": "2026-07-01",
    "updatedFormatted": "1 Jul 2026",
    "readingMinutes": 18,
    "icon": "pipeline",
    "tags": ["DevOps", "DevSecOps", "AWS", "..."],
    "keywords": ["...", "..."],
    "toc": [
      { "id": "s01", "num": "01", "label": "Executive Summary" },
      { "id": "s11", "num": "11", "label": "90-Day Execution Plan", "group": "Phase" },
      { "id": "appA", "num": "A", "label": "Glossary", "appendix": true }
    ],
    "sectionCount": 16,
    "href": "devops-strategy.html",
    "bodyFormat": "html",
    "bodyHtml": "<div class=\"lib-doc\"> … </div>",
    "explanations": {
      "dv-partner": {
        "id": "dv-partner",
        "label": "Digital Engineering Partner",
        "section": "§01 · Executive Summary",
        "summary": "Two plain-language sentences.",
        "definitions": [{ "term": "Positioning", "meaning": "…" }],
        "why": "…",
        "example": "…",
        "connects": "…",
        "pitfall": "…",
        "related": [{ "label": "Full glossary", "href": "devops-strategy.html#appA" }]
      }
    }
  }
]
```

### Field meanings

| Field | Type | Meaning |
| --- | --- | --- |
| `slug` | string | Stable identifier; also the page basename (`<slug>.html`) |
| `title` | string | Full document title (H1 / hub card / `<title>`) |
| `navLabel` | string | Short label used in the sticky top navigation |
| `description` | string | Hub-card summary and page `<meta name="description">` |
| `category` | string | One of the three categories in `categories.json` |
| `updated` | string | ISO date (`YYYY-MM-DD`) from the source registry |
| `updatedFormatted` | string | Display form of `updated` (derived during export) |
| `readingMinutes` | number | Estimated reading time from the source registry |
| `icon` | string | Icon key: `pipeline`, `growth`, `framework`, or `library` |
| `tags` | string[] | Hub-card tags; also used for filtering/search |
| `keywords` | string[] | Hidden search terms from the source registry |
| `toc` | object[] | Table of contents — `{ id, num, label, group?, appendix? }` |
| `toc[].id` | string | DOM id of the corresponding `<section>` |
| `toc[].num` | string | Display number (`01`, `A`, …) |
| `toc[].label` | string | Section label |
| `toc[].group` | string? | Optional phase/group heading for the TOC |
| `toc[].appendix` | boolean? | `true` for appendix items (rendered separately) |
| `sectionCount` | number | `toc.length` — number of top-level sections |
| `href` | string | Relative page filename for this document |
| `bodyFormat` | string | Always `"html"` — see §3 |
| `bodyHtml` | string | Full document body as a cleaned HTML fragment |
| `explanations` | object | Map of explanation id → explainer entry |

### Explanation entry shape

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Matches a `data-explain-id` trigger in `bodyHtml` |
| `label` | string | Popover title |
| `section` | string? | Where in the document the term appears |
| `order` | number? | Optional manual walkthrough order (rare) |
| `summary` | string | Always-shown one/two-sentence explanation |
| `definitions` | `{term, meaning}[]?` | Jargon defined inside the popover |
| `why`, `example`, `connects`, `pitfall` | string? | Behind the "More detail" toggle |
| `related` | `{label, href}[]?` | Related links; hrefs are already relative |

Coverage was verified: **devops 10/10, go-to-market 20/20, delivery 19/19** triggers have
matching entries, and every TOC entry resolves to a real element id.

---

## 3. Body format: **HTML**

`bodyHtml` is the **inner HTML of the original `<main id="lib-content">`**, captured after
server rendering. It is not markdown. It contains the exact original markup — headings,
paragraphs, cards, tables, stat blocks, callouts, glossaries, `<details>` blocks and the
explainer trigger buttons — with only these changes:

1. React text-boundary comments (`<!-- -->`) and inline scripts were removed.
2. `href` values were rewritten to the static routes in §1.
3. SSR-only `data-active` state was stripped (the JS sets it at runtime).

The standalone document pages already contain the complete page shell, so `bodyHtml` is
provided for data reuse (search indexes, re-rendering, other generators), not required by
the HTML pages themselves. If you render it yourself, wrap it in:

```html
<div class="lib">
  <main id="lib-content">
    <!-- bodyHtml here -->
  </main>
</div>
```

and load, in this order:

```html
<link rel="stylesheet" href="assets/globals.css" />
<link rel="stylesheet" href="assets/library.css" />
<link rel="stylesheet" href="assets/fonts.css" />
```

`library.css` is scoped under `.lib`. `fonts.css` redefines `--font-lib-sans` /
`--font-lib-serif` to the local font files; without it the page falls back to the system
sans/serif stack.

---

## 4. `data/categories.json`

```jsonc
{
  "itemCount": 3,
  "categories": [
    { "name": "Delivery Process", "slug": "delivery-process", "count": 1,
      "documents": ["delivery-framework"] }
  ],
  "tags": [
    { "tag": "90-day plan", "slug": "90-day-plan", "count": 1,
      "documents": ["devops-strategy"] }
  ],
  "search": {
    "fields": ["title", "description", "category", "tags", "keywords", "toc.label"],
    "note": "The hub searches these fields client-side."
  },
  "navigation": [
    { "label": "Library", "href": "index.html", "slug": null },
    { "label": "DevOps Strategy", "href": "devops-strategy.html", "slug": "devops-strategy" }
  ]
}
```

Categories are derived from each document's `category`; tags are the union of all `tags`
arrays. The hub page bakes the same haystack (title + description + category + tags +
keywords + TOC labels) into a `data-search` attribute on each card so search works without
fetching the JSON.

---

## 5. Interactivity (vanilla JS)

`assets/library.js` replaces the three React client components:

- **`LibraryBrowser`** → live search, category chips, "N of M documents" count, and the
  empty state on `index.html`.
- **`DocShell`** → TOC scroll-spy (`aria-current`), reading-progress percentage/bar, and
  keeping the active chip visible on narrow screens.
- **`ExplainProvider` / `Explain`** → the "?" explainer popovers: hover/click triggers,
  anchored panel (bottom sheet under 640 px), "More detail" toggle, previous/next
  walkthrough, Escape/arrow keys, focus handling and outside-click dismissal. Explanation
  data is embedded per page in `<script id="lib-explanations" type="application/json">`.

The mobile nav/TOC collapse, tables, `<details>` and all hover/focus styling are pure CSS.
Without JavaScript the pages remain fully readable; only the enhancements above are lost.

---

## 6. Assets and paths

- All page links are relative (`*.html`, `#anchor`, `../index.html`).
- All CSS `url()` references are relative to `assets/` (`fonts/<file>.woff2`).
- There are **no `/_next/` paths and no absolute references to the old site**.
- Fonts were recovered from the original build's cached `@font-face` CSS and copied as
  local `.woff2` files; `unicode-range` declarations are preserved.
- The favicon was copied from the new site's `images/favicon.png` so `library/` is
  self-contained.

---

## 7. What changed / what was not migrated

**Intentionally changed**

- **Routing:** Next.js `<Link>` navigation and prefetching became normal page loads.
- **Auth:** no auth provider or guard is present; the source `AuthGuard` is a pass-through,
  so nothing was needed. The library is publicly reachable.
- **Explainer loading:** the original lazy-loaded explanation modules on first hover; here
  the same data is inlined per page (and in `library.json`) to avoid network requests.
- **Fonts:** `next/font/google` build-time loading became static `@font-face` files.
- **Derived field:** `updatedFormatted` was added for convenience; `updated` is unchanged.
- **Hub search index:** `data-search` attributes were added to the hub cards at export
  time to reproduce the original search over keywords and TOC labels.

**Not migrated (and why)**

- **Next.js runtime, React components, client-side router, prefetch, streaming and
  hydration** — replaced by static output, per the brief.
- **Root-layout concerns** — analytics, providers, Font Awesome CDN link, etc. were not
  part of the library's own design and are not used by any library markup.
- **Any other routes of the old site** — only `/library` and its three documents were in
  scope.
- **No content was dropped or skipped:** all 3 documents, every section, all 49 explainer
  entries, all categories, tags and TOC entries are present. No missing images, PDFs or
  broken local links were found.

A static snapshot means later edits to the old Next.js project will **not** propagate;
re-run the extraction if the source content changes.

---

## 8. Verification performed

- All internal `href`/`src` targets resolve on disk; no `/_next/` or old-site URLs remain.
- Every TOC anchor and every explainer trigger has a matching target.
- Hub search, category filtering, chip toggling and empty state tested.
- TOC scroll-spy/progress tested while scrolling.
- Explainer open/close, "More detail", next/previous and Escape tested.
- Real-browser (headless Chrome) checks at 1440 px and 390 px: correct fonts loaded
  (Montserrat + Lora), sticky nav/TOC, two-column layout, mobile explainer sheet, no
  console errors, and no horizontal overflow on any page (wide tables scroll inside their
  own wrappers).

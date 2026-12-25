# Luminous design system

Plain CSS and JavaScript, no build step.

## Files

| File | What it holds |
| :--- | :--- |
| `css/tokens.css` | Fonts, colours, radii, shadows, for light and dark |
| `css/base.css` | Page frame, header, footer, buttons, toasts, dialogs |
| `css/home.css` | Home page: drop tray, search, tool cards |
| `css/tools.css` | Tool pages: work area, options, controls, results |
| `css/pages.css` | Privacy, License and the other text pages |
| `js/ui/toolCatalog.js` | Name, text, colour group and file types of each tool |
| `js/ui/toolShell.js` | The frame around each tool |
| `js/ui/home.js` | Drop tray and search on the home page |

## Colours

Use the variables, never fixed colours, so dark mode works by itself.

- Text: `--ink`, and `--mut` for less important text
- Surfaces: `--bg`, `--card`, `--sunk`
- Main action and focus ring: `--pri`
- Each tool page has the class of its group: `org`, `con`, `shr`, `pro` or `img`. That sets `--c` (accent), `--ct` (text on a tint) and `--cw` (tint).

## A tool page

A tool renders a `.tool-page` with plain parts. `ToolShell` adds the title, sorts the parts into two columns and dresses the controls.

- Work area: `.upload-area`, `.file-info`, `.file-list`, previews
- Options column: `.settings-group`, `.result-actions`, `.progress-container`, `.result-section`, buttons that are direct children
- `data-slot="desk"` or `data-slot="options"` puts a part in the other column
- A `select` with few choices becomes buttons. `data-plain` keeps the menu. The `select` stays in the page and holds the value.
- Leave the drop zone visible after a file is opened: it shrinks to a "Choose another" bar.

## Rules

- Controls are at least 44px high.
- Every control has a label and can be used with the keyboard.
- Animation stops with "reduce motion".
- The icon font holds only the icons listed in `assets/fonts/material-symbols-rounded.names.txt`. A name that is not in it shows as text.
- After changing any CSS or JavaScript file, raise `CACHE_NAME` in `sw.js`, or returning visitors keep the old one. New files go in `index.html` and `sw.js`.

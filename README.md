# ⚡ iZeroPDF - Offline PDF & Image Toolkit

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg?style=flat-square)](https://opensource.org/licenses/MIT)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-black.svg?style=flat-square)](http://makeapullrequest.com)
[![Vanilla JS](https://img.shields.io/badge/Stack-Vanilla%20JS%20%2B%20HTML5-black.svg?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Design](https://img.shields.io/badge/Design-Luminous-0b55f5.svg?style=flat-square)](docs/design-system.md)
[![PWA Ready](https://img.shields.io/badge/PWA-Works%20Offline-black.svg?style=flat-square)](https://web.dev/progressive-web-apps/)
[![GitHub stars](https://img.shields.io/github/stars/AmiNilay/izero-pdf-toolkit.svg?style=social)](https://github.com/AmiNilay/izero-pdf-toolkit)

**iZeroPDF** is a client-side PDF and image manipulation toolkit with the **Luminous** design.

All processing runs inside your browser, also offline once you save a copy of the site. **Your files never leave your device.**

🔗 **Live Deployment:** [https://i-zero-pdf.vercel.app/](https://i-zero-pdf.vercel.app/)  
📂 **Source Code:** [https://github.com/AmiNilay/izero-pdf-toolkit](https://github.com/AmiNilay/izero-pdf-toolkit)

---

## Luminous Design

- **One frame for every tool**: files on the left, options on the right, in light and dark.
- **Drop first**: drop files on the home page and it shows the tools that can open them, or drop them anywhere on a tool page.
- **A colour for each kind of tool**: organize, convert, shrink and print, protect, images.
- **Made for phones too**: large touch targets, no sideways scrolling, reduced motion respected.

More in [docs/design-system.md](docs/design-system.md).

---

## 🔒 100% Private & Security First

- **Zero Server Uploads**: No backend infrastructure. Your files and images are never uploaded or transmitted across the wire.
- **Local Processing**: Conversion, compression and page work run in the memory of your browser with JavaScript, Canvas and, for OCR, WebAssembly.
- **Escaped File Names**: File names and metadata are HTML-escaped before they are shown on the page.
- **AES PDF Encryption**: Standard 128-bit and 256-bit AES encryption powered by `pdf-lib-with-encrypt`.
- **No Tracking**: No cookies or analytics scripts. The libraries, and the language files for OCR, load from public networks (cdnjs, jsDelivr), which see your IP address but never your files.
- **Opt-In Offline Copy**: The site asks before it saves a copy of itself for offline use. Your files are never part of it.

---

## 🛠️ Complete Tool Matrix

### 📑 PDF Manipulation & Management

| Tool | Action |
| :--- | :--- |
| **Merge PDF** | Combine several PDFs in the order you choose. Keeps bookmarks and fillable forms, with optional page numbers and page size. |
| **Split PDF** | Divide a PDF by page ranges, every few pages, single pages, or before the pages you name. |
| **Extract Pages** | Save the pages you pick, each as its own PDF. |
| **Compress PDF** | Make a PDF smaller by level, or aim for a file size. Warns before breaking a digital signature. |
| **PDF to JPG** | Save each page as a JPG at 72, 150 or 300 DPI. |
| **Images to PDF** | Put JPG, PNG, WebP, BMP and GIF images in one PDF, one per page. |
| **Rotate PDF** | Turn one page, some pages or all of them, with a live preview. |
| **Organize PDF** | Drag pages to reorder them, repeat the last page, reverse the order, or delete pages. |
| **Extract Images** | Save the pictures inside a PDF as PNG, JPEG or WebP, one by one or as a ZIP. |
| **Lock PDF** | Add a password with AES encryption, choose permissions, and set a separate password to change them. |
| **Remove Pages** | Pick the pages you want gone in a visual grid and save the rest. |
| **Sign PDF** | Draw, type or upload signatures and place them on any page. Adds a picture, not a certificate-based signature. |
| **Scrub Metadata** | See and remove author, dates, XMP, and EXIF/GPS data from PDFs and photos. |
| **Client-Side OCR** | Read the text in a photo or one page of a scanned PDF with Tesseract.js, in six languages. |
| **Redact PDF** | Black out private content. What you cover is removed, and marked pages become images. |
| **Grayscale PDF** | Turn pages gray or pure black and white to save toner. Pages become images. |
| **Flatten Forms** | Turn form fields and annotations into fixed page content. |
| **PDF to Word (.docx)** | Get the text of a PDF as an editable Word document. Pictures and layout are not converted. |
| **N-Up Imposition** | Put 2, 4, 6 or 8 pages on one sheet of paper for printing. |
| **Compare PDF** | Compare two versions page by page, with additions in green and deletions in red. |
| **Batch Folder** | Remove metadata, make PDFs gray, flatten PDFs, or save images as WebP for a whole folder. |

### 🖼️ Image Utilities

| Tool | Action |
| :--- | :--- |
| **Resize Image** | Set an exact width and height, or scale by percent. |
| **Compress Image** | Make an image smaller by quality, or aim for a file size. |
| **Convert Image** | Switch images to JPG, PNG, WebP, BMP or ICO. Also opens GIF, SVG and AVIF. |
| **Crop Image** | Drag over the part to keep or type exact numbers, with aspect ratio lock and grid. |
| **Rotate Image** | Turn an image in quarter turns, or flip it. |
| **Watermark Image** | Repeat your text diagonally over an image, with your own size, opacity and color. |
| **Photo Resizer** | Preset sizes for ID photos, signatures, social media, shops, ads and print. |
| **Image Editor** | Crop to a circle, square or rounded corners, rotate, flip and add text. |
| **Remove Background** | Make a plain background transparent by color. Best for signatures and logos. |

---

## 🚀 Quick Start & Local Development

No package managers, compilation steps, or build runtimes are required.

### 1. Clone the Repository
```bash
git clone https://github.com/AmiNilay/izero-pdf-toolkit.git
cd izero-pdf-toolkit
```

### 2. Launch Local Static Server

Using Python 3:
```bash
python -m http.server 8000
```

Using Node.js (`npx`):
```bash
npx serve .
```

Using PHP:
```bash
php -S localhost:8000
```

Open `http://localhost:8000` in your browser. The site is tested in Chrome only; other up-to-date browsers should work.

---

## 📚 Technical Stack

- **Markup & Styling**: HTML5, Vanilla CSS3 (own design system, no framework), CSS Grid / Flexbox.
- **Typography & Icons**: [Mona Sans](https://github.com/github/mona-sans) (renamed "iZero Sans", see `assets/fonts`), [Material Symbols](https://fonts.google.com/icons).
- **PDF Manipulation**: [PDF.js](https://mozilla.github.io/pdf.js/) (v3.11.174), [jsPDF](https://github.com/parallax/jsPDF) (v2.5.1), [pdf-lib-with-encrypt](https://github.com/cantoo-scribe/pdf-lib) (v1.2.1).
- **Archiving & Streams**: [JSZip](https://stuk.github.io/jszip/) (v3.10.1), [FileSaver.js](https://github.com/eligrey/FileSaver.js/) (v2.0.5).
- **OCR**: [Tesseract.js](https://github.com/naptha/tesseract.js) (v5).
- **PWA & Offline Execution**: Service Worker cache layer (`sw.js`), Web App Manifest (`manifest.json`).

---

## ✅ Tests

The tests in [`tests/`](tests/) run on GitHub Actions for every push and pull request. They open the site in headless Chrome, use the tools and check the files they produce. Results are on the [Actions page](https://github.com/AmiNilay/izero-pdf-toolkit/actions).

---

## 📖 Documentation

- [User Guide](docs/user-guide.md)
- [API Guide](docs/api.md)
- [Design System](docs/design-system.md)
- [Changelog](docs/changelog.md)
- Older documents: [2026 Features Plan](docs/features-plan-2026.md), [Audit & Fixes Log](docs/audit-and-fixes.md)
- [Security Policy](SECURITY.md)
- [Contributing Guidelines](CONTRIBUTING.md)

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

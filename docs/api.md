# iZeroPDF API

The functions the tools use. Everything runs in the browser. There is no build step: `index.html` loads plain scripts, and each one makes one global object, such as `MergeEngine`.

- `js/utils/` holds helpers, `js/core/` holds the engines that do the work, `js/ui/` holds the tool pages.
- **async** means the function returns a promise.
- Functions throw an `Error` with a message that can be shown to the user.
- `= value` is the default.
- Some engines call the global `showProgress`, which `js/app.js` defines.

## Core Engines

### PDFProcessor
- **async** `getPDFInfo(file)`: `{ fileName, fileSize, totalPages, metadata, metadataRaw }`. `fileSize` is text, such as "1.2 MB".
- **async** `getPDFPageCount(file)`: number of pages.
- **async** `extractImagesFromPDF(file, options)`: the images inside a PDF, encoded again. The result has `images` (each `{ blob, width, height, size, page, format }`), `tooSmall`, `failed` and `failedPages`, or is `null` if cancelled.
  - `minSize = 100` (bytes), `format = 'image/png'`, `quality = 0.92`, `isCancelled`, `timeout = 30000` (ms)

### MergeEngine
- **async** `mergePDFs(pdfFiles, options)`: PDF bytes.
  - `pageSize = null`: `null` uses the size of the first page, `'original'` keeps every page as it is, or `'a4'`, `'letter'`, `'legal'`, `'a3'`, `'a5'`
  - `orientation = null`: `'portrait'` or `'landscape'`
  - `addPageNumbers = false`, `pageNumberPosition = 'bottom-center'`, `pageNumberFormat = 'Page {page} of {total}'`
  - `onNotice(text)`: called for each thing the merged PDF could not keep

### SplitEngine
The split functions return a list of `{ blob, filename, pages, pageCount }`, or `null` when `isCancelled()` returns true. Page numbers start at 1.
- `parsePageList(text, totalPages, allowRanges = true)`: reads text like `1-3, 5, 8-` into one list of pages per item.
- **async** `splitByRanges(pdfFile, ranges, isCancelled)`: one file per range. `ranges` comes from `parsePageList`.
- **async** `splitByPageCount(pdfFile, pagesPerFile, isCancelled)`
- **async** `extractPages(pdfFile, pageNumbers, isCancelled)`: one file per page.
- **async** `splitAtPages(pdfFile, splitPoints, isCancelled)`: a new file starts at each page number.

### CompressEngine
- **async** `compressPDF(pdfFile, options)`: `{ pdfBlob, originalSize, compressedSize, reduction, achieved, note }`, and `unchanged` if the file could not be made smaller. `reduction` is a percentage.
  - `strategy = 'balanced'`: `'lossless'`, `'balanced'` or `'maximum'`
  - `imageQuality`: JPEG quality 10-100, instead of the one of the level
  - `targetSizeKB`: find the best quality that fits this size, instead of using a level
  - `onProgress(percentage, text)`: compression stops if it throws
- **async** `isSigned(pdfFile)`: true if the PDF has a digital signature.
- **async** `compressImage(file, options)`: `{ file, blob, unchanged, originalSize, compressedSize, reduction, width, height, note }`.
  - `quality = 80`, `maxWidth = null`, `maxHeight = null`
- **async** `compressToTargetSize(file, targetSizeKB, options)`: the same for an image that must fit a size, plus `achieved`. Options are `maxWidth` and `maxHeight`.

### GrayscaleEngine
- **async** `convertPdfToGrayscale(file, options)`: PDF bytes. Every page becomes a JPEG picture.
  - `mode = 'grayscale'` or `'monochrome'`, `threshold = 128`, `quality = 0.85`, `scale = 2`, `onProgress(current, total, text)`
- `processImageData(imageData, mode, threshold)`: changes the pixels in place.

### NupEngine
- **async** `imposePdf(file, options)`: PDF bytes.
  - `nup = 2` (or 4, 6, 8), `paperSize = 'A4'` (or `'Letter'`, `'Legal'`), `orientation` (depends on `nup` if left out), `drawBorders = false`
  - `margin = 20` and `spacing = 12` in points
  - `onProgress(current, total, status)`
  - `onLost({ annotations, links })`: how many could not be kept
- `PAGE_SIZES`: the sheet sizes in points.

### FlattenEngine
- **async** `inspectPdfForms(file)`: `{ pageCount, fieldCount, hasForm, fields, annotations, popupTexts, signed }`.
- **async** `flattenPdf(file)`: PDF bytes. Shows a toast if something was lost.
- **async** `flattenWithReport(file)`: `{ bytes, report }`, without a toast.
- `describeWarnings(report)`: the report as a list of sentences for the user.

### RedactEngine
- **async** `redactPages(pdfBuffer, boxesByPage)`: PDF bytes. `boxesByPage` maps a page number to a list of `{ xRatio, yRatio, widthRatio, heightRatio }`, from 0 to 1, relative to the page as shown. Marked pages become pictures.

### SignEngine
- **async** `prepareImage(image)`: `{ data, format, width, height }`, ready to put in a PDF. Takes a data URL, bytes or a file.
- **async** `signPages(pdfBuffer, placements)`: PDF bytes. Each placement is `{ image, pageNumber, xRatio, yRatio, widthRatio, heightRatio }`, measured from the top left corner. This adds pictures, not a digital signature.

### MetadataEngine
- **async** `readPdfMetadata(pdfBuffer)`: `{ title, author, subject, creator, producer, keywords, creationDate, modificationDate, pageCount, xmp, photos }`.
- **async** `scrubPdfMetadata(pdfBuffer, customMetadata = null)`: PDF bytes. `customMetadata` can hold new values for the text fields.
- **async** `scrubPdfWithReport(pdfBuffer, customMetadata = null)`: `{ bytes, report }`.
- **async** `scrubImageMetadata(imageFile, format = 'image/png', quality = 0.95)`: a new image blob without EXIF or GPS data.

### OcrEngine
Languages are Tesseract codes, such as `eng`. Progress is only sent to the run that is being read.
- **async** `recognizeImage(imageSource, lang = 'eng', onProgress = null)`: `{ text, confidence, lines, words }`. Runs wait for each other.
- **async** `recognizePdfPage(pdfBuffer, pageNumber = 1, lang = 'eng', onProgress = null)`: the same for one page.
- **async** `terminate()`: stops the text reader and frees its memory.

### DocxEngine
- **async** `convertPdfToDocx(file, options)`: a .docx blob with the text only. Option: `onProgress(current, total, text)`.
- **async** `extractPdfTextStructure(arrayBuffer, onProgress)`: a list of `{ pageNumber, paragraphs }`.

### CompareEngine
- **async** `loadPdfDocument(file)`: a PDF.js document.
- **async** `renderPageToCanvas(pdfDoc, pageNum, scale = 1.2)`: a canvas.
- `diffCanvases(canvasA, canvasB, threshold = 25)`: `{ diffCanvas, diffCount, totalPixels, diffPercentage }`.

### BatchEngine
- `hasDirectoryPicker()`: true if the browser can write to a folder.
- **async** `pickDirectory()`: asks for a folder.
- **async** `scanDirectory(dirHandle)`: its files, as `{ handle, file, name, size, type }`.
- `isSupportedFile(name)`
- **async** `processBatch(filesList, operation, options, onProgress = null)`: `{ results, succeeded, failed, skipped, zipBlob, savedInPlace }`.
  - `operation`: `'scrub-metadata'`, `'grayscale-pdf'`, `'flatten-pdf'` or `'convert-to-webp'`
  - `dirHandle`: write to a subfolder of this folder instead of making a ZIP
  - `grayscaleMode = 'grayscale'`, `threshold = 128`, `quality = 0.85` (WebP)
  - `onProgress(current, total, text)`

### ImageProcessor
- **async** `imagesToPDF(images, options)`: a jsPDF document, or `null` if cancelled.
  - `pageSize = 'a4'` (or `'letter'`, `'legal'`, `'a3'`, `'a5'`), `orientation = 'portrait'`, `margin = 10` (mm), `quality = 0.92`, `fit = 'contain'` (or `'cover'`, `'fill'`), `isCancelled`

### ImageConverter
- **async** `openImage(file)`: a loaded image, or a clear error if the browser cannot open it.
- **async** `convertImage(file, targetFormat, options)`: `{ file, blob, canvas, originalSize, newSize, reduction, format, width, height, sameFormat }`. If nothing has to change it is only `{ sameFormat: true, message }`.
  - `targetFormat`: `'jpg'`, `'jpeg'`, `'png'`, `'webp'`, `'bmp'` or `'ico'`
  - `quality = 0.92`, `maxWidth`, `maxHeight`
- **async** `batchConvert(files, targetFormat, options)`: a list of the same results. A file that fails gives `{ error, name }`.
- `SUPPORTED_FORMATS`, `OUTPUT_FORMATS`

### CropEngine
Works on one image at a time.
- `initCrop(canvas, image, onChange)`: shows the image and lets the user drag. `onChange` gets the selection, or `null`.
- `setCropFromCoordinates(x, y, width, height, heightLeads)`
- `setAspectLock(locked)`, `setGridVisible(visible)`
- `executeCrop()`: a canvas with the selected part.
- `resetCrop()`

### BgRemovalEngine
- **async** `removeBackground(imageSource, options)`: a PNG blob. It makes pixels close to one color transparent.
  - `targetColor = [255, 255, 255]`, `tolerance = 35`, `smooth = true`

## Utilities

### PdfLoader
Always open PDFs through this. It handles PDFs with restrictions and gives a clear error when a password is needed.
- **async** `load(data, options)`: a pdf-lib document. Takes pdf-lib load options, plus `notify = true` and `fileName`.
- **async** `openWithPdfJs(loadingTask)`: a PDF.js document from `pdfjsLib.getDocument(...)`.
- **async** `notifyRestrictions(pdf)`: tells the user once that the output loses its restrictions.

### FileHelpers
- `escapeHtml(str)`: use this for every file name or other outside text put into HTML.
- **async** `readAsArrayBuffer(file)`, `readAsDataURL(file)`, `readAsText(file)`
- **async** `loadImage(file)`, `loadImageFromDataURL(dataURL)`
- `createPreviewImage(blob)`: an `<img>` element to put on the page.
- **async** `canvasToBlob(canvas, mimeType = 'image/png', quality = 0.92)`
- `downloadFile(url, filename)`, `downloadBlob(blob, filename)`
- `formatFileSize(bytes)`, `getFileExtension(filename)`, `getFileNameWithoutExtension(filename)`

### CanvasHelpers
The image functions return a new canvas.
- `imageToCanvas(image, width = null, height = null)`
- `resizeImage(image, maxWidth, maxHeight, maintainAspect = true)`
- `cropImage(image, x, y, width, height)`
- `rotateImage(image, degrees)`
- `applyFilter(image, filter, value = null)`: `'grayscale'`, `'sepia'`, `'brightness'`, `'contrast'` or `'blur'`
- `getImageData(canvas)`, `putImageData(canvas, imageData)`

### DownloadHelpers
- `downloadBlob(blob, filename)`
- **async** `downloadMultiple(files, delay = 500)`: `files` is a list of `{ blob, filename }`.
- `saveAs(blob, filename)`: uses FileSaver.js if it is loaded.

### ZipHelpers
Each returns a ZIP blob.
- **async** `createZip(files)`: `files` is a list of `{ filename, data }`.
- **async** `createZipFromImages(images, baseName = 'images')`
- **async** `createZipFromPDFs(pdfs, baseName = 'documents')`

### Validators
- `isNumber(value, min = null, max = null)`
- `isPDF(file)`, `isImage(file)`: check the type or the file extension, not the content.
- `checkFileSize(file, maxMB = 100)`: true if the file is not larger.
- `validatePageRange(range, totalPages)`: `{ valid, pages }` or `{ valid: false, error }`.

## Pages and Globals

- `Router.navigate(tool, replaceState)` opens a tool by its id, such as `'merge'`. `Router.getCurrentRoute()` gives the open one. The address is `?tool=merge`.
- `ToolCatalog` (`js/ui/toolCatalog.js`) has the id, name, text and file types of every tool. `get(id)`, `kindOf(file)`, `extensionOf(file)`, `toolsFor(files)`.
- `ToolShell` adds the frame around a tool. `mount(id)`, `open(files)`, `icon(id)`.
- Every tool in `js/ui/` has a controller with `render()`. The router calls it.
- `showToast(type, message, duration = 4000)`: `type` is `'success'`, `'error'`, `'warning'` or `'info'`.
- `showProgress(show, percentage, text)`
- `App.version`: the version of the site.

How to build a tool page is in [design-system.md](design-system.md).

## Raising the Version

Use the same number in `js/app.js`, the footer and `?v=` tags of every HTML page, and the `?v=` tags and `CACHE_NAME` in `sw.js`. `tests/site.test.js` fails if they differ.

/**
 * PDFProcessor - Core PDF operations using PDF.js
 */

const PDFProcessor = (function() {
    'use strict';

    // Configure PDF.js worker
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    /**
     * Convert PDF to images
     */
    async function pdfToImages(file, options = {}) {
        const {
            dpi = 150,
            format = 'image/png',
            quality = 0.92,
            pageRange = null
        } = options;

        const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
        const pdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
        const totalPages = pdf.numPages;
        
        // Determine which pages to process
        let pages = [];
        if (pageRange) {
            const result = Validators.validatePageRange(pageRange, totalPages);
            if (!result.valid) {
                throw new Error(result.error);
            }
            pages = result.pages;
        } else {
            pages = Array.from({ length: totalPages }, (_, i) => i + 1);
        }

        const scale = dpi / 72;
        const images = [];

        for (const pageNum of pages) {
            const page = await pdf.getPage(pageNum);
            const viewport = page.getViewport({ scale });
            
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            
            const renderContext = {
                canvasContext: context,
                viewport: viewport
            };
            
            await page.render(renderContext).promise;
            
            const blob = await FileHelpers.canvasToBlob(canvas, format, quality);
            images.push({
                blob,
                canvas,
                page: pageNum,
                width: canvas.width,
                height: canvas.height
            });
            
            // Update progress
            const progress = (pages.indexOf(pageNum) + 1) / pages.length * 100;
            window.showProgress(true, progress, `Processing page ${pageNum}/${totalPages}`);
        }

        window.showProgress(false);
        return images;
    }

    /**
     * Get PDF info/metadata
     */
    async function getPDFInfo(file) {
        const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
        const pdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
        const metadata = await pdf.getMetadata();
        const totalPages = pdf.numPages;
        
        pdf.destroy();

        return {
            fileName: file.name,
            fileSize: FileHelpers.formatFileSize(file.size),
            totalPages,
            metadata: metadata.info || {},
            metadataRaw: metadata.metadata || null
        };
    }

    /**
     * Extract images from PDF.
     * Images are decoded and encoded again in the chosen format, they are not the original embedded files.
     * @param {File} file
     * @param {Object} options
     *   - minSize: images whose output file is smaller (bytes) are left out
     *   - format, quality: output format; quality applies to JPEG and WebP
     *   - isCancelled: checked between images, stops the work when it returns true
     *   - timeout: ms to wait for an image that never arrives
     * @returns {Promise<Object|null>} images; how many were too small; how many images and pages
     *   could not be read. null if cancelled.
     */
    async function extractImagesFromPDF(file, options = {}) {
        const {
            minSize = 100,  // Minimum size in bytes
            format = 'image/png',
            quality = 0.92,
            isCancelled = () => false,
            timeout = 30000
        } = options;

        const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
        // Without OffscreenCanvas PDF.js hands over the exact pixels, and does not shrink large images
        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer, isOffscreenCanvasSupported: false });
        const canvas = document.createElement('canvas');
        const result = { images: [], tooSmall: 0, failed: 0, failedPages: 0 };
        const seenIds = new Set();
        const seenPixels = new Set();
        let patience = timeout;

        try {
            const pdf = await PdfLoader.openWithPdfJs(loadingTask);
            const totalPages = pdf.numPages;

            for (let i = 1; i <= totalPages; i++) {
                if (isCancelled()) return null;
                window.showProgress(true, (i - 1) / totalPages * 100, `Scanning page ${i}/${totalPages}`);

                let page, sources;
                try {
                    page = await pdf.getPage(i);
                    sources = findImages(await page.getOperatorList());
                } catch (e) {
                    console.warn(`Could not read page ${i}:`, e);
                    result.failedPages++;
                    continue;
                }

                for (const source of sources) {
                    if (isCancelled()) return null;
                    if (source.id) {
                        if (seenIds.has(source.id)) continue;
                        seenIds.add(source.id);
                    }

                    try {
                        const image = source.id ? await getPageObject(page, source.id, patience) : source.image;
                        patience = timeout;

                        // PDF.js gives an image used on several pages more than one id, so compare the content
                        const imageData = toImageData(image, source.isMask);
                        const key = hashPixels(imageData);
                        if (seenPixels.has(key)) continue;
                        seenPixels.add(key);

                        const blob = await encodeImage(canvas, imageData, format, quality);
                        if (blob.size < minSize) {
                            result.tooSmall++;
                            continue;
                        }
                        result.images.push({
                            blob,
                            width: imageData.width,
                            height: imageData.height,
                            size: blob.size,
                            page: i,
                            format: blob.type
                        });
                    } catch (e) {
                        console.warn(`Could not extract an image on page ${i}:`, e);
                        // After one image never arrived, do not wait as long for each of the others
                        if (e.isTimeout) patience = Math.min(timeout, 1000);
                        result.failed++;
                    }
                }
                page.cleanup();
            }
            return isCancelled() ? null : result;
        } finally {
            canvas.width = canvas.height = 0;
            loadingTask.destroy();
            if (!isCancelled()) window.showProgress(false);
        }
    }

    /**
     * List the images painted by an operator list. Form XObjects are already part of it,
     * tiling patterns have a list of their own.
     * @returns {Array} { id, isMask } for images to fetch from the page, { image, isMask } for inline ones
     */
    function findImages(operatorList, found = []) {
        const OPS = pdfjsLib.OPS;
        const add = (image, isMask) => {
            const data = isMask ? image.data : image;
            found.push(typeof data === 'string' ? { id: data, isMask } : { image, isMask });
        };

        operatorList.fnArray.forEach((fn, i) => {
            const args = operatorList.argsArray[i];
            switch (fn) {
                case OPS.paintImageXObject:
                case OPS.paintImageXObjectRepeat:
                case OPS.paintInlineImageXObject:
                    add(args[0], false);
                    break;
                case OPS.paintImageMaskXObject:
                case OPS.paintImageMaskXObjectRepeat:
                    add(args[0], true);
                    break;
                case OPS.paintImageMaskXObjectGroup:
                    args[0].forEach(mask => add(mask, true));
                    break;
                case OPS.setFillColorN:
                case OPS.setStrokeColorN:
                    if (args[0] === 'TilingPattern') findImages(args[2], found);
                    break;
            }
        });
        return found;
    }

    /**
     * Wait for an object that the PDF.js worker sends separately from the operator list
     */
    function getPageObject(page, id, timeout) {
        // Objects shared between pages have ids starting with g_
        const store = id.startsWith('g_') ? page.commonObjs : page.objs;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(Object.assign(new Error(`Image ${id} was not received`), { isTimeout: true }));
            }, timeout);
            store.get(id, data => {
                clearTimeout(timer);
                resolve(data);
            });
        });
    }

    /**
     * Convert an image from PDF.js to RGBA. A mask, which has no colors of its own,
     * becomes black on transparent.
     */
    function toImageData(image, isMask) {
        if (!image || !(image.data || image.bitmap)) throw new Error('Image could not be decoded');
        const { width, height, data, kind } = image;

        if (image.bitmap) {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image.bitmap, 0, 0);
            return ctx.getImageData(0, 0, width, height);
        }

        const result = new ImageData(width, height);
        const rgba = result.data;
        if (isMask || kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
            const rowBytes = (width + 7) >> 3;
            for (let y = 0, q = 0; y < height; y++) {
                for (let x = 0; x < width; x++, q += 4) {
                    const byte = data[y * rowBytes + (x >> 3)];
                    const isSet = byte === undefined || (byte & (128 >> (x & 7))) !== 0;
                    if (!isMask) rgba[q] = rgba[q + 1] = rgba[q + 2] = isSet ? 255 : 0;
                    rgba[q + 3] = isMask && isSet ? 0 : 255;
                }
            }
        } else if (kind === pdfjsLib.ImageKind.RGB_24BPP) {
            for (let p = 0, q = 0; q < rgba.length; p += 3, q += 4) {
                rgba[q] = data[p];
                rgba[q + 1] = data[p + 1];
                rgba[q + 2] = data[p + 2];
                rgba[q + 3] = 255;
            }
        } else if (kind === pdfjsLib.ImageKind.RGBA_32BPP) {
            rgba.set(data.subarray(0, rgba.length));
        } else {
            throw new Error(`Unknown image kind ${kind}`);
        }
        return result;
    }

    function hashPixels({ width, height, data }) {
        const words = new Uint32Array(data.buffer);
        let a = 0xdeadbeef;
        let b = 0x41c6ce57;
        for (let i = 0; i < words.length; i++) {
            a = Math.imul(a ^ words[i], 2654435761);
            a ^= a >>> 15;
            b = Math.imul(b ^ words[i], 1597334677);
            b ^= b >>> 13;
        }
        return `${width}x${height}:${a >>> 0}:${b >>> 0}`;
    }

    async function encodeImage(canvas, imageData, format, quality) {
        canvas.width = imageData.width;
        canvas.height = imageData.height;
        const ctx = canvas.getContext('2d');
        ctx.putImageData(imageData, 0, 0);
        if (format === 'image/jpeg') {
            // JPEG has no transparency, it would turn black
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        const blob = await FileHelpers.canvasToBlob(canvas, format, quality);
        if (!blob) throw new Error(`Image of ${canvas.width}x${canvas.height} is too large to save`);
        return blob;
    }

    /**
     * Get total pages in PDF
     */
    async function getPDFPageCount(file) {
        const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
        const pdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
        return pdf.numPages;
    }

    // Public API
    return {
        pdfToImages,
        getPDFInfo,
        extractImagesFromPDF,
        getPDFPageCount
    };

})();

// Make PDFProcessor globally available
window.PDFProcessor = PDFProcessor;
/**
 * Sign PDF Engine
 * Places pictures of signatures (drawn, typed or uploaded) on PDF pages using pdf-lib.
 * These are visible images, not certificate-based digital signatures.
 * 100% Client-Side & Private
 */
const SignEngine = (function() {
    'use strict';

    const MAX_IMAGE_SIDE = 2400; // Enough for 300 dpi across a whole page

    /**
     * Embeds one signature image onto a PDF page
     * @param {ArrayBuffer} pdfBuffer - Raw PDF buffer
     * @param {string|Uint8Array|Blob|Object} signatureData - See prepareImage
     * @param {Object} options - { pageNumber, xRatio, yRatio, widthRatio, heightRatio }, see signPages
     * @returns {Promise<Uint8Array>} Signed PDF bytes
     */
    async function signPdf(pdfBuffer, signatureData, options) {
        return signPages(pdfBuffer, [{ ...options, image: signatureData }]);
    }

    /**
     * Embeds any number of signature images, each on its own page and position
     * @param {ArrayBuffer} pdfBuffer - Raw PDF buffer
     * @param {Array<Object>} placements - { image, pageNumber, xRatio, yRatio, widthRatio, heightRatio }
     *   Ratios (0 to 1) are relative to the page as displayed by PDF.js (rotation and cropping
     *   included), measured from its top left corner. Later ones are drawn on top.
     * @returns {Promise<Uint8Array>} Signed PDF bytes
     */
    async function signPages(pdfBuffer, placements) {
        if (typeof PDFLib === 'undefined' || typeof pdfjsLib === 'undefined') {
            throw new Error('Required PDF libraries are not loaded');
        }
        if (!placements || placements.length === 0) {
            throw new Error('No signatures to place');
        }

        const pdfDoc = await PdfLoader.load(pdfBuffer);
        const pages = pdfDoc.getPages();
        const embedded = new Map(); // A signature used several times is stored once

        // slice: PDF.js takes the buffer away from its owner
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBuffer).slice() });
        try {
            const pdf = await PdfLoader.openWithPdfJs(loadingTask);

            for (const placement of placements) {
                const { image, pageNumber = 1, xRatio, yRatio, widthRatio, heightRatio } = placement;
                if (!(pageNumber >= 1 && pageNumber <= pages.length)) {
                    throw new Error('Page ' + pageNumber + ' is out of range (1-' + pages.length + ')');
                }
                if (![xRatio, yRatio, widthRatio, heightRatio].every(Number.isFinite) || widthRatio <= 0 || heightRatio <= 0) {
                    throw new Error('Invalid signature position on page ' + pageNumber);
                }

                if (!embedded.has(image)) {
                    const ready = image && image.format ? image : await prepareImage(image);
                    embedded.set(image, ready.format === 'JPEG' ?
                        await pdfDoc.embedJpg(ready.data) : await pdfDoc.embedPng(ready.data));
                }

                // The displayed page can be rotated and show only a part of the PDF page, so its
                // corners are mapped back through the display transform. The picture is turned
                // against the page rotation around its lower left corner to appear upright.
                const viewport = (await pdf.getPage(pageNumber)).getViewport({ scale: 1 });
                const [x, y] = viewport.convertToPdfPoint(
                    xRatio * viewport.width, (yRatio + heightRatio) * viewport.height);
                pages[pageNumber - 1].drawImage(embedded.get(image), {
                    x: x,
                    y: y,
                    width: widthRatio * viewport.width,
                    height: heightRatio * viewport.height,
                    rotate: PDFLib.degrees(viewport.rotation)
                });
            }
        } finally {
            await loadingTask.destroy();
        }

        return await pdfDoc.save();
    }

    /**
     * Redraws an image the way the browser shows it (EXIF rotation applied, transparency kept)
     * in a format that can be embedded in a PDF.
     * @param {string|Uint8Array|Blob} image - Data URL, file bytes or file, of any type the browser can show
     * @returns {Promise<Object>} { data: Uint8Array, format: 'PNG'|'JPEG', width, height }
     */
    async function prepareImage(image) {
        const isDataUrl = typeof image === 'string' && image.startsWith('data:');
        if (!isDataUrl && !(image instanceof Uint8Array) && !(image instanceof Blob)) {
            throw new Error('Invalid signature image data format');
        }

        const blob = isDataUrl ? await (await fetch(image)).blob() : new Blob([image]);
        const start = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
        const isJpeg = start[0] === 0xFF && start[1] === 0xD8;

        let source;
        try {
            source = await FileHelpers.loadImage(blob);
        } catch (e) {
            throw new Error('This image could not be read. Use a PNG, JPEG or WebP file.');
        }

        const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(source.naturalWidth, source.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

        const encoded = await FileHelpers.canvasToBlob(canvas, isJpeg ? 'image/jpeg' : 'image/png', 0.95);
        if (!encoded) throw new Error('This image could not be converted.');
        return {
            data: new Uint8Array(await encoded.arrayBuffer()),
            format: isJpeg ? 'JPEG' : 'PNG',
            width: canvas.width,
            height: canvas.height
        };
    }

    return {
        signPdf: signPdf,
        signPages: signPages,
        prepareImage: prepareImage
    };
})();

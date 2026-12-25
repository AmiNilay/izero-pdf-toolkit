/**
 * ImageProcessor - Core image processing operations
 */

const ImageProcessor = (function() {
    'use strict';

    /**
     * Read the EXIF orientation and the number of colour components of a JPEG.
     * Returns null for anything that is not a JPEG.
     */
    function readJpegInfo(bytes) {
        if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return null;

        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const info = { orientation: 1, components: 0 };
        try {
            let pos = 2;
            while (bytes[pos] === 0xFF) {
                const marker = bytes[pos + 1];
                if (marker === 0xFF) { pos++; continue; } // Fill byte
                if (marker === 0xDA) break; // Pixel data starts here

                if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
                    info.components = view.getUint8(pos + 9);
                } else if (marker === 0xE1 && view.getUint32(pos + 4) === 0x45786966) { // "Exif"
                    const tiff = pos + 10;
                    const little = view.getUint16(tiff) === 0x4949;
                    const ifd = tiff + view.getUint32(tiff + 4, little);
                    const count = view.getUint16(ifd, little);
                    for (let i = 0; i < count; i++) {
                        const entry = ifd + 2 + i * 12;
                        if (view.getUint16(entry, little) === 0x0112) {
                            info.orientation = view.getUint16(entry + 8, little);
                        }
                    }
                }
                pos += 2 + view.getUint16(pos + 2);
            }
        } catch (e) {
            info.components = 0; // Damaged header: let the browser re-encode it
        }
        return info;
    }

    /**
     * Get an image ready for embedding: upright, on white, cropped to cropRatio
     * (width / height) if one is given, and encoded at the wanted quality.
     * Quality 1 keeps JPEG files as they are and stores everything else as lossless PNG.
     */
    async function encodeForPDF(image, quality, cropRatio) {
        const isBlob = image instanceof Blob;
        let source = image;
        if (isBlob) {
            source = await FileHelpers.loadImage(image);
        } else if (typeof image === 'string') {
            source = await FileHelpers.loadImageFromDataURL(image);
        }

        const bytes = isBlob ? new Uint8Array(await FileHelpers.readAsArrayBuffer(image)) : null;
        const jpeg = bytes && readJpegInfo(bytes);
        let width = source.width;
        let height = source.height;

        // PDF viewers ignore EXIF rotation and CMYK is unreliable, so those are always redrawn
        const canKeep = jpeg && !cropRatio && jpeg.orientation === 1 &&
            (jpeg.components === 1 || jpeg.components === 3);
        const original = { data: bytes, format: 'JPEG', width, height };
        if (canKeep && quality >= 1) return original;

        let sx = 0, sy = 0;
        if (cropRatio) {
            const cropWidth = Math.max(1, Math.round(Math.min(width, height * cropRatio)));
            const cropHeight = Math.max(1, Math.round(Math.min(height, width / cropRatio)));
            sx = (width - cropWidth) / 2;
            sy = (height - cropHeight) / 2;
            width = cropWidth;
            height = cropHeight;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff'; // JPEG has no transparency, it would turn black
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(source, sx, sy, width, height, 0, 0, width, height);

        const format = quality >= 1 && !jpeg ? 'PNG' : 'JPEG';
        const blob = await FileHelpers.canvasToBlob(canvas, format === 'PNG' ? 'image/png' : 'image/jpeg', quality);
        canvas.width = canvas.height = 0; // Free the pixels now

        // Never make a JPEG bigger by encoding it again
        if (canKeep && (!blob || bytes.length <= blob.size)) return original;
        if (!blob) throw new Error('the image is too large for this browser');

        return { data: new Uint8Array(await FileHelpers.readAsArrayBuffer(blob)), format, width, height };
    }

    /**
     * Convert images to PDF.
     * Returns null if options.isCancelled() says the result is no longer wanted.
     */
    async function imagesToPDF(images, options = {}) {
        const {
            pageSize = 'a4',
            orientation = 'portrait',
            margin = 10,
            quality = 0.92,
            fit = 'contain', // 'contain' (whole image), 'cover' (crop to the margins), 'fill' (stretch)
            isCancelled = () => false
        } = options;

        const { jsPDF } = window.jspdf;
        
        // Page size mapping
        const pageSizes = {
            'a4': { width: 210, height: 297 },
            'letter': { width: 215.9, height: 279.4 },
            'legal': { width: 215.9, height: 355.6 },
            'a3': { width: 297, height: 420 },
            'a5': { width: 148, height: 210 }
        };

        let pageSizeObj = pageSizes[pageSize] || pageSizes['a4'];
        if (orientation === 'landscape') {
            pageSizeObj = { width: pageSizeObj.height, height: pageSizeObj.width };
        }

        const pdf = new jsPDF({
            orientation: orientation,
            unit: 'mm',
            format: [pageSizeObj.width, pageSizeObj.height],
            compress: true
        });

        const pageWidth = pageSizeObj.width - (margin * 2);
        const pageHeight = pageSizeObj.height - (margin * 2);

        for (let i = 0; i < images.length; i++) {
            const image = images[i];
            
            // Add new page for each image (except first)
            if (i > 0) {
                pdf.addPage([pageSizeObj.width, pageSizeObj.height]);
            }

            if (!(image instanceof HTMLCanvasElement) && !(image instanceof Blob) &&
                !(typeof image === 'string' && image.startsWith('data:image'))) {
                throw new Error(`Unsupported image format at index ${i}`);
            }

            // Load and encode the image
            let encoded;
            try {
                encoded = await encodeForPDF(image, quality, fit === 'cover' ? pageWidth / pageHeight : null);
            } catch (error) {
                const reason = error instanceof Error ? error.message : 'the file is damaged or not supported';
                throw new Error(`Could not use ${image.name || 'image ' + (i + 1)}: ${reason}`);
            }
            if (isCancelled()) return null;

            // Calculate dimensions to fit page. 'cover' is already cropped to the page's shape
            let finalWidth = pageWidth;
            let finalHeight = pageHeight;
            if (fit === 'contain') {
                const scale = Math.min(pageWidth / encoded.width, pageHeight / encoded.height);
                finalWidth = encoded.width * scale;
                finalHeight = encoded.height * scale;
            }

            // Center the image
            const x = margin + (pageWidth - finalWidth) / 2;
            const y = margin + (pageHeight - finalHeight) / 2;

            pdf.addImage(encoded.data, encoded.format, x, y, finalWidth, finalHeight);
            
            // Update progress
            const progress = (i + 1) / images.length * 100;
            window.showProgress(true, progress, `Processing image ${i + 1}/${images.length}`);
        }

        window.showProgress(false);
        return pdf;
    }

    // Public API
    return {
        imagesToPDF
    };

})();

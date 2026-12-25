/**
 * Image Converter - Convert between image formats
 */

const ImageConverter = (function() {
    'use strict';

    // Known input formats. TIFF and HEIC only open in browsers that can decode them (Safari)
    var SUPPORTED_FORMATS = {
        'image/jpeg': { extensions: ['jpg', 'jpeg'], label: 'JPEG' },
        'image/png': { extensions: ['png'], label: 'PNG' },
        'image/webp': { extensions: ['webp'], label: 'WebP' },
        'image/gif': { extensions: ['gif'], label: 'GIF' },
        'image/bmp': { extensions: ['bmp'], label: 'BMP' },
        'image/svg+xml': { extensions: ['svg'], label: 'SVG' },
        'image/tiff': { extensions: ['tiff', 'tif'], label: 'TIFF' },
        'image/heic': { extensions: ['heic'], label: 'HEIC' },
        'image/avif': { extensions: ['avif'], label: 'AVIF' },
        'image/x-icon': { extensions: ['ico'], label: 'ICO' },
        'image/vnd.microsoft.icon': { extensions: ['ico'], label: 'ICO' }
    };

    // Output formats
    var OUTPUT_FORMATS = {
        'jpeg': { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'], label: 'JPEG' },
        'png': { mime: 'image/png', extensions: ['png'], label: 'PNG' },
        'webp': { mime: 'image/webp', extensions: ['webp'], label: 'WebP' },
        'jpg': { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'], label: 'JPEG' },
        'bmp': { mime: 'image/bmp', extensions: ['bmp'], label: 'BMP' },
        'ico': { mime: 'image/x-icon', extensions: ['ico'], label: 'ICO' }
    };

    // Icon sizes written to an ICO file, up to the size of the image
    var ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

    function isFormatSupported(format) {
        return SUPPORTED_FORMATS[format] !== undefined;
    }

    function isOutputFormat(format) {
        return OUTPUT_FORMATS[format] !== undefined;
    }

    /**
     * Decode an image, or throw a readable error if this browser can't
     */
    async function openImage(file) {
        var img;
        try {
            img = await FileHelpers.loadImage(file);
        } catch (e) {
            throw new Error('This browser cannot open ' + file.name);
        }
        if (!img.width || !img.height) {
            throw new Error(file.name + ' has no width or height');
        }
        return img;
    }

    function drawToCanvas(source, canvasWidth, canvasHeight, width, height, background) {
        var canvas = document.createElement('canvas');
        canvas.width = canvasWidth;
        canvas.height = canvasHeight;
        var ctx = canvas.getContext('2d');
        if (background) {
            ctx.fillStyle = background;
            ctx.fillRect(0, 0, canvasWidth, canvasHeight);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, Math.floor((canvasWidth - width) / 2), Math.floor((canvasHeight - height) / 2), width, height);
        return canvas;
    }

    /**
     * Encode with the browser. It silently falls back to PNG for formats it
     * can't write, so check what came back.
     */
    async function encodeCanvas(canvas, format, quality) {
        var blob = await FileHelpers.canvasToBlob(canvas, format.mime, quality);
        if (!blob) {
            throw new Error('Image is too large to save as ' + format.label);
        }
        if (blob.type !== format.mime) {
            throw new Error('This browser cannot create ' + format.label + ' files');
        }
        return blob;
    }

    /**
     * Encode as an uncompressed 24-bit BMP
     */
    function encodeBmp(canvas) {
        var width = canvas.width;
        var height = canvas.height;
        var pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
        // A canvas over the browser's size limit reads back empty instead of white-backed
        if (pixels[3] !== 255) {
            throw new Error('Image is too large to save as BMP');
        }
        var rowSize = Math.ceil(width * 3 / 4) * 4;
        var buffer = new ArrayBuffer(54 + rowSize * height);
        var view = new DataView(buffer);
        var bytes = new Uint8Array(buffer);

        view.setUint16(0, 0x424D);                      // 'BM'
        view.setUint32(2, buffer.byteLength, true);
        view.setUint32(10, 54, true);                   // offset of the pixels
        view.setUint32(14, 40, true);                   // BITMAPINFOHEADER size
        view.setInt32(18, width, true);
        view.setInt32(22, height, true);                // positive: bottom row first
        view.setUint16(26, 1, true);                    // planes
        view.setUint16(28, 24, true);                   // bits per pixel
        view.setUint32(34, rowSize * height, true);
        view.setInt32(38, 3780, true);                  // 96 DPI
        view.setInt32(42, 3780, true);

        var src = 0;
        for (var y = height - 1; y >= 0; y--) {
            var dest = 54 + y * rowSize;
            for (var x = 0; x < width; x++, src += 4) {
                bytes[dest++] = pixels[src + 2];
                bytes[dest++] = pixels[src + 1];
                bytes[dest++] = pixels[src];
            }
        }
        return new Blob([buffer], { type: 'image/bmp' });
    }

    /**
     * Encode as an ICO holding one square PNG per icon size
     */
    async function encodeIco(img, width, height) {
        var longest = Math.max(width, height);
        var largest = Math.min(longest, 256);
        var sizes = ICO_SIZES.filter(function(s) { return s < largest; }).concat(largest);
        var header = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
        var offset = header.byteLength;
        var parts = [header];
        var canvas;

        header.setUint16(2, 1, true);                   // type: icon
        header.setUint16(4, sizes.length, true);

        for (var i = 0; i < sizes.length; i++) {
            var size = sizes[i];
            var scale = size / longest;
            canvas = drawToCanvas(img, size, size,
                Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
            var png = await encodeCanvas(canvas, OUTPUT_FORMATS.png);
            var entry = 6 + 16 * i;
            header.setUint8(entry, size % 256);         // 0 means 256
            header.setUint8(entry + 1, size % 256);
            header.setUint16(entry + 4, 1, true);       // planes
            header.setUint16(entry + 6, 32, true);      // bits per pixel
            header.setUint32(entry + 8, png.size, true);
            header.setUint32(entry + 12, offset, true);
            offset += png.size;
            parts.push(png);
        }
        return { blob: new Blob(parts, { type: 'image/x-icon' }), canvas: canvas };
    }

    async function convertImage(file, targetFormat, options) {
        options = options || {};
        var quality = options.quality || 0.92;
        var maxWidth = options.maxWidth || null;
        var maxHeight = options.maxHeight || null;

        var outputFormat = OUTPUT_FORMATS[targetFormat.toLowerCase()];
        if (!outputFormat) {
            throw new Error('Unsupported target format: ' + targetFormat);
        }

        var img = await openImage(file);

        var scale = Math.min(1, (maxWidth || Infinity) / img.width, (maxHeight || Infinity) / img.height);
        var width = Math.max(1, Math.round(img.width * scale));
        var height = Math.max(1, Math.round(img.height * scale));

        var currentExt = FileHelpers.getFileExtension(file.name);
        var targetExt = targetFormat.toLowerCase();
        if (currentExt === targetExt && scale === 1) {
            return {
                sameFormat: true,
                message: 'File is already in ' + targetExt.toUpperCase() + ' format'
            };
        }

        var mimeType = outputFormat.mime;
        var canvas, blob;
        if (mimeType === 'image/x-icon') {
            var icon = await encodeIco(img, width, height);
            blob = icon.blob;
            canvas = icon.canvas;
            width = canvas.width;
            height = canvas.height;
        } else {
            // JPEG and 24-bit BMP have no transparency: put the image on white
            var opaque = mimeType === 'image/jpeg' || mimeType === 'image/bmp';
            canvas = drawToCanvas(img, width, height, width, height, opaque ? '#ffffff' : null);
            blob = mimeType === 'image/bmp' ? encodeBmp(canvas) : await encodeCanvas(canvas, outputFormat, quality);
        }

        var extension = outputFormat.extensions[0];
        var newFileName = FileHelpers.getFileNameWithoutExtension(file.name) + '.' + extension;
        var newFile = new File([blob], newFileName, { type: mimeType });

        return {
            file: newFile,
            blob: blob,
            canvas: canvas,
            originalSize: file.size,
            newSize: blob.size,
            reduction: ((file.size - blob.size) / file.size * 100),
            format: targetFormat,
            width: width,
            height: height,
            sameFormat: false
        };
    }

    // photo.png and photo.webp both become photo.jpg: number the second one
    function uniquelyNamed(file, usedNames) {
        var base = FileHelpers.getFileNameWithoutExtension(file.name);
        var extension = FileHelpers.getFileExtension(file.name);
        var name = file.name;
        for (var n = 1; usedNames['/' + name.toLowerCase()]; n++) {
            name = base + ' (' + n + ').' + extension;
        }
        usedNames['/' + name.toLowerCase()] = true;
        return name === file.name ? file : new File([file], name, { type: file.type });
    }

    /**
     * Convert several files. One that fails gives { error, name } and the rest go on.
     */
    async function batchConvert(files, targetFormat, options) {
        options = options || {};
        var results = [];
        var total = files.length;
        var usedNames = {};
        
        for (var i = 0; i < total; i++) {
            var result;
            try {
                result = await convertImage(files[i], targetFormat, options);
                if (result.file) {
                    result.file = uniquelyNamed(result.file, usedNames);
                }
            } catch (error) {
                console.error('Could not convert ' + files[i].name + ':', error);
                result = { error: error.message, name: files[i].name };
            }
            results.push(result);
            
            var progress = (i + 1) / total * 100;
            window.showProgress(true, progress, 'Converting image ' + (i + 1) + '/' + total);
        }
        
        window.showProgress(false);
        return results;
    }

    function getSupportedInputFormats() {
        return SUPPORTED_FORMATS;
    }

    function getOutputFormats() {
        return OUTPUT_FORMATS;
    }

    return {
        openImage: openImage,
        convertImage: convertImage,
        batchConvert: batchConvert,
        isFormatSupported: isFormatSupported,
        isOutputFormat: isOutputFormat,
        getSupportedInputFormats: getSupportedInputFormats,
        getOutputFormats: getOutputFormats,
        SUPPORTED_FORMATS: SUPPORTED_FORMATS,
        OUTPUT_FORMATS: OUTPUT_FORMATS
    };

})();

window.ImageConverter = ImageConverter;
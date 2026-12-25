/**
 * CompressEngine - PDF and Image compression
 */

const CompressEngine = (function() {
    'use strict';

    // Longest side of an image is limited to what the page needs at this resolution
    const PDF_LEVELS = {
        lossless: null,
        balanced: { dpi: 150, quality: 75 },
        maximum: { dpi: 96, quality: 50 }
    };
    // Ranges searched to meet a target size, worst to best
    const IMAGE_RANGE = { dpi: [72, 300], quality: [30, 92] };
    const PAGE_RANGE = { dpi: [50, 200], quality: [30, 90] };
    const SEARCH_STEPS = 7;
    const MAX_CANVAS_AREA = 16000000; // Safari silently draws nothing on larger ones
    const SCAN_CHUNK = 4 * 1024 * 1024;
    const SIGNATURE_BROKEN = ' The digital signature is not valid in the compressed file, so keep the original.';

    /**
     * Compress a PDF, by level or to a target size.
     * Text stays text, except when a target size can only be met by turning pages into pictures.
     * @param {File} pdfFile
     * @param {Object} options
     *   - strategy: 'lossless' (file structure only), 'balanced' or 'maximum' (also recompress images)
     *   - imageQuality: JPEG quality (10-100) instead of the default one of the level
     *   - targetSizeKB: ignore the level and find the best quality that fits this size
     *   - onProgress: function(percentage, text); compression stops if it throws
     */
    async function compressPDF(pdfFile, options = {}) {
        const { strategy = 'balanced', imageQuality = null, targetSizeKB = null, onProgress = () => {} } = options;
        const original = await FileHelpers.readAsArrayBuffer(pdfFile);

        if (targetSizeKB) return compressPDFToTargetSize(original, targetSizeKB, onProgress);

        const pdf = await PdfLoader.load(original, { notify: false, updateMetadata: false });
        const signed = hasSignature(pdf);
        compressStructure(pdf);

        const level = PDF_LEVELS[strategy];
        let changed = 0;
        if (level) {
            const settings = { dpi: level.dpi, quality: imageQuality || level.quality };
            const recompressed = await recompressImages(pdf, findImages(pdf), settings, onProgress);
            recompressed.forEach((stream, ref) => pdf.context.assign(ref, stream));
            changed = recompressed.size;
        }

        const bytes = await savePdf(pdf);
        if (bytes.length >= original.byteLength) {
            return keepOriginal(original, 'This file could not be made any smaller, so it was left unchanged.');
        }

        PdfLoader.notifyRestrictions(pdf);
        let note = 'Only the file structure was compressed. Pages, text and images are unchanged.';
        if (changed) {
            note = `Recompressed ${changed} image${changed === 1 ? '' : 's'}. Text stays selectable.`;
        } else if (level) {
            note = 'No images could be made smaller this way. ' + note;
        }
        if (signed) note += SIGNATURE_BROKEN;
        return pdfResult(original, bytes, { note });
    }

    /**
     * Try the least harmful way first: file structure, then images, then pages as pictures
     */
    async function compressPDFToTargetSize(original, targetSizeKB, onProgress) {
        const targetBytes = targetSizeKB * 1024;
        if (original.byteLength <= targetBytes) {
            return keepOriginal(original, 'This file is already under the target size, so it was left unchanged.');
        }

        const pdf = await PdfLoader.load(original, { notify: false, updateMetadata: false });
        const signed = hasSignature(pdf);
        compressStructure(pdf);
        let smallest = await savePdf(pdf);
        const finish = (bytes, details) => {
            PdfLoader.notifyRestrictions(pdf);
            if (signed) details.note += SIGNATURE_BROKEN;
            return pdfResult(original, bytes, details);
        };
        if (smallest.length <= targetBytes) {
            return finish(smallest, {
                note: 'Target met by compressing the file structure only. Pages, text and images are unchanged.'
            });
        }

        const images = findImages(pdf);
        if (images.length) {
            const originals = new Map(images.map(ref => [ref, pdf.context.lookup(ref)]));
            const best = await findBestFit(IMAGE_RANGE, targetBytes, async (settings, step) => {
                const recompressed = await recompressImages(pdf, images, settings,
                    (percentage, text) => onProgress(step * 50 + percentage * 0.5 / (SEARCH_STEPS + 1), text));
                recompressed.forEach((stream, ref) => pdf.context.assign(ref, stream));
                const bytes = await savePdf(pdf);
                originals.forEach((stream, ref) => pdf.context.assign(ref, stream));
                return bytes;
            });
            if (best.fits) {
                return finish(best.bytes, { note: 'Target met by recompressing images. Text stays selectable.' });
            }
            if (best.bytes.length < smallest.length) smallest = best.bytes;
        }

        const pages = await rasterizeToFit(original, targetBytes, onProgress);
        if (pages.fits) {
            return finish(pages.bytes, {
                rasterized: true,
                note: 'Target met only by turning every page into a picture' +
                    ` (about ${Math.round(pages.settings.dpi)} DPI). Text can no longer be selected or searched, and may look blurry.`
            });
        }

        const rasterized = pages.bytes.length < smallest.length;
        if (rasterized) smallest = pages.bytes;
        const missed = `Could not reach ${FileHelpers.formatFileSize(targetBytes)}. `;
        if (smallest.length >= original.byteLength) {
            const result = await keepOriginal(original, missed + 'This file could not be made any smaller, so it was left unchanged.');
            return { ...result, achieved: false };
        }
        return finish(smallest, {
            achieved: false,
            rasterized,
            note: missed + `The smallest possible is ${FileHelpers.formatFileSize(smallest.length)}` +
                (rasterized ? ', with every page turned into a picture. Text can no longer be selected or searched.'
                    : '. Text stays selectable.')
        });
    }

    /**
     * Find the best settings in a range whose output fits
     * @param {Function} produce async (settings, fraction of the search done) => bytes
     */
    async function findBestFit(range, targetBytes, produce) {
        const at = (key, t) => range[key][0] + (range[key][1] - range[key][0]) * t;
        const attempt = async (t, step) => {
            const settings = { dpi: at('dpi', t), quality: at('quality', t) };
            const bytes = await produce(settings, step / (SEARCH_STEPS + 1));
            return { settings, bytes, fits: bytes.length <= targetBytes };
        };

        let best = await attempt(0, 0);
        if (!best.fits) return best;
        let low = 0;
        let high = 1;
        for (let step = 1; step <= SEARCH_STEPS; step++) {
            // Starts with the best settings, as many files fit with those
            const t = step === 1 ? 1 : (low + high) / 2;
            const result = await attempt(t, step);
            if (result.fits) {
                best = result;
                low = t;
                if (t === 1) break;
            } else {
                high = t;
            }
        }
        return best;
    }

    function savePdf(pdf) {
        return pdf.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    }

    function pdfResult(original, bytes, details) {
        const originalSize = original.byteLength;
        const compressedSize = bytes.byteLength;
        return {
            pdfBlob: new Blob([bytes], { type: 'application/pdf' }),
            originalSize,
            compressedSize,
            reduction: (originalSize - compressedSize) / originalSize * 100,
            achieved: true,
            ...details
        };
    }

    /** The original file as the result (unless nobody can open it without a password) */
    async function keepOriginal(original, note) {
        const pdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: original.slice(0) }));
        const restricted = await pdf.getPermissions();
        pdf.destroy();
        if (restricted) note += ' It is still encrypted, with the restrictions set by its owner.';
        return pdfResult(original, original, { unchanged: true, note });
    }

    /**
     * Tell whether a PDF has a digital signature, which any change to the file makes invalid.
     * Every signature states the bytes it covers in a ByteRange, which is never compressed itself,
     * so files without one do not have to be parsed.
     * @param {File} pdfFile
     * @returns {Promise<boolean>}
     */
    async function isSigned(pdfFile) {
        const word = '/ByteRange';
        let found = false;
        for (let start = 0; start < pdfFile.size && !found; start += SCAN_CHUNK) {
            const chunk = await pdfFile.slice(start, start + SCAN_CHUNK + word.length).arrayBuffer();
            found = new TextDecoder('latin1').decode(chunk).includes(word);
        }
        if (!found) return false;
        const original = await FileHelpers.readAsArrayBuffer(pdfFile);
        return hasSignature(await PdfLoader.load(original, { notify: false, updateMetadata: false }));
    }

    /** Only signatures that are filled in count, not empty fields that wait for one */
    function hasSignature(pdf) {
        const { PDFName, PDFDict, PDFArray } = PDFLib;
        const get = (dict, key) => dict.lookup(PDFName.of(key));

        const permissions = get(pdf.catalog, 'Perms');
        if (permissions instanceof PDFDict &&
            ['DocMDP', 'UR3'].some(key => get(permissions, key) instanceof PDFDict)) return true;

        const form = get(pdf.catalog, 'AcroForm');
        const seen = new Set();
        const queue = [];
        // Type and value of a field also count for the fields below it
        const addAll = (fields, type, value) => {
            if (!(fields instanceof PDFArray)) return;
            for (let i = 0; i < fields.size(); i++) queue.push({ field: fields.lookup(i), type, value });
        };
        if (form instanceof PDFDict) addAll(get(form, 'Fields'));
        while (queue.length) {
            let { field, type, value } = queue.pop();
            if (!(field instanceof PDFDict) || seen.has(field)) continue;
            seen.add(field);
            type = get(field, 'FT') || type;
            value = get(field, 'V') || value;
            if (type === PDFName.of('Sig') && value instanceof PDFDict) return true;
            addAll(get(field, 'Kids'), type, value);
        }
        return false;
    }

    /**
     * Drop objects nothing refers to, and compress streams that are not
     */
    function compressStructure(pdf) {
        const { PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFRawStream, PDFInvalidObject } = PDFLib;
        const { context } = pdf;
        const objects = context.enumerateIndirectObjects();

        // An object that could not be parsed may refer to anything
        if (!objects.some(([, object]) => object instanceof PDFInvalidObject)) {
            const { Root, Info, Encrypt, ID } = context.trailerInfo;
            const used = new Set();
            const queue = [Root, Info, Encrypt, ID];
            while (queue.length) {
                const object = queue.pop();
                if (object instanceof PDFRef) {
                    if (used.has(object)) continue;
                    used.add(object);
                    queue.push(context.lookup(object));
                } else if (object instanceof PDFArray) {
                    object.asArray().forEach(item => queue.push(item));
                } else if (object instanceof PDFDict) {
                    object.values().forEach(value => queue.push(value));
                } else if (object instanceof PDFStream) {
                    queue.push(object.dict);
                }
            }
            objects.forEach(([ref]) => { if (!used.has(ref)) context.delete(ref); });
        }

        context.enumerateIndirectObjects().forEach(([ref, object]) => {
            if (!(object instanceof PDFRawStream)) return;
            const { dict, contents } = removeTextEncoding(context, ref, object);
            // XMP metadata is left readable for other programs
            if (dict.has(PDFName.of('Filter')) || dict.has(PDFName.of('F')) ||
                dict.get(PDFName.of('Type')) === PDFName.of('Metadata')) return;
            const packed = context.flateStream(contents).contents;
            if (packed.length >= contents.length) return;
            dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
            dict.delete(PDFName.of('DecodeParms'));
            context.assign(ref, PDFRawStream.of(dict, packed));
        });
    }

    /** Some programs store data as text (ASCII85), which only makes it 25% larger */
    function removeTextEncoding(context, ref, stream) {
        const { PDFName, PDFArray, PDFRawStream } = PDFLib;
        const { dict, contents } = stream;
        const filters = dict.get(PDFName.of('Filter'));
        const first = filters instanceof PDFArray ? filters.get(0) : null;
        if (first !== PDFName.of('ASCII85Decode') || dict.has(PDFName.of('DecodeParms')) || dict.has(PDFName.of('F'))) return stream;

        const packed = PDFRawStream.of(context.obj({ Filter: 'ASCII85Decode' }), contents);
        const plainDict = dict.clone(context);
        const others = filters.asArray().slice(1);
        if (others.length) plainDict.set(PDFName.of('Filter'), context.obj(others));
        else plainDict.delete(PDFName.of('Filter'));
        const plain = PDFRawStream.of(plainDict, PDFLib.decodePDFRawStream(packed).decode());
        context.assign(ref, plain);
        return plain;
    }

    /**
     * Find the images that can be recompressed without damage: 8 bit RGB or gray, JPEG or Flate.
     * Masks, CMYK, JPEG 2000, fax, palette and other special images are left alone.
     */
    function findImages(pdf) {
        const { PDFName, PDFRawStream } = PDFLib;
        const { context } = pdf;
        const images = context.enumerateIndirectObjects().filter(([, object]) =>
            object instanceof PDFRawStream && context.lookup(object.dict.get(PDFName.of('Subtype'))) === PDFName.of('Image'));
        const masks = new Set();
        images.forEach(([, { dict }]) => ['SMask', 'Mask'].forEach(key => masks.add(dict.get(PDFName.of(key)))));
        return images.filter(([ref, stream]) => !masks.has(ref) && describeImage(context, stream)).map(([ref]) => ref);
    }

    /** Returns { width, height, components, filter, parms }, or null if the image has to be left alone */
    function describeImage(context, { dict, contents }) {
        const { PDFName, PDFArray, PDFDict, PDFNumber, PDFBool, PDFStream } = PDFLib;
        const get = (key, source = dict) => context.lookup(source.get(PDFName.of(key)));
        const number = (key, source = dict) => {
            const value = get(key, source);
            return value instanceof PDFNumber ? value.asNumber() : null;
        };
        const single = value => value instanceof PDFArray && value.size() === 1 ? context.lookup(value.get(0)) : value;

        if (get('ImageMask') === PDFBool.True || number('BitsPerComponent') !== 8 || dict.has(PDFName.of('F'))) return null;
        if (get('Mask') instanceof PDFArray) return null; // colour key: needs the exact colours
        const softMask = get('SMask');
        if (softMask instanceof PDFStream && softMask.dict.has(PDFName.of('Matte'))) return null;

        // A gray profile would not fit the RGB image that a canvas gives, an RGB one stays as it is
        let space = single(get('ColorSpace'));
        let components = { '/DeviceRGB': 3, '/DeviceGray': 1 }[String(space)];
        if (space instanceof PDFArray && context.lookup(space.get(0)) === PDFName.of('ICCBased')) {
            const profile = context.lookup(space.get(1));
            if (profile instanceof PDFStream && number('N', profile.dict) === 3) components = 3;
        }
        if (!components) return null;

        const decode = get('Decode');
        if (decode && !(decode instanceof PDFArray && decode.asArray().every((value, i) =>
            String(context.lookup(value)) === String(i % 2)))) return null;

        const image = { width: number('Width'), height: number('Height'), components, contents, dict };
        const filter = single(get('Filter'));
        const parms = single(get('DecodeParms'));
        if (filter === PDFName.of('DCTDecode')) {
            const jpeg = readJpeg(contents);
            if (parms instanceof PDFDict || !jpeg || jpeg.precision !== 8 || jpeg.components !== components ||
                jpeg.width !== image.width || jpeg.height !== image.height) return null;
            return { ...image, jpeg: jpeg.bytes };
        }
        if (filter !== PDFName.of('FlateDecode') || !image.width || !image.height) return null;
        const predictor = parms instanceof PDFDict ? number('Predictor', parms) || 1 : 1;
        if (predictor > 1) {
            if (predictor < 10 || number('Colors', parms) !== components && !(components === 1 && number('Colors', parms) === null) ||
                number('Columns', parms) !== image.width || ![null, 8].includes(number('BitsPerComponent', parms))) return null;
        }
        return { ...image, predictor };
    }

    /**
     * Read a JPEG's header. The returned bytes are without EXIF and colour profile: PDF viewers
     * ignore those, but the browser would rotate the image or change its colours.
     */
    function readJpeg(bytes) {
        if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return null;
        const parts = [bytes.subarray(0, 2)];
        let info = null;
        let pos = 2;
        while (pos + 4 <= bytes.length) {
            if (bytes[pos] !== 0xFF) return null;
            const marker = bytes[pos + 1];
            if (marker === 0xFF) { pos++; continue; }
            if (marker === 0xDA) break;
            const end = pos + 2 + (bytes[pos + 2] << 8 | bytes[pos + 3]);
            if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
                info = {
                    precision: bytes[pos + 4],
                    height: bytes[pos + 5] << 8 | bytes[pos + 6],
                    width: bytes[pos + 7] << 8 | bytes[pos + 8],
                    components: bytes[pos + 9]
                };
            }
            if (marker !== 0xE1 && marker !== 0xE2) parts.push(bytes.subarray(pos, end));
            pos = end;
        }
        if (!info) return null;
        parts.push(bytes.subarray(pos));
        return { ...info, bytes: new Blob(parts, { type: 'image/jpeg' }) };
    }

    /**
     * Recompress images as JPEG, shrinking those with more pixels than the page can show
     * @returns {Promise<Map>} ref -> new stream, only for images that got smaller
     */
    async function recompressImages(pdf, refs, { dpi, quality }, onProgress) {
        const { PDFName, PDFRawStream } = PDFLib;
        const { context } = pdf;
        const longestPage = Math.max(...pdf.getPages().map(page => Math.max(page.getWidth(), page.getHeight())));
        const maxSide = longestPage / 72 * dpi;
        const results = new Map();

        for (let i = 0; i < refs.length; i++) {
            onProgress(i / refs.length * 100, `Compressing image ${i + 1}/${refs.length}`);
            const image = describeImage(context, context.lookup(refs[i]));
            let bitmap = null;
            try {
                bitmap = await createImageBitmap(image.jpeg || decodeFlateImage(image));
                if (bitmap.width !== image.width || bitmap.height !== image.height) continue;
                const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
                const canvas = drawScaled(bitmap, image.width, image.height, scale);
                const blob = await FileHelpers.canvasToBlob(canvas, 'image/jpeg', quality / 100);
                // Not worth losing quality for a few bytes
                if (!blob || blob.size > image.contents.length * 0.95) continue;

                const dict = image.dict.clone(context);
                dict.set(PDFName.of('Width'), context.obj(canvas.width));
                dict.set(PDFName.of('Height'), context.obj(canvas.height));
                dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
                dict.delete(PDFName.of('DecodeParms'));
                if (image.components === 1) {
                    dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
                    dict.delete(PDFName.of('Decode'));
                }
                results.set(refs[i], PDFRawStream.of(dict, new Uint8Array(await blob.arrayBuffer())));
            } catch (error) {
                console.warn('Image left as it is:', error);
            } finally {
                if (bitmap) bitmap.close();
            }
        }
        return results;
    }

    function drawScaled(source, width, height, scale) {
        const fit = Math.min(scale, Math.sqrt(MAX_CANVAS_AREA / (width * height)));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * fit));
        canvas.height = Math.max(1, Math.round(height * fit));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    function decodeFlateImage({ width, height, components, predictor, dict, contents }) {
        let bytes = PDFLib.decodePDFRawStream(PDFLib.PDFRawStream.of(dict, contents)).decode();
        const rowLength = width * components;
        if (predictor > 1) bytes = undoPngPredictor(bytes, rowLength, height, components);
        if (bytes.length < rowLength * height) throw new Error('Image data is incomplete');

        const pixels = new Uint8ClampedArray(width * height * 4);
        for (let from = 0, to = 0; to < pixels.length; from += components, to += 4) {
            pixels[to] = bytes[from];
            pixels[to + 1] = bytes[components === 3 ? from + 1 : from];
            pixels[to + 2] = bytes[components === 3 ? from + 2 : from];
            pixels[to + 3] = 255;
        }
        return new ImageData(pixels, width, height);
    }

    /** pdf-lib does not do this. Each row starts with a byte telling how it was filtered. */
    function undoPngPredictor(bytes, rowLength, height, pixelLength) {
        if (bytes.length < (rowLength + 1) * height) throw new Error('Image data is incomplete');
        const out = new Uint8Array(rowLength * height);
        for (let y = 0; y < height; y++) {
            const from = y * (rowLength + 1);
            const to = y * rowLength;
            const type = bytes[from];
            for (let x = 0; x < rowLength; x++) {
                const left = x >= pixelLength ? out[to + x - pixelLength] : 0;
                const up = y ? out[to + x - rowLength] : 0;
                let predicted = 0;
                if (type === 1) predicted = left;
                else if (type === 2) predicted = up;
                else if (type === 3) predicted = (left + up) >> 1;
                else if (type === 4) {
                    const upLeft = y && x >= pixelLength ? out[to + x - rowLength - pixelLength] : 0;
                    const a = Math.abs(up - upLeft);
                    const b = Math.abs(left - upLeft);
                    const c = Math.abs(left + up - 2 * upLeft);
                    predicted = a <= b && a <= c ? left : b <= c ? up : upLeft;
                }
                out[to + x] = bytes[from + 1 + x] + predicted;
            }
        }
        return out;
    }

    /**
     * Last resort: replace the content of each page with a picture of it.
     * Links, form fields, bookmarks and page sizes are kept.
     */
    async function rasterizeToFit(original, targetBytes, onProgress) {
        const { PDFName } = PDFLib;
        const pictures = await renderPages(original, onProgress);
        return findBestFit(PAGE_RANGE, targetBytes, async ({ dpi, quality }, step) => {
            const pdf = await PdfLoader.load(original, { notify: false, updateMetadata: false });
            const pages = pdf.getPages();
            for (let i = 0; i < pages.length; i++) {
                onProgress(75 + (step + i / pages.length / (SEARCH_STEPS + 1)) * 25, `Compressing page ${i + 1}/${pages.length}`);
                const bitmap = await createImageBitmap(pictures[i].blob);
                const canvas = drawScaled(bitmap, bitmap.width, bitmap.height, dpi / PAGE_RANGE.dpi[1]);
                bitmap.close();
                const blob = await FileHelpers.canvasToBlob(canvas, 'image/jpeg', quality / 100);
                const image = pdf.context.register(pdf.context.stream(new Uint8Array(await blob.arrayBuffer()), {
                    Type: 'XObject', Subtype: 'Image', Width: canvas.width, Height: canvas.height,
                    ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode'
                }));
                const [x0, y0, x1, y1] = pictures[i].view;
                const content = pdf.context.flateStream(`q ${x1 - x0} 0 0 ${y1 - y0} ${x0} ${y0} cm /Page Do Q`);
                const { node } = pages[i];
                node.set(PDFName.of('Contents'), pdf.context.register(content));
                node.set(PDFName.of('Resources'), pdf.context.obj({ XObject: { Page: image } }));
                ['StructParents', 'Thumb', 'PieceInfo'].forEach(key => node.delete(PDFName.of(key)));
                // Inherited resources are no longer used
                for (let parent = node.Parent(); parent; parent = parent.Parent()) parent.delete(PDFName.of('Resources'));
            }
            // These describe the text that is gone
            pdf.catalog.delete(PDFName.of('StructTreeRoot'));
            pdf.catalog.delete(PDFName.of('MarkInfo'));
            compressStructure(pdf);
            return savePdf(pdf);
        });
    }

    /** Draw each page once, at the best resolution. Annotations are left out, as they stay in the PDF. */
    async function renderPages(original, onProgress) {
        const source = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: original.slice(0) }));
        const pictures = [];
        try {
            for (let i = 1; i <= source.numPages; i++) {
                onProgress(50 + (i - 1) / source.numPages * 25, `Converting page ${i}/${source.numPages}`);
                const page = await source.getPage(i);
                const size = page.getViewport({ scale: 1, rotation: 0 });
                const scale = Math.min(PAGE_RANGE.dpi[1] / 72, Math.sqrt(MAX_CANVAS_AREA / (size.width * size.height)));
                const viewport = page.getViewport({ scale, rotation: 0 });
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(viewport.width));
                canvas.height = Math.max(1, Math.round(viewport.height));
                // JPEG has no transparency
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({
                    canvasContext: ctx,
                    viewport,
                    annotationMode: pdfjsLib.AnnotationMode.DISABLE
                }).promise;
                page.cleanup();
                pictures.push({ view: page.view, blob: await FileHelpers.canvasToBlob(canvas, 'image/jpeg', 0.95) });
            }
        } finally {
            source.destroy();
        }
        return pictures;
    }

    /**
     * Compress an image by quality
     */
    async function compressImage(file, options = {}) {
        const { quality = 80, maxWidth = null, maxHeight = null } = options;
        const source = await openImage(file, maxWidth, maxHeight);
        const canvas = drawScaled(source.img, source.width, source.height, 1);
        const candidates = [await encodeImage(canvas, source.lossyType, quality)];
        if (source.type === 'image/png') candidates.push(await encodeImage(canvas, 'image/png'));
        const blob = candidates.reduce((a, b) => b.size < a.size ? b : a);

        if (blob.size >= file.size && !source.resized) {
            return imageResult(file, file, source.img, {
                note: 'This image could not be made any smaller at this quality, so it was left unchanged.'
            });
        }
        return imageResult(file, blob, canvas, { note: describeChanges(source, canvas, blob) });
    }

    /**
     * Compress an image to a target size: the best quality that fits, with fewer pixels
     * only when the quality would get poor otherwise
     */
    async function compressToTargetSize(file, targetSizeKB, options = {}) {
        const { maxWidth = null, maxHeight = null } = options;
        const targetBytes = targetSizeKB * 1024;
        const source = await openImage(file, maxWidth, maxHeight);

        if (file.size <= targetBytes && !source.resized) {
            return imageResult(file, file, source.img, {
                achieved: true, note: 'This image is already under the target size, so it was left unchanged.'
            });
        }
        const finish = (canvas, blob) => {
            const achieved = blob.size <= targetBytes;
            const missed = achieved ? '' : `Could not reach ${FileHelpers.formatFileSize(targetBytes)}. ` +
                `The smallest possible is ${FileHelpers.formatFileSize(blob.size)}. `;
            return imageResult(file, blob, canvas, { achieved, note: missed + describeChanges(source, canvas, blob) });
        };

        let canvas = drawScaled(source.img, source.width, source.height, 1);
        if (source.type === 'image/png') {
            const lossless = await encodeImage(canvas, 'image/png');
            if (lossless.size <= targetBytes) return finish(canvas, lossless);
        }

        const POOR_QUALITY = 40;
        const MIN_SIDE = 100;
        let scale = 1;
        let blob = await encodeImage(canvas, source.lossyType, POOR_QUALITY);
        while (blob.size > targetBytes && Math.max(canvas.width, canvas.height) > MIN_SIDE) {
            scale = Math.max(scale * 0.85, MIN_SIDE / Math.max(source.width, source.height));
            canvas = drawScaled(source.img, source.width, source.height, scale);
            blob = await encodeImage(canvas, source.lossyType, POOR_QUALITY);
        }

        const fits = blob.size <= targetBytes;
        let low = fits ? POOR_QUALITY + 1 : 10;
        let high = fits ? 95 : POOR_QUALITY - 1;
        while (low <= high) {
            const quality = Math.round((low + high) / 2);
            const attempt = await encodeImage(canvas, source.lossyType, quality);
            if (attempt.size <= targetBytes) {
                blob = attempt;
                low = quality + 1;
            } else {
                if (attempt.size < blob.size) blob = attempt;
                high = quality - 1;
            }
        }
        if (blob.size >= file.size && !source.resized) {
            return imageResult(file, file, source.img, {
                achieved: false,
                note: `Could not reach ${FileHelpers.formatFileSize(targetBytes)}. This image could not be made any smaller, so it was left unchanged.`
            });
        }
        return finish(canvas, blob);
    }

    /**
     * Load an image, and pick the format to save it in. JPG and WebP stay what they are. Other formats
     * have no quality setting, so they become JPG, or WebP if they have transparency.
     */
    async function openImage(file, maxWidth, maxHeight) {
        const img = await FileHelpers.loadImage(file);
        const scale = Math.min(1, (maxWidth || Infinity) / img.width, (maxHeight || Infinity) / img.height);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const type = (file.type || 'image/' + FileHelpers.getFileExtension(file.name))
            .replace(/\/jpg$/, '/jpeg').replace(/\/svg$/, '/svg+xml');
        let lossyType = 'image/jpeg';
        if (type === 'image/webp' || (type !== 'image/jpeg' && hasTransparency(img))) lossyType = 'image/webp';
        return { img, width, height, resized: scale < 1, type, lossyType };
    }

    function hasTransparency(img) {
        const canvas = drawScaled(img, img.width, img.height, 1);
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] < 255) return true;
        }
        return false;
    }

    /** Encode a canvas. A browser that can't write the type (WebP in Safari) gives a PNG instead. */
    async function encodeImage(canvas, type, quality = 100) {
        const blob = await FileHelpers.canvasToBlob(canvas, type, quality / 100);
        if (!blob) throw new Error('The browser could not save this image');
        return blob;
    }

    function formatName(type) {
        return { 'image/jpeg': 'JPG', 'image/svg+xml': 'SVG' }[type] || type.replace('image/', '').toUpperCase();
    }

    function describeChanges(source, canvas, blob) {
        const changes = [];
        if (blob.type !== source.type) {
            changes.push(`Saved as ${formatName(blob.type)} instead of ${formatName(source.type)}, which makes it smaller.`);
        }
        if (canvas.width !== source.img.width || canvas.height !== source.img.height) {
            changes.push(`Resized from ${source.img.width} x ${source.img.height} to ${canvas.width} x ${canvas.height} pixels.`);
        }
        return changes.join(' ');
    }

    function imageResult(file, blob, picture, details) {
        const unchanged = blob === file;
        const extension = unchanged ? FileHelpers.getFileExtension(file.name) : formatName(blob.type).toLowerCase();
        const name = `${FileHelpers.getFileNameWithoutExtension(file.name)}_compressed.${extension}`;
        return {
            file: new File([blob], name, { type: blob.type }),
            blob,
            unchanged,
            originalSize: file.size,
            compressedSize: blob.size,
            reduction: (file.size - blob.size) / file.size * 100,
            width: picture.width,
            height: picture.height,
            ...details
        };
    }

    async function batchCompressImages(files, options = {}) {
        const results = [];
        const total = files.length;
        for (let i = 0; i < total; i++) {
            const result = await compressImage(files[i], options);
            results.push(result);
            const progress = (i + 1) / total * 100;
            if (typeof window.showProgress === 'function') {
                window.showProgress(true, progress, `Compressing image ${i + 1}/${total}`);
            }
        }
        if (typeof window.showProgress === 'function') window.showProgress(false);
        return results;
    }

    return {
        compressPDF,
        compressImage,
        compressToTargetSize,
        batchCompressImages,
        isSigned
    };
})();

window.CompressEngine = CompressEngine;
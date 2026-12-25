/**
 * iZeroPDF - N-Up Multi-Page Imposition Engine
 * 100% Client-Side PDF Booklet & Grid Imposition via pdf-lib
 */

const NupEngine = (function() {
    'use strict';

    // Standard paper sizes in points (72 DPI)
    const PAGE_SIZES = {
        'A4': { width: 595.28, height: 841.89 },
        'Letter': { width: 612.0, height: 792.0 },
        'Legal': { width: 612.0, height: 1008.0 }
    };

    // Annotation flags of things a viewer does not show: Invisible, Hidden, NoView
    const NOT_SHOWN = 1 | 2 | 32;

    const name = key => PDFLib.PDFName.of(key);

    /** Reads a rectangle or matrix, or returns null if it is not made of the expected numbers */
    function readNumbers(context, object, count) {
        const array = context.lookup(object);
        if (!(array instanceof PDFLib.PDFArray) || array.size() !== count) return null;
        const values = array.asArray().map(item => context.lookup(item));
        return values.every(value => value instanceof PDFLib.PDFNumber) ? values.map(value => value.asNumber()) : null;
    }

    /** Reads a rectangle as [left, bottom, right, top], or returns null if it is missing or empty */
    function readBox(context, object) {
        const box = readNumbers(context, object, 4);
        if (!box) return null;
        const [x1, y1, x2, y2] = box;
        return x1 === x2 || y1 === y2 ? null :
            [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
    }

    /** The area of a page that viewers show: its CropBox, limited to its MediaBox */
    function getVisibleBox(page) {
        const read = key => readBox(page.doc.context, page.node.getInheritableAttribute(name(key)));
        const media = read('MediaBox') || [0, 0, 612, 792];
        const crop = read('CropBox') || media;
        const box = [Math.max(media[0], crop[0]), Math.max(media[1], crop[1]),
            Math.min(media[2], crop[2]), Math.min(media[3], crop[3])];
        return box[0] < box[2] && box[1] < box[3] ? box : media;
    }

    /** Returns the upright size of a page, and the matrix that turns its visible box upright at 0,0 */
    function getUprightView(page) {
        const box = getVisibleBox(page);
        const [left, bottom, right, top] = box;
        const rotate = page.doc.context.lookup(page.node.getInheritableAttribute(name('Rotate')));
        const angle = rotate instanceof PDFLib.PDFNumber ? ((rotate.asNumber() % 360) + 360) % 360 : 0;
        const matrix = {
            90: [0, -1, 1, 0, -bottom, right],
            180: [-1, 0, 0, -1, right, top],
            270: [0, 1, -1, 0, top, -left]
        }[angle] || [1, 0, 0, 1, -left, -bottom];
        const sideways = angle === 90 || angle === 270;
        return {
            box,
            matrix,
            width: sideways ? top - bottom : right - left,
            height: sideways ? right - left : top - bottom
        };
    }

    /**
     * Counts the "restore state" operators of a page that have no matching "save". Alone on a page
     * they do nothing, but on a sheet some viewers let them undo the placement of the pages.
     */
    function countUnmatchedRestores(content) {
        let depth = 0;
        let lowest = 0;
        const operators = /(?:^|[\s\])>}])([qQ])(?=[\s[(<{/%]|$)/g;
        for (const [, operator] of new TextDecoder('latin1').decode(content).matchAll(operators)) {
            depth += operator === 'q' ? 1 : -1;
            lowest = Math.min(lowest, depth);
        }
        return -lowest;
    }

    /** Joins the parts of a split content stream, which only work as one, with line breaks */
    function joinContent(streams) {
        const parts = streams.map(stream => PDFLib.decodePDFRawStream(stream).decode());
        const joined = new Uint8Array(parts.reduce((total, part) => total + part.length + 1, 0));
        let offset = 0;
        parts.forEach(part => {
            joined.set(part, offset);
            offset += part.length;
            joined[offset++] = 10;
        });
        return joined;
    }

    /** Turns the content of a page into a form XObject. Returns null for a blank page. */
    function embedContent(page, box, copier, outDoc) {
        const { PDFArray, PDFRawStream } = PDFLib;
        const source = page.doc.context;
        const contents = page.node.Contents();
        const streams = (contents instanceof PDFArray ? contents.asArray() : [contents])
            .map(item => source.lookup(item))
            .filter(item => item instanceof PDFRawStream);
        if (streams.length === 0) return null;

        const resources = page.node.getInheritableAttribute(name('Resources'));
        const dict = {
            Type: 'XObject',
            Subtype: 'Form',
            BBox: box,
            Resources: resources ? copier.copy(resources) : {}
        };

        let content = null;
        try {
            content = joinContent(streams);
        } catch (e) {
            if (streams.length > 1) throw e;
        }
        const unmatched = content ? countUnmatchedRestores(content) : 0;
        if (streams.length === 1 && !unmatched) {
            // Kept as stored, whatever its compression
            ['Filter', 'DecodeParms'].forEach(key => {
                const value = streams[0].dict.get(name(key));
                if (value) dict[key] = copier.copy(value);
            });
            return outDoc.context.register(PDFRawStream.of(outDoc.context.obj(dict), streams[0].contents));
        }

        const saves = new TextEncoder().encode('q '.repeat(unmatched));
        const balanced = new Uint8Array(saves.length + content.length);
        balanced.set(saves);
        balanced.set(content, saves.length);
        return outDoc.context.register(outDoc.context.flateStream(balanced, dict));
    }

    /** Draws the form values that are stored without a picture of their own, so they can be placed */
    async function drawMissingFieldValues(doc) {
        if (!doc.catalog.has(name('AcroForm'))) return;
        try {
            const hasLooks = widget => {
                const looks = widget.dict.lookup(name('AP'));
                return looks instanceof PDFLib.PDFDict && looks.has(name('N'));
            };
            const form = doc.getForm();
            const font = form.getDefaultFont();
            form.getFields().forEach(field => {
                if (field instanceof PDFLib.PDFButton || field instanceof PDFLib.PDFSignature) return;
                try {
                    if (!field.acroField.getWidgets().every(hasLooks)) field.defaultUpdateAppearances(font);
                } catch (e) {
                    console.warn('Could not draw form field:', e.message);
                }
            });
            await doc.flush();
        } catch (e) {
            console.warn('Could not read form:', e.message);
        }
    }

    /**
     * Turns the appearances of a page's annotations and form fields into form XObjects.
     * @returns {Array<{ref, matrix}>} matrix places the appearance on the page
     */
    function embedAnnotations(page, copier, lost) {
        const { PDFArray, PDFDict, PDFNumber, PDFStream } = PDFLib;
        const source = page.doc.context;
        const annots = source.lookup(page.node.get(name('Annots')));
        const placed = [];

        (annots instanceof PDFArray ? annots.asArray() : []).forEach(item => {
            const annot = source.lookup(item);
            if (!(annot instanceof PDFDict)) return;
            const get = key => annot.lookup(name(key));
            const subtype = get('Subtype');
            const flags = get('F');
            const rect = readBox(source, annot.get(name('Rect')));
            if (!rect || subtype === name('Popup')) return;
            if (flags instanceof PDFNumber && flags.asNumber() & NOT_SHOWN) return;
            if (subtype === name('Link')) lost.links++;

            const looks = get('AP');
            const normal = looks instanceof PDFDict ? looks.lookup(name('N')) : undefined;
            if (!normal) {
                if (subtype !== name('Link')) lost.annotations++;
                return;
            }
            // Check boxes and radio buttons have one appearance per state
            const ref = normal instanceof PDFDict ? normal.get(get('AS') || name('Off')) : looks.get(name('N'));
            const stream = source.lookup(ref);
            if (!(stream instanceof PDFStream)) return;

            stream.dict.set(name('Type'), name('XObject'));
            stream.dict.set(name('Subtype'), name('Form'));
            const layer = annot.get(name('OC'));
            if (layer && !stream.dict.has(name('OC'))) stream.dict.set(name('OC'), layer);

            // The box around the transformed appearance is fitted into the annotation's rectangle
            const [x1, y1, x2, y2] = readBox(source, stream.dict.get(name('BBox'))) || [0, 0, 1, 1];
            const [a, b, c, d, e, f] = readNumbers(source, stream.dict.get(name('Matrix')), 6) || [1, 0, 0, 1, 0, 0];
            const corners = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]];
            const xs = corners.map(([x, y]) => a * x + c * y + e);
            const ys = corners.map(([x, y]) => b * x + d * y + f);
            const left = Math.min(...xs);
            const bottom = Math.min(...ys);
            const scaleX = (rect[2] - rect[0]) / (Math.max(...xs) - left);
            const scaleY = (rect[3] - rect[1]) / (Math.max(...ys) - bottom);
            if (!isFinite(scaleX) || !isFinite(scaleY)) return;
            placed.push({
                ref: copier.copy(ref),
                matrix: [scaleX, 0, 0, scaleY, rect[0] - left * scaleX, rect[1] - bottom * scaleY]
            });
        });
        return placed;
    }

    /**
     * Creates an N-Up imposed PDF document.
     * @param {File|ArrayBuffer} file - Source PDF file
     * @param {Object} options
     *   - nup: 2 | 4 | 6 | 8 (number of pages per sheet)
     *   - paperSize: 'A4' | 'Letter' | 'Legal'
     *   - orientation: 'portrait' | 'landscape'
     *   - drawBorders: boolean (draw thin outline around each sub-page)
     *   - margin: number in points (outer padding, default 20)
     *   - spacing: number in points (gutter between pages, default 10)
     *   - onProgress: callback(current, total, status)
     *   - onLost: callback({ annotations, links }), the number of comments or fields that
     *     could not be drawn, and of links that are no longer clickable
     * @returns {Promise<Uint8Array>}
     */
    async function imposePdf(file, options = {}) {
        const nup = parseInt(options.nup, 10) || 2;
        const paperSizeName = options.paperSize || 'A4';
        const orientation = options.orientation || (nup === 2 || nup === 6 ? 'landscape' : 'portrait');
        const drawBorders = !!options.drawBorders;
        const margin = typeof options.margin === 'number' ? options.margin : 20;
        const spacing = typeof options.spacing === 'number' ? options.spacing : 12;
        const onProgress = options.onProgress || function() {};
        const onLost = options.onLost || function() {};

        const arrayBuffer = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
        const srcDoc = await PdfLoader.load(arrayBuffer);
        const totalSrcPages = srcDoc.getPageCount();

        if (totalSrcPages === 0) {
            throw new Error('Source document has no pages.');
        }

        // Determine base sheet dimensions
        const baseSize = PAGE_SIZES[paperSizeName] || PAGE_SIZES.A4;
        let sheetWidth = baseSize.width;
        let sheetHeight = baseSize.height;

        if (orientation === 'landscape' && sheetWidth < sheetHeight) {
            sheetWidth = baseSize.height;
            sheetHeight = baseSize.width;
        } else if (orientation === 'portrait' && sheetWidth > sheetHeight) {
            sheetWidth = baseSize.height;
            sheetHeight = baseSize.width;
        }

        // Grid layout calculation: rows and cols
        let cols = 1;
        let rows = 1;

        if (nup === 2) {
            if (orientation === 'landscape') { cols = 2; rows = 1; }
            else { cols = 1; rows = 2; }
        } else if (nup === 4) {
            cols = 2; rows = 2;
        } else if (nup === 6) {
            if (orientation === 'landscape') { cols = 3; rows = 2; }
            else { cols = 2; rows = 3; }
        } else if (nup === 8) {
            if (orientation === 'landscape') { cols = 4; rows = 2; }
            else { cols = 2; rows = 4; }
        }

        // Available area for cells
        const usableWidth = sheetWidth - (margin * 2) - ((cols - 1) * spacing);
        const usableHeight = sheetHeight - (margin * 2) - ((rows - 1) * spacing);
        const cellWidth = usableWidth / cols;
        const cellHeight = usableHeight / rows;

        const outDoc = await PDFLib.PDFDocument.create();

        await drawMissingFieldValues(srcDoc);
        const srcPages = srcDoc.getPages();
        const lost = { annotations: 0, links: 0 };

        // One copier for everything, so that fonts and images shared by pages are copied once
        const copier = PDFLib.PDFObjectCopier.for(srcDoc.context, outDoc.context);
        // Layer settings, without which hidden layers would show
        const layers = srcDoc.catalog.get(name('OCProperties'));
        if (layers) outDoc.catalog.set(name('OCProperties'), copier.copy(layers));

        const totalSheets = Math.ceil(totalSrcPages / nup);

        for (let sheetIndex = 0; sheetIndex < totalSheets; sheetIndex++) {
            onProgress(sheetIndex + 1, totalSheets, `Imposing sheet ${sheetIndex + 1} of ${totalSheets}...`);
            const sheet = outDoc.addPage([sheetWidth, sheetHeight]);

            for (let slot = 0; slot < nup; slot++) {
                const srcPageIndex = (sheetIndex * nup) + slot;
                if (srcPageIndex >= totalSrcPages) break;

                const srcPage = srcPages[srcPageIndex];
                const view = getUprightView(srcPage);
                const origW = view.width;
                const origH = view.height;

                // Scale to fit inside cell maintaining aspect ratio
                const scaleW = cellWidth / origW;
                const scaleH = cellHeight / origH;
                const scale = Math.min(scaleW, scaleH);

                const finalW = origW * scale;
                const finalH = origH * scale;

                // Grid coordinates (slot 0 at top-left)
                const col = slot % cols;
                const row = Math.floor(slot / cols);

                // PDF Y is 0 at bottom
                const cellX = margin + (col * (cellWidth + spacing));
                const cellY = sheetHeight - margin - ((row + 1) * cellHeight) - (row * spacing);

                // Center page inside its cell
                const posX = cellX + ((cellWidth - finalW) / 2);
                const posY = cellY + ((cellHeight - finalH) / 2);

                const [a, b, c, d, e, f] = view.matrix;
                const [left, bottom, right, top] = view.box;
                const content = embedContent(srcPage, view.box, copier, outDoc);
                const drawForm = ref => PDFLib.drawObject(sheet.node.newXObject('Page', ref));
                sheet.pushOperators(
                    PDFLib.pushGraphicsState(),
                    PDFLib.concatTransformationMatrix(a * scale, b * scale, c * scale, d * scale,
                        e * scale + posX, f * scale + posY),
                    PDFLib.rectangle(left, bottom, right - left, top - bottom),
                    PDFLib.clip(),
                    PDFLib.endPath(),
                    ...(content ? [drawForm(content)] : []),
                    ...embedAnnotations(srcPage, copier, lost).flatMap(annotation => [
                        PDFLib.pushGraphicsState(),
                        PDFLib.concatTransformationMatrix(...annotation.matrix),
                        drawForm(annotation.ref),
                        PDFLib.popGraphicsState()
                    ]),
                    PDFLib.popGraphicsState()
                );

                if (drawBorders) {
                    sheet.drawRectangle({
                        x: posX,
                        y: posY,
                        width: finalW,
                        height: finalH,
                        borderColor: PDFLib.rgb(0.7, 0.7, 0.7),
                        borderWidth: 0.5
                    });
                }
            }
        }

        onProgress(totalSheets, totalSheets, 'Saving imposed document...');
        const bytes = await outDoc.save();
        onLost(lost);
        return bytes;
    }

    return {
        imposePdf,
        PAGE_SIZES
    };
})();

if (typeof window !== 'undefined') {
    window.NupEngine = NupEngine;
}

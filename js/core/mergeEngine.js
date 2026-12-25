/**
 * MergeEngine - PDF merging functionality using pdf-lib
 */

const MergeEngine = (function() {
    'use strict';

    const NUMBER_SIZE = 10;
    const NUMBER_MARGIN = 50;

    /**
     * Merge multiple PDFs
     */
    async function mergePDFs(pdfFiles, options = {}) {
        const {
            pageSize = null, // If null, use first PDF's size; 'original' keeps every page as it is
            orientation = null, // 'portrait', 'landscape', or null
            addPageNumbers = false,
            pageNumberPosition = 'bottom-center',
            pageNumberFormat = 'Page {page} of {total}'
        } = options;

        const { PDFDocument, StandardFonts } = window.PDFLib;
        const mergedPdf = await PDFDocument.create();
        
        // If pageSize specified, calculate target dimensions
        let targetSize = null;
        if (pageSize && pageSize !== 'original') {
            // Convert page size to points (1 point = 1/72 inch)
            const sizes = {
                'a4': [595.28, 841.89],
                'letter': [612, 792],
                'legal': [612, 1008],
                'a3': [841.89, 1190.55],
                'a5': [419.53, 595.28]
            };
            targetSize = sizes[pageSize] || sizes['a4'];
        }

        let totalPages = 0;
        let pageCounter = 0;

        // First, count total pages and find the size of the first one
        for (const file of pdfFiles) {
            const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            const pdf = await PdfLoader.load(arrayBuffer, { fileName: file.name });
            totalPages += pdf.getPageCount();
            if (!pageSize && !targetSize) {
                const first = getPageView(pdf.getPage(0).node);
                targetSize = [first.width, first.height];
            }
        }

        const font = addPageNumbers ? await mergedPdf.embedFont(StandardFonts.Helvetica) : null;

        // Merge all PDFs
        for (let i = 0; i < pdfFiles.length; i++) {
            const file = pdfFiles[i];
            const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            const pdf = await PdfLoader.load(arrayBuffer, { fileName: file.name });
            if (targetSize) {
                fitPages(pdf, targetSize);
            }
            if (addPageNumbers) {
                pdf.getPages().forEach(({ node }) => isolateContent(node, getPageView(node).box));
            }
            const pages = copyAllPages(pdf, mergedPdf);
            
            for (const page of pages) {
                pageCounter++;
                mergedPdf.addPage(page);
                
                // Add page numbers if requested
                if (addPageNumbers) {
                    const text = pageNumberFormat
                        .replace('{page}', pageCounter)
                        .replace('{total}', totalPages);
                    drawPageNumber(page, text, font, pageNumberPosition);
                }
            }
            
            const progress = (i + 1) / pdfFiles.length * 100;
            window.showProgress(true, progress, `Merging PDF ${i + 1}/${pdfFiles.length}`);
        }

        window.showProgress(false);
        
        const pdfBytes = await mergedPdf.save();
        return pdfBytes;
    }

    /**
     * Copies all pages of a PDF. PDFDocument.copyPages would make links between
     * pages point to extra copies that are not part of the merged document.
     */
    function copyAllPages(pdf, mergedPdf) {
        const { PDFObjectCopier, PDFPage } = window.PDFLib;
        const copier = PDFObjectCopier.for(pdf.context, mergedPdf.context);
        const pages = pdf.getPages();
        const refs = pages.map(page => {
            const ref = mergedPdf.context.nextRef();
            copier.traversedObjects.set(page.ref, ref);
            return ref;
        });
        return pages.map((page, i) => {
            const node = copier.copy(page.node);
            mergedPdf.context.assign(refs[i], node);
            return PDFPage.of(node, refs[i], mergedPdf);
        });
    }

    /**
     * What a reader shows of a page: the visible box in page coordinates, the rotation,
     * and the size in points as displayed
     */
    function getPageView(node) {
        const { PDFName, PDFArray, PDFNumber } = window.PDFLib;
        const read = key => node.context.lookup(node.getInheritableAttribute(PDFName.of(key)));
        const readBox = key => {
            const array = read(key);
            if (!(array instanceof PDFArray) || array.size() !== 4) return null;
            const [x1, y1, x2, y2] = array.asArray().map(item => {
                const value = node.context.lookup(item);
                return value instanceof PDFNumber ? value.asNumber() : NaN;
            });
            return toBox(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
        };
        const toBox = (left, bottom, right, top) => right > left && top > bottom
            ? { x: left, y: bottom, width: right - left, height: top - bottom } : null;

        const media = readBox('MediaBox') || { x: 0, y: 0, width: 612, height: 792 };
        const crop = readBox('CropBox');
        const box = crop && toBox(
            Math.max(media.x, crop.x),
            Math.max(media.y, crop.y),
            Math.min(media.x + media.width, crop.x + crop.width),
            Math.min(media.y + media.height, crop.y + crop.height)
        ) || media;

        const rotate = read('Rotate');
        const angle = rotate instanceof PDFNumber ? rotate.asNumber() : 0;
        const rotation = angle % 90 === 0 ? ((angle % 360) + 360) % 360 : 0;
        const userUnit = node.context.lookup(node.get(PDFName.of('UserUnit')));
        const unit = userUnit instanceof PDFNumber && userUnit.asNumber() > 0 ? userUnit.asNumber() : 1;
        const size = [box.width * unit, box.height * unit];
        const [width, height] = rotation % 180 ? size.reverse() : size;
        return { box, rotation, unit, width, height };
    }

    /**
     * Scales every page to fit the target size, centred and without distortion.
     * Landscape pages get a landscape sheet. Pages that already have the size are not touched.
     */
    function fitPages(pdf, targetSize) {
        const { PDFName } = window.PDFLib;
        const [shortSide, longSide] = [...targetSize].sort((a, b) => a - b);
        const transforms = new Map(); // page ref -> { scale, x, y }

        for (const { node, ref } of pdf.getPages()) {
            if (transforms.has(ref)) continue;
            const { box, rotation, width, height } = getPageView(node);
            let sheet = targetSize;
            if (width !== height) sheet = width > height ? [longSide, shortSide] : [shortSide, longSide];
            if (Math.abs(width - sheet[0]) <= 1 && Math.abs(height - sheet[1]) <= 1) continue;

            // The page keeps its rotation, so its own coordinates may be turned
            const [sheetWidth, sheetHeight] = rotation % 180 ? [sheet[1], sheet[0]] : sheet;
            const scale = Math.min(sheetWidth / box.width, sheetHeight / box.height);
            const transform = {
                scale,
                x: (sheetWidth - box.width * scale) / 2 - box.x * scale,
                y: (sheetHeight - box.height * scale) / 2 - box.y * scale
            };
            isolateContent(node, box, transform);
            node.set(PDFName.of('MediaBox'), node.context.obj([0, 0, sheetWidth, sheetHeight]));
            node.set(PDFName.of('CropBox'), node.context.obj([0, 0, sheetWidth, sheetHeight]));
            ['BleedBox', 'TrimBox', 'ArtBox', 'UserUnit'].forEach(key => node.delete(PDFName.of(key)));
            transforms.set(ref, transform);
        }
        if (transforms.size > 0) transformAnnotations(pdf, transforms);
    }

    /**
     * Turns the page content into a form XObject. Graphics state it leaves behind cannot affect
     * what is drawn later, and patterns are scaled together with the rest of the content.
     */
    function isolateContent(node, box, { scale, x, y } = { scale: 1, x: 0, y: 0 }) {
        const { PDFName, PDFArray, PDFRawStream, decodePDFRawStream } = window.PDFLib;
        const { context } = node;
        const contents = node.Contents();
        const streams = (contents instanceof PDFArray ? contents.asArray() : [contents])
            .map(item => context.lookup(item))
            .filter(item => item instanceof PDFRawStream);
        if (streams.length === 0) return;

        const matrix = [scale, 0, 0, scale, x, y].map(value => value.toFixed(6)).join(' ');
        let form;
        try {
            // The parts are one program: an operator may start in one and end in the next
            const parts = streams.map(stream => decodePDFRawStream(stream).decode());
            const { missing, open } = countUnbalancedStates(parts);
            if (streams.length > 1 || missing || open) {
                const encoder = new TextEncoder();
                parts.unshift(encoder.encode('q '.repeat(missing)));
                parts.push(encoder.encode('Q '.repeat(open)));
                const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0));
                let offset = 0;
                for (const part of parts) {
                    joined.set(part, offset);
                    joined[offset + part.length] = 10;
                    offset += part.length + 1;
                }
                form = context.flateStream(joined);
            }
        } catch (err) {
            // Damaged data that a reader may still partly show: keep it as it is
            console.warn('Page content could not be decoded:', err);
            if (streams.length > 1) {
                node.set(PDFName.of('Contents'), context.obj([
                    context.register(context.stream(`q ${matrix} cm\n`)),
                    ...contents.asArray(),
                    context.register(context.stream('\nQ'))
                ]));
                return;
            }
        }
        if (!form) form = PDFRawStream.of(streams[0].dict.clone(), streams[0].contents);

        const entries = {
            Type: 'XObject',
            Subtype: 'Form',
            FormType: 1,
            BBox: [box.x, box.y, box.x + box.width, box.y + box.height],
            Resources: node.getInheritableAttribute(PDFName.of('Resources')) || {}
        };
        for (const key in entries) form.dict.set(PDFName.of(key), context.obj(entries[key]));
        node.set(PDFName.of('Resources'), context.obj({ XObject: { PageContent: context.register(form) } }));
        node.set(PDFName.of('Contents'), context.register(context.stream(`q ${matrix} cm /PageContent Do Q`)));
    }

    /**
     * Counts the "Q" operators without a "q" before them, and the "q" operators without a "Q" after.
     * PDF.js lets a surplus "Q" in a form XObject undo the state set outside of it.
     */
    function countUnbalancedStates(parts) {
        // An operator can also touch a delimiter: ]q or Q/Name
        const isEdge = (byte, delimiters) => byte === undefined || byte <= 32 || delimiters.includes(byte);
        const before = [41, 62, 93]; // ) > ]
        const after = [37, 40, 47, 60, 91]; // % ( / < [
        let missing = 0;
        let open = 0;
        for (const bytes of parts) {
            for (let i = 0; i < bytes.length; i++) {
                const isSave = bytes[i] === 113;
                if (!isSave && bytes[i] !== 81) continue;
                if (!isEdge(bytes[i - 1], before) || !isEdge(bytes[i + 1], after)) continue;
                if (isSave) open++;
                else if (open > 0) open--;
                else missing++;
            }
        }
        return { missing, open };
    }

    /**
     * Moves links, form fields and comments, and the places links jump to, along with the content
     */
    function transformAnnotations(pdf, transforms) {
        const { PDFName, PDFArray, PDFDict, PDFNumber } = window.PDFLib;
        const { context } = pdf;
        const name = key => PDFName.of(key);
        // map(value, index) for the numbers of an array that may be nested or indirect
        const mapNumbers = (array, map) => context.obj(array.asArray().map((item, i) => {
            const value = context.lookup(item);
            if (value instanceof PDFArray) return mapNumbers(value, map);
            return value instanceof PDFNumber ? map(value.asNumber(), i) : item;
        }));
        const done = new Set();
        const retargeted = new Set();

        for (const { node, ref } of pdf.getPages()) {
            const annots = context.lookup(node.get(name('Annots')));
            if (!(annots instanceof PDFArray)) continue;
            const transform = transforms.get(ref);

            for (const item of annots.asArray()) {
                const annot = context.lookup(item);
                if (!(annot instanceof PDFDict) || done.has(annot)) continue;
                done.add(annot);

                if (transform) {
                    const { scale, x, y } = transform;
                    for (const key of ['Rect', 'QuadPoints', 'Vertices', 'L', 'CL', 'InkList']) {
                        const points = context.lookup(annot.get(name(key)));
                        if (!(points instanceof PDFArray)) continue;
                        annot.set(name(key), mapNumbers(points, (value, i) => value * scale + (i % 2 ? y : x)));
                    }
                    const inset = context.lookup(annot.get(name('RD')));
                    if (inset instanceof PDFArray) annot.set(name('RD'), mapNumbers(inset, value => value * scale));
                }

                const action = context.lookup(annot.get(name('A')));
                const isGoTo = action instanceof PDFDict && action.get(name('S')) === name('GoTo');
                const [owner, key] = isGoTo ? [action, name('D')] : [annot, name('Dest')];
                const dest = context.lookup(owner.get(key));
                const target = dest instanceof PDFArray && transforms.get(dest.get(0));
                if (!target || retargeted.has(owner)) continue;
                retargeted.add(owner);

                // [page /XYZ left top zoom], [page /FitH top], [page /FitV left], [page /FitR left bottom right top]
                const axes = { XYZ: 'xy', FitH: 'y', FitBH: 'y', FitV: 'x', FitBV: 'x', FitR: 'xyxy' }[
                    String(dest.get(1)).slice(1)] || '';
                owner.set(key, mapNumbers(dest, (value, i) => {
                    const axis = axes[i - 2];
                    return axis ? value * target.scale + target[axis] : value;
                }));
            }
        }
    }

    /**
     * Draws the page number upright at its position on the page as displayed
     */
    function drawPageNumber(page, text, font, position) {
        const { rgb, degrees } = window.PDFLib;
        const { box, rotation, unit, width, height } = getPageView(page.node);

        // Smaller text and margins on pages that are too small for the usual ones
        const size = Math.min(NUMBER_SIZE, height / 2, width * 0.9 / font.widthOfTextAtSize(text, 1));
        const textWidth = font.widthOfTextAtSize(text, size);
        const marginX = Math.min(NUMBER_MARGIN, (width - textWidth) / 2);
        const marginY = Math.min(NUMBER_MARGIN, (height - size) / 2);

        const [vertical, horizontal] = position.split('-');
        let right = (width - textWidth) / 2;
        if (horizontal === 'left') right = marginX;
        if (horizontal === 'right') right = width - textWidth - marginX;
        const up = vertical === 'top' ? height - Math.max(marginY, size) : marginY;

        // From the displayed page's bottom left corner to page coordinates
        const [dx, dy] = [right / unit, up / unit];
        const [x, y] = {
            0: [dx, dy],
            90: [box.width - dy, dx],
            180: [box.width - dx, box.height - dy],
            270: [dy, box.height - dx]
        }[rotation];

        page.drawText(text, {
            x: box.x + x,
            y: box.y + y,
            size: size / unit,
            font,
            rotate: degrees(rotation),
            color: rgb(0, 0, 0),
            opacity: 0.8
        });
    }

    /**
     * Merge PDFs with page range selection
     */
    async function mergePDFsWithRanges(pdfFilesWithRanges) {
        const { PDFDocument } = window.PDFLib;
        const mergedPdf = await PDFDocument.create();
        let totalPages = 0;
        
        // Calculate total pages first
        for (const item of pdfFilesWithRanges) {
            const arrayBuffer = await FileHelpers.readAsArrayBuffer(item.file);
            const pdf = await PdfLoader.load(arrayBuffer, { fileName: item.file.name });
            const pageIndices = item.pages || pdf.getPageIndices();
            totalPages += pageIndices.length;
        }
        
        let pageCounter = 0;
        
        for (let i = 0; i < pdfFilesWithRanges.length; i++) {
            const { file, pages: pageIndices } = pdfFilesWithRanges[i];
            const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            const pdf = await PdfLoader.load(arrayBuffer, { fileName: file.name });
            
            const indices = pageIndices || pdf.getPageIndices();
            const pages = await mergedPdf.copyPages(pdf, indices);
            
            for (const page of pages) {
                pageCounter++;
                mergedPdf.addPage(page);
            }
            
            const progress = (i + 1) / pdfFilesWithRanges.length * 100;
            window.showProgress(true, progress, `Merging PDF ${i + 1}/${pdfFilesWithRanges.length}`);
        }
        
        window.showProgress(false);
        return await mergedPdf.save();
    }

    /**
     * Reorder pages in a PDF
     */
    async function reorderPages(pdfFile, newOrder) {
        const { PDFDocument } = window.PDFLib;
        const arrayBuffer = await FileHelpers.readAsArrayBuffer(pdfFile);
        const pdf = await PdfLoader.load(arrayBuffer);
        const newPdf = await PDFDocument.create();
        
        const pages = await newPdf.copyPages(pdf, newOrder);
        for (const page of pages) {
            newPdf.addPage(page);
        }
        
        return await newPdf.save();
    }

    /**
     * Insert blank pages into PDF
     */
    async function insertBlankPages(pdfFile, positions, pageSize = null) {
        const { PDFDocument } = window.PDFLib;
        const arrayBuffer = await FileHelpers.readAsArrayBuffer(pdfFile);
        const pdf = await PdfLoader.load(arrayBuffer);
        const newPdf = await PDFDocument.create();
        
        const totalPages = pdf.getPageCount();
        let pageCounter = 0;
        
        for (let i = 0; i < totalPages; i++) {
            // Insert blank page before this page if position matches
            if (positions.includes(i + 1)) {
                const blankPage = newPdf.addPage();
                pageCounter++;
            }
            
            const [page] = await newPdf.copyPages(pdf, [i]);
            newPdf.addPage(page);
            pageCounter++;
        }
        
        // Insert blank pages at the end
        const endPositions = positions.filter(p => p === totalPages + 1);
        for (const pos of endPositions) {
            newPdf.addPage();
        }
        
        return await newPdf.save();
    }

    /**
     * Get page ranges from string input
     */
    function parsePageRanges(rangeStr, totalPages) {
        if (!rangeStr || rangeStr.trim() === '') {
            return Array.from({ length: totalPages }, (_, i) => i);
        }
        
        const pages = [];
        const parts = rangeStr.split(',').map(s => s.trim());
        
        for (const part of parts) {
            if (part.includes('-')) {
                const [start, end] = part.split('-').map(Number);
                for (let i = start; i <= end; i++) {
                    if (i >= 1 && i <= totalPages) {
                        pages.push(i - 1); // 0-indexed
                    }
                }
            } else {
                const page = Number(part);
                if (page >= 1 && page <= totalPages) {
                    pages.push(page - 1);
                }
            }
        }
        
        return [...new Set(pages)].sort((a, b) => a - b);
    }

    // Public API
    return {
        mergePDFs,
        mergePDFsWithRanges,
        reorderPages,
        insertBlankPages,
        parsePageRanges
    };

})();

// Make MergeEngine globally available
window.MergeEngine = MergeEngine;
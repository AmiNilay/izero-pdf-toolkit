/**
 * SplitEngine - PDF splitting functionality using pdf-lib
 */

const SplitEngine = (function() {
    'use strict';

    /**
     * Parse what the user typed, like "1-3, 5, 8-"
     * @returns {number[][]} The pages (1-indexed, ascending) of each comma-separated item
     * @throws {Error} Naming the first item that is not valid
     */
    function parsePageList(text, totalPages, allowRanges = true) {
        const items = text.split(',').map(s => s.trim()).filter(s => s !== '');
        if (items.length === 0) throw new Error('Please enter at least one page number');

        return items.map(item => {
            // Pasted text often has a longer dash instead of a hyphen
            const match = /^(\d+)(?:\s*([-\u2013\u2014])\s*(\d*))?$/.exec(item);
            if (!match || (match[2] && !allowRanges)) {
                throw new Error(`"${item}" is not a valid page number` + (allowRanges ? ' or range. Use a form like 1-3, 5, 8-' : ''));
            }
            const first = Number(match[1]);
            const last = match[3] ? Number(match[3]) : (match[2] ? totalPages : first);
            if (Math.min(first, last) < 1 || Math.max(first, last) > totalPages) {
                throw new Error(`"${item}" is outside this PDF, which has ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`);
            }
            const start = Math.min(first, last);
            return Array.from({ length: Math.abs(last - first) + 1 }, (_, i) => start + i);
        });
    }

    /**
     * Describe pages for a file name: "page_5", "pages_1-3" or "pages_1-3,5"
     */
    function describePages(pages) {
        const runs = [];
        for (const page of pages) {
            const run = runs[runs.length - 1];
            if (run && page === run[1] + 1) run[1] = page;
            else runs.push([page, page]);
        }
        return (pages.length === 1 ? 'page_' : 'pages_') +
            runs.map(([start, end]) => start === end ? start : `${start}-${end}`).join(',');
    }

    async function loadPdf(pdfFile) {
        return PdfLoader.load(await FileHelpers.readAsArrayBuffer(pdfFile));
    }

    /**
     * Save each list of pages (1-indexed) as a PDF of its own
     * @param {Function} [isCancelled] Checked before each part; once true, the result is null
     */
    async function createParts(pdf, pdfFile, pageLists, isCancelled) {
        const { PDFDocument } = window.PDFLib;
        const baseName = (pdfFile.name || 'split').replace(/\.[^/.]+$/, '');
        const usedNames = new Set();
        const results = [];
        let lastPause = 0;

        for (let i = 0; i < pageLists.length; i++) {
            if (isCancelled && isCancelled()) return null;
            window.showProgress(true, i / pageLists.length * 100, `Creating file ${i + 1}/${pageLists.length}`);
            // Let the browser show the progress and react to the user
            if (performance.now() - lastPause > 50) {
                await new Promise(resolve => setTimeout(resolve, 0));
                if (isCancelled && isCancelled()) return null;
                lastPause = performance.now();
            }

            const pages = pageLists[i];
            const newPdf = await PDFDocument.create();
            const copies = await newPdf.copyPages(pdf, pages.map(p => p - 1));
            for (const page of copies) {
                newPdf.addPage(page);
            }
            const pdfBytes = await newPdf.save();

            const name = `${baseName}_${describePages(pages)}`;
            let filename = `${name}.pdf`;
            for (let n = 2; usedNames.has(filename); n++) filename = `${name}_${n}.pdf`;
            usedNames.add(filename);

            results.push({
                blob: new Blob([pdfBytes], { type: 'application/pdf' }),
                filename: filename,
                pages: pages,
                pageCount: pages.length
            });
        }

        if (isCancelled && isCancelled()) return null;
        window.showProgress(false);
        return results;
    }

    /**
     * Split PDF by page ranges, one file per range
     * @param {number[][]} ranges Pages of each file, see parsePageList. The same range twice gives one file.
     */
    async function splitByRanges(pdfFile, ranges, isCancelled) {
        const pdf = await loadPdf(pdfFile);
        const unique = new Map(ranges.map(pages => [pages.join(), pages]));
        return createParts(pdf, pdfFile, [...unique.values()], isCancelled);
    }

    /**
     * Split PDF every N pages
     */
    async function splitByPageCount(pdfFile, pagesPerFile, isCancelled) {
        if (!Number.isInteger(pagesPerFile) || pagesPerFile < 1) {
            throw new Error('Pages per file must be a whole number, 1 or more');
        }
        const pdf = await loadPdf(pdfFile);
        const totalPages = pdf.getPageCount();
        const parts = [];
        for (let start = 1; start <= totalPages; start += pagesPerFile) {
            const length = Math.min(pagesPerFile, totalPages - start + 1);
            parts.push(Array.from({ length }, (_, i) => start + i));
        }
        return createParts(pdf, pdfFile, parts, isCancelled);
    }

    /**
     * Extract pages from PDF, one file per page
     */
    async function extractPages(pdfFile, pageNumbers, isCancelled) {
        const pdf = await loadPdf(pdfFile);
        const totalPages = pdf.getPageCount();
        const pages = [...new Set(pageNumbers)]
            .filter(p => p >= 1 && p <= totalPages)
            .sort((a, b) => a - b);

        if (pages.length === 0) {
            throw new Error('No valid pages to extract');
        }
        return createParts(pdf, pdfFile, pages.map(p => [p]), isCancelled);
    }

    /**
     * Split PDF before each of the given page numbers
     */
    async function splitAtPages(pdfFile, splitPoints, isCancelled) {
        const pdf = await loadPdf(pdfFile);
        const totalPages = pdf.getPageCount();

        // Nothing comes before page 1, so it is not a split point
        const starts = [...new Set(splitPoints)]
            .filter(p => p > 1 && p <= totalPages)
            .sort((a, b) => a - b);

        if (starts.length === 0) {
            throw new Error(totalPages === 1 ? 'This PDF has only one page' : `Nothing to split. Enter page numbers from 2 to ${totalPages}`);
        }

        starts.unshift(1);
        const parts = starts.map((start, i) => {
            const next = i + 1 < starts.length ? starts[i + 1] : totalPages + 1;
            return Array.from({ length: next - start }, (_, j) => start + j);
        });
        return createParts(pdf, pdfFile, parts, isCancelled);
    }

    /**
     * Delete pages from PDF
     */
    async function deletePages(pdfFile, pagesToDelete) {
        const { PDFDocument } = window.PDFLib;
        const arrayBuffer = await FileHelpers.readAsArrayBuffer(pdfFile);
        const pdf = await PdfLoader.load(arrayBuffer);
        const totalPages = pdf.getPageCount();
        
        const deleteSet = new Set(pagesToDelete.map(p => p - 1));
        const keepPages = [];
        
        for (let i = 0; i < totalPages; i++) {
            if (!deleteSet.has(i)) {
                keepPages.push(i);
            }
        }
        
        if (keepPages.length === 0) {
            throw new Error('Cannot delete all pages');
        }
        
        const newPdf = await PDFDocument.create();
        const pages = await newPdf.copyPages(pdf, keepPages);
        for (const page of pages) {
            newPdf.addPage(page);
        }
        
        return await newPdf.save();
    }

    /**
     * Reverse page order
     */
    async function reversePages(pdfFile) {
        const { PDFDocument } = window.PDFLib;
        const arrayBuffer = await FileHelpers.readAsArrayBuffer(pdfFile);
        const pdf = await PdfLoader.load(arrayBuffer);
        const totalPages = pdf.getPageCount();
        
        const newPdf = await PDFDocument.create();
        const pageIndices = Array.from({ length: totalPages }, (_, i) => totalPages - 1 - i);
        const pages = await newPdf.copyPages(pdf, pageIndices);
        for (const page of pages) {
            newPdf.addPage(page);
        }
        
        return await newPdf.save();
    }

    // Public API
    return {
        parsePageList,
        splitByRanges,
        splitByPageCount,
        extractPages,
        splitAtPages,
        deletePages,
        reversePages
    };

})();

// Make SplitEngine globally available
window.SplitEngine = SplitEngine;
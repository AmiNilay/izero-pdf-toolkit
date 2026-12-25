/**
 * iZeroPDF - File System Access API & Batch Folder Processing Engine
 * 100% Client-Side In-Place Directory Processing & Batch Manipulation
 */

const BatchEngine = (function() {
    'use strict';

    const SUPPORTED_EXTS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.avif'];

    function isSupportedFile(name) {
        const lowerName = name.toLowerCase();
        return SUPPORTED_EXTS.some(ext => lowerName.endsWith(ext));
    }

    /**
     * Returns the reason a file cannot go through an operation, or null if it can.
     */
    function getSkipReason(name, operation) {
        if (!isSupportedFile(name)) return 'Unsupported file type';
        const isPdf = name.toLowerCase().endsWith('.pdf');
        if ((operation === 'grayscale-pdf' || operation === 'flatten-pdf') && !isPdf) {
            return 'This operation only applies to PDFs';
        }
        if (operation === 'convert-to-webp' && isPdf) {
            return 'This operation only applies to images';
        }
        return null;
    }

    /**
     * Returns the subfolder of a file inside the selected folder ('a/b/' or '').
     */
    function getSubfolder(file) {
        const parts = (file.webkitRelativePath || '').split('/');
        return parts.slice(1, -1).map(p => p + '/').join('');
    }

    /**
     * Adds " (2)", " (3)"... when an output path is already taken (case-insensitive, like Windows and macOS).
     */
    function makeUniqueName(outName, usedNames) {
        const dot = outName.lastIndexOf('.');
        let candidate = outName;
        for (let n = 2; usedNames.has(candidate.toLowerCase()); n++) {
            candidate = `${outName.slice(0, dot)} (${n})${outName.slice(dot)}`;
        }
        usedNames.add(candidate.toLowerCase());
        return candidate;
    }

    /**
     * Checks if the modern File System Access API is supported by the current browser.
     */
    function hasDirectoryPicker() {
        return typeof window.showDirectoryPicker === 'function';
    }

    /**
     * Prompts the user to pick a local folder with read/write access.
     */
    async function pickDirectory() {
        if (!hasDirectoryPicker()) {
            throw new Error('File System Access API is not supported in this browser.');
        }
        return await window.showDirectoryPicker({
            id: 'izero-pdf-batch-folder',
            mode: 'readwrite'
        });
    }

    /**
     * Reads the files from a directory handle. Unsupported ones are included so they can be reported as skipped.
     * @param {FileSystemDirectoryHandle} dirHandle
     * @returns {Promise<Array<{ handle: FileSystemFileHandle, file: File, name: string, size: number, type: string }>>}
     */
    async function scanDirectory(dirHandle) {
        const results = [];

        for await (const entry of dirHandle.values()) {
            if (entry.kind === 'file') {
                const file = await entry.getFile();
                results.push({
                    handle: entry,
                    file: file,
                    name: entry.name,
                    size: file.size,
                    type: file.type
                });
            }
        }

        return results;
    }

    /**
     * Writes processed bytes directly to a destination directory handle.
     */
    async function writeFileToDir(dirHandle, filename, data) {
        const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(data);
        await writable.close();
    }

    /**
     * Rejects password-protected PDFs: pdf-lib cannot decrypt them, so re-saving one gives a file that will not open.
     */
    async function assertNotEncrypted(pdfBuffer) {
        try {
            await PDFLib.PDFDocument.load(pdfBuffer, { updateMetadata: false });
        } catch (err) {
            if (/encrypted/i.test((err && err.message) || '')) {
                throw new Error('PDF is password-protected; unlock it first');
            }
            throw err;
        }
    }

    /**
     * Executes batch operation across a list of files.
     * Writes in-place to an output subfolder if dirHandle is provided, or returns a ZIP blob.
     * Each result has a status of 'success', 'error' or 'skipped'; zipBlob is null when nothing succeeded.
     */
    async function processBatch(filesList, operation, options = {}, onProgress = null) {
        const dirHandle = options.dirHandle || null;
        let outDirHandle = null;
        let zip = null;

        if (!dirHandle) {
            zip = new JSZip();
        }

        const total = filesList.length;
        const results = [];
        const usedNames = new Set();

        for (let i = 0; i < total; i++) {
            const item = filesList[i];
            const file = item.file || item;
            const name = file.name;
            const lowerName = name.toLowerCase();

            if (onProgress) {
                onProgress(i + 1, total, `Processing (${i + 1}/${total}): ${name}`);
            }

            const displayName = getSubfolder(file) + name;
            const skipReason = getSkipReason(name, operation);
            if (skipReason) {
                results.push({
                    name: displayName,
                    origSize: file.size,
                    newSize: 0,
                    status: 'skipped',
                    error: skipReason
                });
                continue;
            }

            try {
                let outBytes = null;
                let outName = name;

                if (operation === 'scrub-metadata') {
                    if (lowerName.endsWith('.pdf')) {
                        const pdfBuffer = await file.arrayBuffer();
                        await assertNotEncrypted(pdfBuffer);
                        outBytes = await MetadataEngine.scrubPdfMetadata(pdfBuffer);
                        outName = name.replace(/\.pdf$/i, '_scrubbed.pdf');
                    } else {
                        outBytes = await MetadataEngine.scrubImageMetadata(file, 'image/png');
                        outName = name.replace(/\.[^/.]+$/, '_scrubbed.png');
                    }
                } else if (operation === 'grayscale-pdf') {
                    if (lowerName.endsWith('.pdf')) {
                        outBytes = await GrayscaleEngine.convertPdfToGrayscale(file, {
                            mode: options.grayscaleMode || 'grayscale',
                            threshold: options.threshold || 128
                        });
                        outName = name.replace(/\.pdf$/i, '_grayscale.pdf');
                    }
                } else if (operation === 'flatten-pdf') {
                    if (lowerName.endsWith('.pdf')) {
                        await assertNotEncrypted(await file.arrayBuffer());
                        outBytes = await FlattenEngine.flattenPdf(file);
                        outName = name.replace(/\.pdf$/i, '_flattened.pdf');
                    }
                } else if (operation === 'convert-to-webp') {
                    if (!lowerName.endsWith('.pdf')) {
                        const img = await FileHelpers.loadImage(file);
                        const canvas = document.createElement('canvas');
                        canvas.width = img.width;
                        canvas.height = img.height;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0);
                        const webpDataUrl = canvas.toDataURL('image/webp', options.quality || 0.85);
                        // Browsers without a WebP encoder silently return a PNG instead
                        if (!webpDataUrl.startsWith('data:image/webp')) {
                            throw new Error('This browser could not encode the image as WebP');
                        }
                        outBytes = await fetch(webpDataUrl).then(r => r.arrayBuffer());
                        outName = name.replace(/\.[^/.]+$/, '.webp');
                    }
                }

                if (!outBytes) {
                    throw new Error('No output was produced');
                }

                if (dirHandle) {
                    if (!outDirHandle) {
                        // Create a dedicated output subfolder inside the selected directory
                        outDirHandle = await dirHandle.getDirectoryHandle('iZero_Optimized', { create: true });
                    }
                    outName = makeUniqueName(outName, usedNames);
                    await writeFileToDir(outDirHandle, outName, outBytes);
                } else {
                    outName = makeUniqueName(getSubfolder(file) + outName, usedNames);
                    zip.file(outName, outBytes);
                }

                results.push({
                    name: displayName,
                    outName: outName,
                    origSize: file.size,
                    newSize: outBytes.byteLength || outBytes.size || file.size,
                    status: 'success'
                });
            } catch (err) {
                console.error(`Batch item error on ${name}:`, err);
                results.push({
                    name: displayName,
                    origSize: file.size,
                    newSize: 0,
                    status: 'error',
                    // Image decode failures reject with an Event, which has no message
                    error: (err && err.message) || 'File could not be read (it may be corrupt)'
                });
            }
        }

        const countStatus = status => results.filter(r => r.status === status).length;
        const succeeded = countStatus('success');

        let zipBlob = null;
        if (zip && succeeded > 0) {
            if (onProgress) onProgress(total, total, 'Creating ZIP archive...');
            zipBlob = await zip.generateAsync({ type: 'blob' });
        }

        return {
            results: results,
            succeeded: succeeded,
            failed: countStatus('error'),
            skipped: countStatus('skipped'),
            zipBlob: zipBlob,
            savedInPlace: !!dirHandle && succeeded > 0
        };
    }

    return {
        hasDirectoryPicker,
        pickDirectory,
        isSupportedFile,
        scanDirectory,
        processBatch
    };
})();

if (typeof window !== 'undefined') {
    window.BatchEngine = BatchEngine;
}

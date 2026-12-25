/**
 * Privacy Metadata Scrubber Engine
 * Inspects and sanitizes metadata from PDFs and images
 * 100% Client-Side & Private
 */
const MetadataEngine = (function() {
    'use strict';

    /**
     * Reads metadata from a PDF ArrayBuffer
     * @param {ArrayBuffer} pdfBuffer
     * @returns {Promise<Object>} Extracted metadata fields
     */
    async function readPdfMetadata(pdfBuffer) {
        if (typeof PDFLib === 'undefined') {
            throw new Error('PDFLib is not loaded');
        }

        const pdfDoc = await PDFLib.PDFDocument.load(pdfBuffer, { ignoreEncryption: true, updateMetadata: false });
        
        return {
            title: pdfDoc.getTitle() || '',
            author: pdfDoc.getAuthor() || '',
            subject: pdfDoc.getSubject() || '',
            creator: pdfDoc.getCreator() || '',
            producer: pdfDoc.getProducer() || '',
            keywords: pdfDoc.getKeywords() || '',
            creationDate: readInfoDate(pdfDoc, 'CreationDate'),
            modificationDate: readInfoDate(pdfDoc, 'ModDate'),
            pageCount: pdfDoc.getPageCount()
        };
    }

    /**
     * Reads an Info dictionary date as an ISO string, or as its raw text if it is malformed
     */
    function readInfoDate(pdfDoc, key) {
        try {
            const date = key === 'ModDate' ? pdfDoc.getModificationDate() : pdfDoc.getCreationDate();
            return date ? date.toISOString() : '';
        } catch (err) {
            const raw = pdfDoc.getInfoDict().lookup(PDFLib.PDFName.of(key));
            return raw && raw.decodeText ? raw.decodeText() : '';
        }
    }

    /**
     * Removes the Info dictionary, file ID, XMP streams, PieceInfo and LastModified entries,
     * then deletes every object no longer reachable from the catalog. pdf-lib writes unreachable
     * objects too, so unlinking alone would leave the data (and older revisions) in the file.
     */
    function stripEmbeddedMetadata(pdfDoc) {
        const { PDFName, PDFDict, PDFArray, PDFStream, PDFRef, PDFInvalidObject } = PDFLib;
        const context = pdfDoc.context;
        const trailer = context.trailerInfo;
        const METADATA = PDFName.of('Metadata');
        const TYPE = PDFName.of('Type');
        const SUBTYPE = PDFName.of('Subtype');
        const xobjectSubtypes = [PDFName.of('Image'), PDFName.of('Form'), PDFName.of('PS')];

        const isMetadataEntry = (key, value) => {
            if (key === PDFName.of('PieceInfo') || key === PDFName.of('LastModified')) return true;
            const target = context.lookup(value);
            if (target instanceof PDFStream) {
                if (target.dict.lookup(TYPE) === METADATA) return true;
                // An XObject resource may happen to be named "Metadata"
                return key === METADATA && !xobjectSubtypes.includes(target.dict.lookup(SUBTYPE));
            }
            return key === METADATA && (!target || target instanceof PDFInvalidObject);
        };

        if (trailer.Info instanceof PDFRef) context.delete(trailer.Info);
        trailer.Info = undefined;
        // The file ID is part of the decryption key, so an encrypted file has to keep it
        if (!trailer.Encrypt) trailer.ID = undefined;

        const reachable = new Set();
        const pending = [trailer.Root, trailer.Encrypt, trailer.ID];
        while (pending.length) {
            let object = pending.pop();
            if (object instanceof PDFRef) {
                if (reachable.has(object)) continue;
                reachable.add(object);
                object = context.lookup(object);
            }
            if (object instanceof PDFStream) object = object.dict;
            if (object instanceof PDFDict) {
                object.entries().forEach(([key, value]) => {
                    if (isMetadataEntry(key, value)) object.delete(key);
                    else pending.push(value);
                });
            } else if (object instanceof PDFArray) {
                object.asArray().forEach(item => pending.push(item));
            } else if (object instanceof PDFInvalidObject) {
                // pdf-lib keeps objects it cannot parse as raw bytes; keep whatever they refer to
                const bytes = new Uint8Array(object.sizeInBytes());
                object.copyBytesInto(bytes, 0);
                const refs = new TextDecoder('latin1').decode(bytes).matchAll(/(\d+)\s+(\d+)\s+R\b/g);
                for (const ref of refs) pending.push(PDFRef.of(Number(ref[1]), Number(ref[2])));
            }
        }

        context.enumerateIndirectObjects().forEach(([ref]) => {
            if (!reachable.has(ref)) context.delete(ref);
        });
    }

    /**
     * Scrubs or updates metadata on a PDF ArrayBuffer
     * @param {ArrayBuffer} pdfBuffer
     * @param {Object} customMetadata Optional custom overrides; empty values wipe the field
     * @returns {Promise<Uint8Array>} Sanitized PDF bytes
     */
    async function scrubPdfMetadata(pdfBuffer, customMetadata = null) {
        if (typeof PDFLib === 'undefined') {
            throw new Error('PDFLib is not loaded');
        }

        const pdfDoc = await PDFLib.PDFDocument.load(pdfBuffer, { ignoreEncryption: true, updateMetadata: false });

        // Full Anonymization Mode: nothing is written back
        stripEmbeddedMetadata(pdfDoc);

        if (customMetadata) {
            // Custom Override Mode: only the supplied fields go into a new Info dictionary
            if (customMetadata.title) pdfDoc.setTitle(customMetadata.title);
            if (customMetadata.author) pdfDoc.setAuthor(customMetadata.author);
            if (customMetadata.subject) pdfDoc.setSubject(customMetadata.subject);
            if (customMetadata.creator) pdfDoc.setCreator(customMetadata.creator);
            if (customMetadata.producer) pdfDoc.setProducer(customMetadata.producer);
            if (customMetadata.keywords) {
                const kwArray = Array.isArray(customMetadata.keywords) 
                    ? customMetadata.keywords 
                    : customMetadata.keywords.split(',').map(s => s.trim()).filter(Boolean);
                pdfDoc.setKeywords(kwArray);
            }
        }

        return await pdfDoc.save();
    }

    /**
     * Scrubs all EXIF, GPS, and device metadata from an Image
     * by decoding and re-rendering onto a clean HTML5 canvas buffer
     * @param {File|Blob} imageFile
     * @param {string} format Target format (image/png or image/jpeg)
     * @param {number} quality JPEG quality (0.1 - 1.0)
     * @returns {Promise<Blob>} Cleaned image Blob without any EXIF/GPS tags
     */
    async function scrubImageMetadata(imageFile, format = 'image/png', quality = 0.95) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            const objectUrl = URL.createObjectURL(imageFile);

            img.onload = () => {
                URL.revokeObjectURL(objectUrl);
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth || img.width;
                canvas.height = img.naturalHeight || img.height;

                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);

                canvas.toBlob(blob => {
                    if (blob) {
                        resolve(blob);
                    } else {
                        reject(new Error('Failed to encode clean image buffer'));
                    }
                }, format, quality);
            };

            img.onerror = () => {
                URL.revokeObjectURL(objectUrl);
                reject(new Error('Failed to load image for metadata scrubbing'));
            };

            img.src = objectUrl;
        });
    }

    return {
        readPdfMetadata: readPdfMetadata,
        scrubPdfMetadata: scrubPdfMetadata,
        scrubImageMetadata: scrubImageMetadata
    };
})();

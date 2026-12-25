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

        const pdfDoc = await PdfLoader.load(pdfBuffer, { updateMetadata: false });
        
        const xmp = readXmp(pdfDoc);

        return {
            title: pdfDoc.getTitle() || '',
            author: pdfDoc.getAuthor() || '',
            subject: pdfDoc.getSubject() || '',
            creator: pdfDoc.getCreator() || '',
            producer: pdfDoc.getProducer() || '',
            keywords: pdfDoc.getKeywords() || '',
            creationDate: readInfoDate(pdfDoc, 'CreationDate'),
            modificationDate: readInfoDate(pdfDoc, 'ModDate'),
            pageCount: pdfDoc.getPageCount(),
            xmp: xmp,
            // This copy of the document is never saved, so cleaning it is just a way to count
            photos: cleanPhotos(pdfDoc)
        };
    }

    /**
     * Reads the document's XMP packet, which can hold an author or title that the Info dictionary lacks
     * @returns {Object|null} Field name -> text, empty if the packet is unreadable; null without a packet
     */
    function readXmp(pdfDoc) {
        const { PDFName, PDFRawStream } = PDFLib;
        const stream = pdfDoc.catalog.lookup(PDFName.of('Metadata'));
        if (!(stream instanceof PDFRawStream)) return null;

        const fields = {};
        try {
            const bytes = PDFLib.decodePDFRawStream(stream).decode();
            const utf16 = { 0xFEFF: 'utf-16be', 0xFFFE: 'utf-16le' }[bytes[0] << 8 | bytes[1]];
            const text = new TextDecoder(utf16 || 'utf-8').decode(bytes).replace(/^[^<]+/, '').replace(/[^>]+$/, '');
            const xml = new DOMParser().parseFromString(text, 'application/xml');
            const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
            const DC = 'http://purl.org/dc/elements/1.1/';
            const PDF = 'http://ns.adobe.com/pdf/1.3/';
            const XMP = 'http://ns.adobe.com/xap/1.0/';

            // A property is either a child element or an attribute of a top-level rdf:Description
            const blocks = Array.from(xml.getElementsByTagNameNS(RDF, 'Description'))
                .filter(el => el.parentNode.localName === 'RDF');
            const read = (ns, name) => {
                for (const block of blocks) {
                    const el = Array.from(block.children).find(c => c.namespaceURI === ns && c.localName === name);
                    const items = el ? Array.from(el.getElementsByTagNameNS(RDF, 'li')) : [];
                    const value = items.length ? items.map(li => li.textContent.trim()).filter(Boolean).join(', ')
                        : el ? el.textContent.trim() : block.getAttributeNS(ns, name);
                    if (value) return value;
                }
                return '';
            };
            const found = {
                title: read(DC, 'title'),
                author: read(DC, 'creator'),
                subject: read(DC, 'description'),
                keywords: read(PDF, 'Keywords') || read(DC, 'subject'),
                creator: read(XMP, 'CreatorTool'),
                producer: read(PDF, 'Producer'),
                creationDate: read(XMP, 'CreateDate'),
                modificationDate: read(XMP, 'ModifyDate')
            };
            Object.keys(found).forEach(key => { if (found[key]) fields[key] = found[key]; });
        } catch (err) {
            console.warn('XMP metadata could not be read:', err);
        }
        return fields;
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
     * @returns {Object} Counts of what is content rather than metadata and therefore stays:
     *   attachments, and comments that name their author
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
        trailer.ID = undefined;

        const kept = { attachments: 0, namedComments: 0 };
        const notComments = [undefined, PDFName.of('Widget'), PDFName.of('Popup')];
        const reachable = new Set();
        const pending = [trailer.Root];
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
                if (object.has(PDFName.of('EF'))) kept.attachments++;
                if (object.has(PDFName.of('T')) && object.has(PDFName.of('Rect')) &&
                    !notComments.includes(object.lookup(SUBTYPE))) kept.namedComments++;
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
        return kept;
    }

    /**
     * Removes EXIF, XMP, IPTC, comments and thumbnails from the photos inside a PDF.
     * Only the bytes around the compressed image data change; nothing is re-encoded.
     * @returns {Object} Counts of photos: cleaned, withGps (among those cleaned) and
     *   unchecked (damaged or unusual data, left as it is)
     */
    function cleanPhotos(pdfDoc) {
        const { PDFName, PDFRawStream, PDFInvalidObject } = PDFLib;
        const context = pdfDoc.context;
        const FILTER = PDFName.of('Filter');
        const photos = { cleaned: 0, withGps: 0, unchecked: 0 };

        const count = result => {
            if (!result) photos.unchecked++;
            else if (result.found) {
                photos.cleaned++;
                if (result.gps) photos.withGps++;
            }
        };
        const replace = (ref, dict, filter, parms, contents) => {
            dict.set(FILTER, PDFName.of(filter));
            dict.delete(PDFName.of('DecodeParms'));
            if (parms) dict.set(PDFName.of('DecodeParms'), parms);
            dict.delete(PDFName.of('DL'));
            context.assign(ref, PDFRawStream.of(dict, contents));
        };

        context.enumerateIndirectObjects().forEach(([ref, object]) => {
            if (object instanceof PDFInvalidObject) {
                const raw = new Uint8Array(object.sizeInBytes());
                object.copyBytesInto(raw, 0);
                if (/\/(DCT|JPX)Decode\b/.test(toBinaryString(raw))) photos.unchecked++;
                return;
            }
            if (!(object instanceof PDFRawStream)) return;

            const dict = object.dict;
            const filters = readFilters(dict);
            const codec = filters.length ? filters[filters.length - 1].name : '';
            if (codec === 'DCTDecode' || codec === 'JPXDecode') {
                let result = null;
                try {
                    const bytes = decodeFilters(object, filters.slice(0, -1));
                    result = bytes && (codec === 'DCTDecode' ? cleanJpeg(bytes) : cleanJpx(bytes));
                } catch (err) {
                    console.warn('Embedded image could not be checked:', err);
                }
                count(result);
                if (result && result.found) {
                    replace(ref, dict, codec, filters[filters.length - 1].parms, result.bytes);
                }
            } else if (mayDrawInlineImages(dict)) {
                let content = null;
                try {
                    content = decodeFilters(object, filters);
                } catch (err) {
                    console.warn('Content stream could not be checked:', err);
                }
                if (content && cleanInlinePhotos(content, count)) {
                    replace(ref, dict, 'FlateDecode', null, context.flateStream(content).getContents());
                }
            }
        });
        return photos;
    }

    /** Lists the filters of a stream, in decoding order, as { name, parms } with full names */
    function readFilters(dict) {
        const { PDFName, PDFArray, PDFDict } = PDFLib;
        const SHORT = {
            DCT: 'DCTDecode', Fl: 'FlateDecode', LZW: 'LZWDecode', RL: 'RunLengthDecode',
            A85: 'ASCII85Decode', AHx: 'ASCIIHexDecode'
        };
        const asList = value => {
            if (!(value instanceof PDFArray)) return [value];
            return value.asArray().map(item => dict.context.lookup(item));
        };
        const parms = asList(dict.lookup(PDFName.of('DecodeParms')));
        return asList(dict.lookup(PDFName.of('Filter'))).filter(Boolean).map((filter, i) => {
            const name = filter.toString().slice(1);
            return { name: SHORT[name] || name, parms: parms[i] instanceof PDFDict ? parms[i] : null };
        });
    }

    /** Decodes a stream with the given filters. Returns null for predictors, which pdf-lib ignores. */
    function decodeFilters(stream, filters) {
        if (!filters.length) return stream.getContents();
        const { PDFName, PDFNumber, PDFRawStream } = PDFLib;
        const context = stream.dict.context;
        const predicted = filters.some(({ parms }) => {
            const predictor = parms && parms.lookup(PDFName.of('Predictor'));
            return predictor instanceof PDFNumber && predictor.asNumber() > 1;
        });
        if (predicted) return null;
        const dict = context.obj({
            Filter: filters.map(filter => filter.name),
            DecodeParms: filters.map(filter => filter.parms || {})
        });
        return PDFLib.decodePDFRawStream(PDFRawStream.of(dict, stream.getContents())).decode();
    }

    /** Forms, tiling patterns, page contents and Type 3 glyphs; the last two have no type of their own */
    function mayDrawInlineImages(dict) {
        const has = key => dict.has(PDFLib.PDFName.of(key));
        if (has('Subtype')) return dict.lookup(PDFLib.PDFName.of('Subtype')) === PDFLib.PDFName.of('Form');
        if (has('Type')) return has('PatternType');
        return !['Length1', 'N', 'FunctionType', 'ShadingType'].some(has);
    }

    /**
     * Blanks the metadata of JPEGs written directly into a content stream. Sizes stay the same,
     * because the image may state its length.
     * @returns {boolean} Whether the content was changed
     */
    function cleanInlinePhotos(content, count) {
        const text = toBinaryString(content);
        if (!text.includes('/DCT')) return false;

        let changed = false;
        for (const match of text.matchAll(/\bBI\s((?:(?!\sID\s)[^]){0,1000}?\/DCT(?:Decode)?\b(?:(?!\sID\s)[^]){0,1000})\sID\s/g)) {
            let start = match.index + match[0].length;
            if (text[start] === '\n') start++;
            // With a filter before DCT the data does not start like a JPEG and counts as unchecked
            const isJpeg = text.startsWith('\xFF\xD8', start);
            const result = isJpeg ? cleanJpeg(content.subarray(start), true) : null;
            count(result);
            if (result && result.found) {
                content.set(result.bytes, start);
                changed = true;
            }
        }
        return changed;
    }

    /**
     * Rebuilds a JPEG without its metadata segments and without anything after its end.
     * Kept, because decoders use them: JFIF header, ICC profile (APP2) and Adobe colour transform (APP14).
     * @param {Uint8Array} bytes
     * @param {boolean} blank Overwrite with zeros instead of removing, and ignore what follows the image
     * @returns {Object|null} { bytes, found, gps }, or null if the structure is not understood
     */
    function cleanJpeg(bytes, blank = false) {
        const result = { bytes: bytes, found: false, gps: false };
        const parts = [];
        let pos = 0;
        while (pos < bytes.length && !(bytes[pos] === 0xFF && bytes[pos + 1] === 0xD8)) pos++;
        if (pos >= bytes.length) return null;
        parts.push(bytes.subarray(pos, pos + 2));
        if (bytes.subarray(0, pos).some(isNotPadding)) result.found = true;
        pos += 2;

        const drop = (from, to) => {
            if (blank) parts.push(new Uint8Array(to - from));
            if (!blank || bytes.subarray(from, to).some(isNotPadding)) result.found = true;
        };

        let hasFrame = false;
        let hasScan = false;
        while (pos < bytes.length) {
            const start = pos;
            if (bytes[pos] !== 0xFF) return null;
            while (bytes[pos] === 0xFF) pos++; // any number of fill bytes may precede a marker
            const marker = bytes[pos++];

            if (marker === 0xD9) {
                parts.push(bytes.subarray(start, pos));
                if (!blank && bytes.subarray(pos).some(isNotPadding)) result.found = true;
                break;
            }
            if (marker >= 0xD0 && marker <= 0xD7) {
                parts.push(bytes.subarray(start, pos));
                continue;
            }
            if (!(marker >= 0xC0 && marker <= 0xEF) && marker !== 0xFE || marker === 0xD8) return null;

            const end = pos + (bytes[pos] << 8 | bytes[pos + 1]);
            if (!(end >= pos + 2 && end <= bytes.length)) return null;
            const payload = bytes.subarray(pos + 2, end);
            const startsWith = id => toBinaryString(payload.subarray(0, id.length)) === id;

            if (marker === 0xE0 && startsWith('JFIF\0') && payload.length >= 14) {
                const header = bytes.slice(start, pos + 16);
                if (payload.length > 14) {
                    // A JFIF header can carry a thumbnail
                    if (!blank) {
                        header.set([0, 16], pos - start);
                        header.set([0, 0], header.length - 2);
                    }
                    parts.push(header);
                    drop(pos + 16, end);
                } else {
                    parts.push(header);
                }
            } else if (marker === 0xFE || (marker >= 0xE0 && marker <= 0xEF &&
                !(marker === 0xE2 && startsWith('ICC_PROFILE\0')) && !(marker === 0xEE && startsWith('Adobe')))) {
                if (blank) parts.push(bytes.subarray(start, pos + 2));
                drop(blank ? pos + 2 : start, end);
                if (marker === 0xE1 && hasGps(payload)) result.gps = true;
            } else {
                parts.push(bytes.subarray(start, end));
                if (marker < 0xD0 && ![0xC4, 0xC8, 0xCC].includes(marker)) hasFrame = true;
            }
            pos = end;

            if (marker === 0xDA) {
                // Compressed data runs to the next marker that is not a stuffed FF or a restart
                hasScan = true;
                while (true) {
                    pos = bytes.indexOf(0xFF, pos);
                    if (pos < 0) pos = bytes.length;
                    let next = pos + 1;
                    while (bytes[next] === 0xFF) next++;
                    if (next >= bytes.length) pos = bytes.length;
                    else if (bytes[next] === 0 || (bytes[next] >= 0xD0 && bytes[next] <= 0xD7)) {
                        pos = next + 1;
                        continue;
                    }
                    break;
                }
                parts.push(bytes.subarray(end, pos));
            }
        }
        if (!hasFrame || !hasScan) return null;
        if (result.found) result.bytes = concatBytes(parts);
        return result;
    }

    /**
     * Rebuilds a JPEG 2000 file without its metadata boxes, and blanks the comments in its main header
     * @returns {Object|null} Same as cleanJpeg
     */
    function cleanJpx(bytes) {
        const result = { bytes: bytes, found: false, gps: false };
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const parts = [];

        const addCodestream = (start, end) => {
            const stream = bytes.slice(start, end);
            const u16 = at => stream[at] << 8 | stream[at + 1];
            if (u16(0) !== 0xFF4F) return false;
            let pos = 2;
            while (pos + 4 <= stream.length && u16(pos) !== 0xFF90) {
                const next = pos + 2 + u16(pos + 2);
                if (stream[pos] !== 0xFF || next < pos + 4 || next > stream.length) return false;
                const comment = stream.subarray(pos + 6, next);
                if (u16(pos) === 0xFF64 && comment.some(isNotPadding)) {
                    comment.fill(0);
                    result.found = true;
                }
                pos = next;
            }
            parts.push(stream);
            return true;
        };

        if (view.getUint16(0) === 0xFF4F) {
            if (!addCodestream(0, bytes.length)) return null;
        } else {
            if (view.getUint32(4) !== 0x6A502020) return null; // signature box
            let hasImage = false;
            for (let pos = 0; pos < bytes.length;) {
                if (pos + 8 > bytes.length) return null;
                const type = toBinaryString(bytes.subarray(pos + 4, pos + 8));
                let header = 8;
                let size = view.getUint32(pos);
                if (size === 0) size = bytes.length - pos;
                if (size === 1) {
                    header = 16;
                    size = view.getUint32(pos + 8) * 0x100000000 + view.getUint32(pos + 12);
                }
                const end = pos + size;
                // Fragment and index boxes refer to file positions, which removing a box would shift
                if (size < header || end > bytes.length || ['ftbl', 'cidx', 'fidx'].includes(type)) return null;
                if (['xml ', 'uuid', 'uinf', 'asoc', 'jp2i'].includes(type)) {
                    result.found = true;
                    if (hasGps(bytes.subarray(pos + header, end))) result.gps = true;
                } else if (type === 'jp2c') {
                    hasImage = true;
                    parts.push(bytes.subarray(pos, pos + header));
                    if (!addCodestream(pos + header, end)) return null;
                } else {
                    parts.push(bytes.subarray(pos, end));
                }
                pos = end;
            }
            if (!hasImage) return null;
        }
        if (result.found) result.bytes = concatBytes(parts);
        return result;
    }

    /** Whether an EXIF block (JPEG or JPEG 2000) or XMP packet holds a location */
    function hasGps(payload) {
        if (toBinaryString(payload).includes('GPSLatitude')) return true;
        const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        // TIFF data starts after "Exif\0\0", or after the UUID of a JPEG 2000 box
        return [6, 16].some(base => {
            try {
                const order = view.getUint32(base);
                const little = order === 0x49492A00;
                if (!little && order !== 0x4D4D002A) return false;
                const findTag = (ifd, wanted) => {
                    const entries = view.getUint16(base + ifd, little);
                    for (let i = 0; i < entries; i++) {
                        const entry = base + ifd + 2 + i * 12;
                        if (view.getUint16(entry, little) === wanted) return view.getUint32(entry + 8, little);
                    }
                    return null;
                };
                const gpsIfd = findTag(view.getUint32(base + 4, little), 0x8825);
                return gpsIfd !== null && findTag(gpsIfd, 2) !== null;
            } catch (err) {
                return false;
            }
        });
    }

    /** False for the zeros and white space that commonly surround image data */
    function isNotPadding(byte) {
        return ![0x00, 0x09, 0x0A, 0x0D, 0x20].includes(byte);
    }

    /** One character per byte; only ASCII, FF and D8 are ever compared */
    function toBinaryString(bytes) {
        return new TextDecoder('latin1').decode(bytes);
    }

    function concatBytes(parts) {
        const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
        let offset = 0;
        parts.forEach(part => {
            out.set(part, offset);
            offset += part.length;
        });
        return out;
    }

    /**
     * Scrubs or updates metadata on a PDF ArrayBuffer
     * @param {ArrayBuffer} pdfBuffer
     * @param {Object} customMetadata Optional custom overrides; empty values wipe the field
     * @returns {Promise<Uint8Array>} Sanitized PDF bytes
     */
    async function scrubPdfMetadata(pdfBuffer, customMetadata = null) {
        const { bytes, report } = await scrubPdfWithReport(pdfBuffer, customMetadata);
        if (report.unchecked && typeof showToast === 'function') {
            showToast('warning', 'Some photos inside a PDF could not be checked and may still contain EXIF or GPS data.', 6000);
        }
        return bytes;
    }

    /**
     * Same as scrubPdfMetadata, for callers that tell the user what was and was not removed
     * @returns {Promise<{bytes: Uint8Array, report: Object}>} Report: see cleanPhotos and stripEmbeddedMetadata
     */
    async function scrubPdfWithReport(pdfBuffer, customMetadata = null) {
        if (typeof PDFLib === 'undefined') {
            throw new Error('PDFLib is not loaded');
        }

        const pdfDoc = await PdfLoader.load(pdfBuffer, { updateMetadata: false });

        // Full Anonymization Mode: nothing is written back
        const kept = stripEmbeddedMetadata(pdfDoc);
        const report = { ...kept, ...cleanPhotos(pdfDoc) };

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

        return { bytes: await pdfDoc.save(), report: report };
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
        scrubPdfWithReport: scrubPdfWithReport,
        scrubImageMetadata: scrubImageMetadata
    };
})();

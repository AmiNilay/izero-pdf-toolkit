/**
 * PdfLoader - Opens PDFs for every tool, including restricted ("owner-locked") ones
 *
 * A restricted PDF is encrypted but opens without a password. It has to be really decrypted:
 * loading it with pdf-lib's ignoreEncryption gives blank pages or a broken file.
 */

const PdfLoader = (function() {
    'use strict';

    const NEEDS_PASSWORD = 'This PDF is password-protected. Remove the password first.';
    const UNSUPPORTED = 'This PDF uses a type of encryption that is not supported. Remove the protection first.';
    const INCOMPLETE = 'This PDF is encrypted and could not be decrypted completely, so it was not processed.';
    const NOTICE = 'This PDF has restrictions set by its owner. The output will not carry the original restrictions.';
    const NOTICE_GAP_MS = 8000;

    // Bytes being loaded by load() -> { context, factory } of that load
    const activeLoads = new WeakMap();
    const restrictedDocs = new WeakMap();
    const notified = new Set();
    let lastNotice = -Infinity;
    let hookedParser = null;

    /**
     * Loads a PDF with pdf-lib, decrypting it if it opens without a password.
     * @param {ArrayBuffer|Uint8Array} data
     * @param {Object} options pdf-lib load options, plus:
     *   - notify: false to not tell the user about removed restrictions (see notifyRestrictions)
     *   - fileName: named in the error when the PDF needs a password
     * @returns {Promise<PDFDocument>}
     */
    async function load(data, options = {}) {
        const { notify = true, fileName = null, ...loadOptions } = options;
        hookParser();

        const bytes = new Uint8Array(data);
        const state = { context: null, factory: null };
        activeLoads.set(bytes, state);

        let pdf;
        try {
            pdf = await PDFLib.PDFDocument.load(bytes, { ...loadOptions, password: '' });
            if (state.factory) pdf.getPageCount();
        } catch (err) {
            const message = (err && err.message) || '';
            if (message === 'NEEDS PASSWORD') {
                throw new Error(fileName ? NEEDS_PASSWORD.replace('This PDF', `"${fileName}"`) : NEEDS_PASSWORD);
            }
            if (state.factory && message !== INCOMPLETE) {
                console.error('Decryption error:', err);
                throw new Error(INCOMPLETE);
            }
            throw err;
        } finally {
            activeLoads.delete(bytes);
        }

        if (state.factory) {
            restrictedDocs.set(pdf, bytes.length + ':' + state.factory.dict.get(PDFLib.PDFName.of('U')));
            if (notify) notifyRestrictions(pdf);
        }
        return pdf;
    }

    /**
     * Waits for a PDF.js loading task. PDF.js opens restricted PDFs by itself; this only
     * replaces its "No password given" error with a clear one.
     * @param {PDFDocumentLoadingTask} loadingTask
     * @returns {Promise<PDFDocumentProxy>}
     */
    async function openWithPdfJs(loadingTask) {
        try {
            return await loadingTask.promise;
        } catch (err) {
            throw err && err.name === 'PasswordException' ? new Error(NEEDS_PASSWORD) : err;
        }
    }

    /**
     * Tells the user, once per file and not again for each file of a batch, that the
     * output loses the restrictions.
     * Does nothing for a PDF that had none.
     * @param {PDFDocument|PDFDocumentProxy} pdf Result of load() or openWithPdfJs()
     */
    async function notifyRestrictions(pdf) {
        let key = restrictedDocs.get(pdf);
        if (!key && typeof pdf.getPermissions === 'function' && await pdf.getPermissions()) {
            key = pdf.fingerprints[0];
        }
        if (!key || notified.has(key)) return;

        const now = Date.now();
        if (now - lastNotice > NOTICE_GAP_MS && typeof window.showToast === 'function') {
            notified.add(key);
            window.showToast('info', NOTICE, 6000);
        }
        lastNotice = now;
    }

    /**
     * pdf-lib-with-encrypt decrypts, but gets several common cases wrong: escaped characters in
     * strings, unencrypted streams (cross references, XMP), per-stream filters and missing optional
     * entries. Its cipher code is only reachable from inside PDFDocument.load, so the parsers it
     * creates there are corrected. Loads that do not come from this file are left alone.
     */
    function hookParser() {
        const { PDFParser } = PDFLib;
        if (hookedParser === PDFParser) return;
        hookedParser = PDFParser;

        const create = PDFParser.forBytesWithOptions;
        PDFParser.forBytesWithOptions = function(bytes, parseSpeed, throwOnInvalid, capNumbers, factory) {
            const parser = create(bytes, parseSpeed, throwOnInvalid, capNumbers, factory);
            const state = activeLoads.get(bytes);
            if (state) {
                keepEncryptEntry(parser.context);
                if (factory) {
                    state.factory = factory;
                    correctDecryption(parser, state);
                } else {
                    prepareEncryptDict(parser, state);
                }
            }
            return parser;
        };
    }

    /**
     * pdf-lib only remembers the last trailer, but a linearized file may name its encryption
     * in the first one only. Missing that would treat the encrypted file as a plain one.
     */
    function keepEncryptEntry(context) {
        let info = context.trailerInfo;
        Object.defineProperty(context, 'trailerInfo', {
            configurable: true,
            enumerable: true,
            get: () => info,
            set: next => {
                if (info.Encrypt && !next.Encrypt) {
                    next.Encrypt = info.Encrypt;
                    next.ID = next.ID || info.ID;
                }
                info = next;
            }
        });
    }

    /** First pass: the file is parsed without decrypting, to read its encryption dictionary */
    function prepareEncryptDict(parser, state) {
        const { PDFName, PDFDict, PDFNumber, PDFArray } = PDFLib;
        const name = key => PDFName.of(key);
        const parse = parser.parseDocument;

        parser.parseDocument = async function() {
            const context = await parse.call(parser);
            const encrypt = context.lookup(context.trailerInfo.Encrypt);
            if (!encrypt) return context;
            if (!(encrypt instanceof PDFDict)) throw new Error(UNSUPPORTED);

            const dict = resolveDict(context, encrypt);
            const number = (source, key) => {
                const value = source instanceof PDFDict ? source.get(name(key)) : undefined;
                return value instanceof PDFNumber ? value.asNumber() : 0;
            };
            const version = number(dict, 'V');
            const streamFilter = dict.get(name('StmF')) || name('Identity');
            // Attachments under their own key would come out unreadable
            const attachmentFilter = dict.get(name('EFF')) || streamFilter;
            if (dict.get(name('Filter')) !== name('Standard') || ![1, 2, 4, 5].includes(version) ||
                ![2, 3, 4, 5, 6].includes(number(dict, 'R')) || attachmentFilter !== streamFilter) {
                throw new Error(UNSUPPORTED);
            }

            // Optional entries that pdf-lib-with-encrypt requires
            if (version >= 4 && !dict.has(name('CF'))) dict.set(name('CF'), context.obj({}));
            let keyBits = number(dict, 'Length');
            if (!keyBits && version === 4) {
                keyBits = number(dict.get(name('CF')).get(streamFilter), 'Length') || 128;
            }
            if (version === 5) keyBits = 256;
            if (keyBits && keyBits < 40) keyBits *= 8; // given in bytes
            dict.set(name('Length'), PDFNumber.of(keyBits || 40));
            if (!(context.lookup(context.trailerInfo.ID) instanceof PDFArray)) {
                context.trailerInfo.ID = context.obj([PDFLib.PDFHexString.of('')]);
            }

            context.trailerInfo.Encrypt = dict;
            state.context = context;
            return context;
        };
    }

    function resolveDict(context, source) {
        const copy = context.obj({});
        for (const [key, value] of source.entries()) {
            const resolved = context.lookup(value);
            copy.set(key, resolved instanceof PDFLib.PDFDict ? resolveDict(context, resolved) : resolved);
        }
        return copy;
    }

    /** Second pass: parses the file again, decrypting it. Object stream contents have a parser of their own. */
    function correctDecryption(parser, state) {
        const { PDFName, PDFNumber, PDFRef, PDFHexString, PDFRawStream, PDFInvalidObject } = PDFLib;
        const factory = state.factory;
        const { parseDocument, parseString, parseHexString, parseDict, parseDictOrStream } = parser;

        // Strings: decrypt the real bytes, and return them as hex so that nothing needs escaping
        const decryptString = (string, ref) => {
            const bytes = ref ? factory.createCipherTransform(ref.objectNumber, ref.generationNumber)
                .StringCipherConstructor().decryptBlock(string.asBytes(), true) : null;
            return bytes ? PDFHexString.of(Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')) : string;
        };
        parser.parseString = ref => decryptString(parseString.call(parser), ref);
        parser.parseHexString = ref => decryptString(parseHexString.call(parser), ref);

        // Without a direct Length pdf-lib searches for "endstream" and can cut off a final line
        // break byte, which in encrypted data is content
        parser.parseDict = ref => {
            const dict = parseDict.call(parser, ref);
            const length = dict.get(PDFName.of('Length'));
            const resolved = length instanceof PDFRef ? state.context.lookup(length) : undefined;
            if (resolved instanceof PDFNumber) dict.set(PDFName.of('Length'), resolved);
            return dict;
        };

        parser.cryptoFactory = null;
        parser.parseDictOrStream = ref => {
            const object = parseDictOrStream.call(parser, ref);
            if (!(object instanceof PDFRawStream) || !ref) return object;
            const cipher = getStreamCipher(factory, object.dict, ref);
            return cipher ? PDFRawStream.of(object.dict, cipher.decryptBlock(object.contents, true)) : object;
        };

        parser.parseDocument = async () => {
            const context = await parseDocument.call(parser);
            // pdf-lib keeps objects it cannot parse as raw bytes, which here are still encrypted
            if (context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFInvalidObject)) {
                throw new Error(INCOMPLETE);
            }
            const encrypt = context.trailerInfo.Encrypt;
            if (encrypt instanceof PDFRef) context.delete(encrypt);
            delete context.trailerInfo.Encrypt;
            return context;
        };
    }

    /** Returns the cipher of a stream, or null if the stream is not encrypted */
    function getStreamCipher(factory, dict, ref) {
        const { PDFName } = PDFLib;
        const type = dict.get(PDFName.of('Type'));
        if (type === PDFName.of('XRef')) return null;

        const ownFilter = takeCryptFilter(dict);
        if (ownFilter) {
            return factory.buildCipherConstructor(factory.cf, ownFilter, ref.objectNumber, ref.generationNumber,
                factory.encryptionKey)();
        }
        if (type === PDFName.of('Metadata') && factory.algorithm >= 4 && !factory.encryptMetadata) return null;
        return factory.createCipherTransform(ref.objectNumber, ref.generationNumber).StreamCipherConstructor();
    }

    /** Removes a /Crypt filter from a stream and returns the name of the crypt filter it selects */
    function takeCryptFilter(dict) {
        const { PDFName, PDFArray, PDFDict } = PDFLib;
        const FILTER = PDFName.of('Filter');
        const PARMS = PDFName.of('DecodeParms');
        const CRYPT = PDFName.of('Crypt');

        const filter = dict.get(FILTER);
        const parms = dict.get(PARMS);
        let cryptParms = parms;
        if (filter instanceof PDFArray) {
            const index = filter.asArray().indexOf(CRYPT);
            if (index < 0) return null;
            filter.remove(index);
            if (parms instanceof PDFArray) {
                cryptParms = parms.get(index);
                parms.remove(index);
            }
        } else if (filter === CRYPT) {
            dict.delete(FILTER);
            dict.delete(PARMS);
        } else {
            return null;
        }
        return (cryptParms instanceof PDFDict && cryptParms.get(PDFName.of('Name'))) || PDFName.of('Identity');
    }

    // Public API
    return {
        load,
        openWithPdfJs,
        notifyRestrictions
    };

})();

// Make PdfLoader globally available
window.PdfLoader = PdfLoader;

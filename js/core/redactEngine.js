/**
 * Redact PDF Engine
 * Permanently removes sensitive text and objects from PDF pages
 * 100% Client-Side, 100% Private
 *
 * Every redacted page is rebuilt from a flat image with the boxes burned in, and
 * everything the old page consisted of is removed from the file, not just covered.
 */
const RedactEngine = (function() {
    'use strict';

    const RENDER_SCALE = 2.0;
    const MAX_CANVAS_PIXELS = 32000000;
    const MAX_CANVAS_SIDE = 16000;

    // Only these document level entries are carried over. Everything else (XMP, bookmarks,
    // structure tree with ActualText, attachments, scripts, XFA, threads, private app data)
    // can repeat text of a redacted page, so it is dropped.
    const CATALOG_KEEP = ['Type', 'Version', 'Pages', 'PageLabels', 'PageLayout', 'ViewerPreferences',
        'Lang', 'OCProperties', 'OutputIntents', 'AcroForm'];
    const PAGE_TREE_KEEP = ['Type', 'Parent', 'Kids', 'Count', 'MediaBox', 'CropBox', 'Rotate'];
    const ACROFORM_KEEP = ['Fields', 'DR', 'DA', 'Q', 'NeedAppearances', 'CO'];
    const PAGE_DROP = ['B', 'PieceInfo', 'Metadata', 'AF'];

    /**
     * Applies permanent, irreversible redaction to a PDF page
     * @param {ArrayBuffer} pdfBuffer
     * @param {number} pageNumber 1-indexed page number
     * @param {Array<Object>} redactionBoxes Array of { xRatio, yRatio, widthRatio, heightRatio }
     * @returns {Promise<Uint8Array>} Redacted PDF bytes
     */
    async function redactPage(pdfBuffer, pageNumber, redactionBoxes) {
        return redactPages(pdfBuffer, { [pageNumber]: redactionBoxes });
    }

    /**
     * Applies permanent, irreversible redaction to one or more PDF pages
     * @param {ArrayBuffer} pdfBuffer
     * @param {Object} boxesByPage 1-indexed page number -> Array of { xRatio, yRatio, widthRatio, heightRatio },
     *                             ratios relative to the page as displayed by PDF.js (rotation included)
     * @returns {Promise<Uint8Array>} Redacted PDF bytes
     */
    async function redactPages(pdfBuffer, boxesByPage) {
        if (typeof pdfjsLib === 'undefined' || typeof PDFLib === 'undefined') {
            throw new Error('Required PDF libraries are not loaded');
        }

        // Safely extract bytes and clone independent copies so PDF.js worker transfer
        // does not detach the buffer required by pdf-lib
        let rawBytes;
        if (pdfBuffer instanceof Uint8Array) {
            rawBytes = pdfBuffer;
        } else if (pdfBuffer instanceof ArrayBuffer) {
            rawBytes = new Uint8Array(pdfBuffer);
        } else if (pdfBuffer && typeof pdfBuffer.arrayBuffer === 'function') {
            rawBytes = new Uint8Array(await pdfBuffer.arrayBuffer());
        } else {
            throw new Error('Invalid PDF data provided');
        }

        const requested = validateBoxes(boxesByPage);

        const pdfDoc = await PDFLib.PDFDocument.load(rawBytes.slice(), { ignoreEncryption: true, updateMetadata: false });
        if (pdfDoc.isEncrypted) {
            throw new Error('This PDF is password protected or has restrictions. Unlock it before redacting.');
        }

        const loadingTask = pdfjsLib.getDocument({ data: rawBytes.slice() });
        try {
            const pdf = await loadingTask.promise;
            const pages = pdfDoc.getPages();
            if (pdf.numPages !== pages.length) {
                throw new Error('The page structure of this PDF is damaged, so it cannot be redacted safely');
            }

            // Keyed by page object: a damaged or odd file may list the same page twice
            const targets = new Map();
            for (const [pageNumber, boxes] of requested) {
                if (pageNumber > pages.length) throw new Error('Page out of bounds');
                const page = pages[pageNumber - 1];
                const target = targets.get(page.ref) || { page: page, pageNumber: pageNumber, boxes: [] };
                target.boxes = target.boxes.concat(boxes);
                targets.set(page.ref, target);
            }
            addPagesSharingHiddenContent(pages, targets);

            // One page at a time, so only a single full size canvas is alive
            const replacements = [];
            for (const target of targets.values()) {
                const pdfPage = await pdf.getPage(target.pageNumber);
                replacements.push({
                    ref: target.page.ref,
                    node: await buildFlatPage(pdfDoc, pdfPage, target)
                });
                pdfPage.cleanup();
            }

            removeOldContent(pdfDoc, pages, replacements);
        } finally {
            await loadingTask.destroy();
        }

        return await pdfDoc.save({ addDefaultPage: false, updateFieldAppearances: false });
    }

    /** Returns [[pageNumber, clampedBoxes], ...]; refuses anything that would leave a box unapplied */
    function validateBoxes(boxesByPage) {
        const result = [];
        for (const key of Object.keys(boxesByPage || {})) {
            const pageNumber = Number(key);
            if (!Number.isInteger(pageNumber) || pageNumber < 1) throw new Error('Page out of bounds');
            if (!Array.isArray(boxesByPage[key])) throw new Error('Invalid redaction boxes for page ' + pageNumber);
            if (boxesByPage[key].length === 0) continue;

            result.push([pageNumber, boxesByPage[key].map(box => {
                const values = box ? [box.xRatio, box.yRatio, box.widthRatio, box.heightRatio] : [];
                const left = Math.max(0, values[0]);
                const top = Math.max(0, values[1]);
                const right = Math.min(1, values[0] + values[2]);
                const bottom = Math.min(1, values[1] + values[3]);
                if (values.length !== 4 || !values.every(Number.isFinite) || !(right > left) || !(bottom > top)) {
                    throw new Error('Invalid redaction box on page ' + pageNumber);
                }
                return { left: left, top: top, right: right, bottom: bottom };
            })]);
        }
        if (result.length === 0) throw new Error('No redaction boxes provided');
        return result;
    }

    /**
     * Pages cut from one larger page (left/right half) share its content and only differ in the
     * visible area. The redacted text would survive, cropped, in the sibling, so flatten that too.
     */
    function addPagesSharingHiddenContent(pages, targets) {
        const contentRefs = page => {
            const contents = page.node.get(PDFLib.PDFName.of('Contents'));
            const resolved = page.doc.context.lookup(contents);
            return resolved instanceof PDFLib.PDFArray ? [contents].concat(resolved.asArray()) : [contents];
        };
        const area = page => JSON.stringify([page.getMediaBox(), page.getCropBox()]);

        const redacted = Array.from(targets.values());
        pages.forEach((page, index) => {
            if (targets.has(page.ref)) return;
            const refs = contentRefs(page).filter(ref => ref instanceof PDFLib.PDFRef);
            if (refs.length && redacted.some(target =>
                contentRefs(target.page).some(ref => refs.includes(ref)) && area(target.page) !== area(page))) {
                targets.set(page.ref, { page: page, pageNumber: index + 1, boxes: [] });
            }
        });
    }

    /** Renders the page, burns the boxes in and returns a new page dictionary showing only that image */
    async function buildFlatPage(pdfDoc, pdfPage, target) {
        const context = pdfDoc.context;
        const base = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(
            RENDER_SCALE,
            Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height)),
            MAX_CANVAS_SIDE / Math.max(base.width, base.height)
        );
        const viewport = pdfPage.getViewport({ scale: scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('Could not render page ' + target.pageNumber);

        await pdfPage.render({ canvasContext: ctx, viewport: viewport }).promise;

        // Rounded outward to whole pixels so no sliver of the original survives at the edges
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#000000';
        for (const box of target.boxes) {
            const x = Math.floor(box.left * viewport.width);
            const y = Math.floor(box.top * viewport.height);
            ctx.fillRect(x, y,
                Math.ceil(box.right * viewport.width) - x,
                Math.ceil(box.bottom * viewport.height) - y);
        }

        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Could not render page ' + target.pageNumber);
        const image = await pdfDoc.embedPng(await blob.arrayBuffer());
        await image.embed();

        // Place the image through the inverse of the display transform. The page keeps its
        // coordinate system and rotation, so its displayed size and links into it stay right.
        const origin = viewport.convertToPdfPoint(0, canvas.height);
        const xAxis = viewport.convertToPdfPoint(canvas.width, canvas.height);
        const yAxis = viewport.convertToPdfPoint(0, 0);
        const matrix = [
            xAxis[0] - origin[0], xAxis[1] - origin[1],
            yAxis[0] - origin[0], yAxis[1] - origin[1],
            origin[0], origin[1]
        ].map(n => n.toFixed(4)).join(' ');
        canvas.width = canvas.height = 0;

        const page = context.obj({
            Type: 'Page',
            MediaBox: pdfPage.view.slice(),
            Rotate: pdfPage.rotate,
            Resources: { XObject: { Redacted: image.ref } },
            Contents: context.register(context.stream('q ' + matrix + ' cm /Redacted Do Q'))
        });
        const userUnit = target.page.node.lookup(PDFLib.PDFName.of('UserUnit'));
        if (userUnit instanceof PDFLib.PDFNumber) {
            page.set(PDFLib.PDFName.of('UserUnit'), PDFLib.PDFNumber.of(userUnit.asNumber()));
        }
        return page;
    }

    /**
     * Swaps in the flat pages and removes every trace of the old ones. pdf-lib writes all
     * indirect objects it has parsed, reachable or not, so leftovers are deleted explicitly.
     */
    function removeOldContent(pdfDoc, pages, replacements) {
        const context = pdfDoc.context;
        const catalog = pdfDoc.catalog;
        const name = key => PDFLib.PDFName.of(key);
        const redactedRefs = new Set(replacements.map(r => r.ref));
        const untouched = pages.filter(page => !redactedRefs.has(page.ref));
        const redacted = pages.filter(page => redactedRefs.has(page.ref));

        // Resources can be inherited from the page tree, which is cleaned below
        const treeNodes = new Set();
        for (const page of pages) {
            for (let node = page.node.Parent(); node && !treeNodes.has(node); node = node.Parent()) {
                treeNodes.add(node);
            }
            const resources = inherited(page.node, name('Resources'));
            if (resources) page.node.set(name('Resources'), resources);
        }
        for (const node of treeNodes) keepOnly(node, PAGE_TREE_KEEP);

        // Everything the redacted pages were made of
        const oldContent = new Set();
        for (const page of redacted) {
            walk(context, page.node, oldContent, (key, value) =>
                key === 'Parent' || key === 'P' || isPage(value) || treeNodes.has(value));
        }

        // Named destinations often repeat heading text: point links straight at the page instead
        const destinations = collectNamedDestinations(context, catalog);
        const annotationsOf = page => {
            const annots = page.node.lookup(name('Annots'));
            return annots instanceof PDFLib.PDFArray ? annots.asArray() : [];
        };
        const liveAnnotations = new Set();
        untouched.forEach(page => annotationsOf(page).forEach(a => liveAnnotations.add(context.lookup(a))));

        // Cut objects that other pages may still refer to (a missing object reads as null)
        const deleteRefs = [];
        for (const page of redacted) {
            for (const annot of annotationsOf(page)) {
                if (annot instanceof PDFLib.PDFRef && !liveAnnotations.has(context.lookup(annot))) deleteRefs.push(annot);
            }
        }
        collectStructureRefs(context, catalog.get(name('StructTreeRoot')), deleteRefs);

        pruneForm(context, catalog, liveAnnotations, deleteRefs);
        keepOnly(catalog, CATALOG_KEEP);
        for (const page of untouched) PAGE_DROP.forEach(key => page.node.delete(name(key)));

        deleteRefs.forEach(ref => context.delete(ref));
        for (const replacement of replacements) {
            replacement.node.set(name('Parent'), context.lookup(replacement.ref).get(name('Parent')));
            context.assign(replacement.ref, replacement.node);
        }
        delete context.trailerInfo.Info;
        delete context.trailerInfo.ID;

        for (const object of walk(context, context.trailerInfo.Root, new Set())) {
            if (!(object instanceof PDFLib.PDFDict)) continue;
            if (object.get(name('Subtype')) === name('Link')) resolveDestination(object, 'Dest', destinations);
            if (object.get(name('S')) === name('GoTo')) {
                resolveDestination(object, 'D', destinations);
                object.delete(name('SD'));
            }
        }

        // Pages commonly share one resource dictionary, which would keep the old page's
        // form XObjects, images and ActualText properties alive through the other pages
        for (const object of walk(context, context.trailerInfo.Root, new Set())) {
            pruneSharedResources(context, object, oldContent);
        }

        const reachable = new Set();
        walk(context, context.trailerInfo.Root, new Set(), null, reachable);
        for (const [ref] of context.enumerateIndirectObjects()) {
            if (!reachable.has(ref)) context.delete(ref);
        }
    }

    /** Collects all dictionaries, arrays and streams reachable from an object (a stream stands for its own dictionary) */
    function walk(context, root, seen, skip, seenRefs) {
        const stack = [root];
        while (stack.length) {
            let object = stack.pop();
            if (object instanceof PDFLib.PDFRef) {
                if (seenRefs) seenRefs.add(object);
                object = context.lookup(object);
            }
            const isStream = object instanceof PDFLib.PDFStream;
            if (!isStream && !(object instanceof PDFLib.PDFDict) && !(object instanceof PDFLib.PDFArray)) continue;
            if (seen.has(object)) continue;
            seen.add(object);

            if (object instanceof PDFLib.PDFArray) {
                for (const item of object.asArray()) {
                    if (!skip || !skip(null, context.lookup(item))) stack.push(item);
                }
            } else {
                for (const [key, value] of (isStream ? object.dict : object).entries()) {
                    if (!skip || !skip(key.decodeText(), context.lookup(value))) stack.push(value);
                }
            }
        }
        return seen;
    }

    function isPage(object) {
        return object instanceof PDFLib.PDFDict && object.get(PDFLib.PDFName.of('Type')) === PDFLib.PDFName.of('Page');
    }

    function keepOnly(dict, keys) {
        for (const key of dict.keys()) {
            if (!keys.includes(key.decodeText())) dict.delete(key);
        }
    }

    function inherited(node, key) {
        const seen = new Set();
        while (node && !seen.has(node)) {
            seen.add(node);
            if (node.get(key)) return node.get(key);
            node = node.lookup(PDFLib.PDFName.of('Parent'));
        }
        return undefined;
    }

    function textKey(object) {
        if (object instanceof PDFLib.PDFName) return object.decodeText();
        if (object instanceof PDFLib.PDFString || object instanceof PDFLib.PDFHexString) {
            return String.fromCharCode.apply(null, object.asBytes());
        }
        return null;
    }

    function collectNamedDestinations(context, catalog) {
        const name = key => PDFLib.PDFName.of(key);
        const found = new Map();
        const add = (key, value) => {
            let target = context.lookup(value);
            if (target instanceof PDFLib.PDFDict) target = target.lookup(name('D'));
            if (key !== null && target instanceof PDFLib.PDFArray) found.set(key, target);
        };

        const oldStyle = catalog.lookup(name('Dests'));
        if (oldStyle instanceof PDFLib.PDFDict) {
            for (const [key, value] of oldStyle.entries()) add(textKey(key), value);
        }
        const names = catalog.lookup(name('Names'));
        const tree = names instanceof PDFLib.PDFDict ? names.get(name('Dests')) : undefined;
        if (tree) {
            for (const node of walk(context, tree, new Set(), key => key !== null && key !== 'Kids')) {
                const pairs = node instanceof PDFLib.PDFDict ? node.lookup(name('Names')) : undefined;
                if (!(pairs instanceof PDFLib.PDFArray)) continue;
                for (let i = 0; i + 1 < pairs.size(); i += 2) add(textKey(pairs.lookup(i)), pairs.get(i + 1));
            }
        }
        return found;
    }

    function resolveDestination(dict, key, destinations) {
        const target = textKey(dict.lookup(PDFLib.PDFName.of(key)));
        if (target === null) return;
        if (destinations.has(target)) {
            dict.set(PDFLib.PDFName.of(key), destinations.get(target).clone());
        } else {
            dict.delete(PDFLib.PDFName.of(key));
        }
    }

    function collectStructureRefs(context, root, refs) {
        const seen = new Set();
        const stack = [root];
        while (stack.length) {
            const item = stack.pop();
            const object = context.lookup(item);
            if (!object || seen.has(object)) continue;
            seen.add(object);
            if (object instanceof PDFLib.PDFArray) {
                stack.push.apply(stack, object.asArray());
            } else if (object instanceof PDFLib.PDFDict && !isPage(object)) {
                if (item instanceof PDFLib.PDFRef) refs.push(item);
                stack.push(object.get(PDFLib.PDFName.of('K')));
            }
        }
    }

    /** Keeps only form fields that still have a widget on an untouched page */
    function pruneForm(context, catalog, liveAnnotations, deleteRefs) {
        const name = key => PDFLib.PDFName.of(key);
        const seen = new Map();

        const prune = item => {
            const field = context.lookup(item);
            if (!(field instanceof PDFLib.PDFDict)) return false;
            if (seen.has(field)) return seen.get(field);
            seen.set(field, false);

            let alive = liveAnnotations.has(field);
            const kids = field.lookup(name('Kids'));
            if (kids instanceof PDFLib.PDFArray) {
                const kept = kids.asArray().filter(prune);
                field.set(name('Kids'), context.obj(kept));
                alive = alive || kept.length > 0;
            }
            // The rewritten file breaks any signature, and its value names the signer
            if (inherited(field, name('FT')) === name('Sig')) field.delete(name('V'));
            seen.set(field, alive);
            if (!alive && item instanceof PDFLib.PDFRef) deleteRefs.push(item);
            return alive;
        };

        const form = catalog.lookup(name('AcroForm'));
        if (form instanceof PDFLib.PDFDict) {
            keepOnly(form, ACROFORM_KEEP);
            const fields = form.lookup(name('Fields'));
            const kept = fields instanceof PDFLib.PDFArray ? fields.asArray().filter(prune) : [];
            const order = form.lookup(name('CO'));
            if (order instanceof PDFLib.PDFArray) {
                form.set(name('CO'), context.obj(order.asArray().filter(ref => seen.get(context.lookup(ref)))));
            }
            const defaults = form.lookup(name('DR'));
            if (defaults instanceof PDFLib.PDFDict) {
                const fontsOnly = defaults.clone();
                keepOnly(fontsOnly, ['Font', 'Encoding']);
                form.set(name('DR'), fontsOnly);
            }
            if (kept.length) {
                form.set(name('Fields'), context.obj(kept));
            } else {
                catalog.delete(name('AcroForm'));
            }
        }

        // Widgets of a field that the form does not list still lead to their siblings
        for (const annot of liveAnnotations) {
            if (!(annot instanceof PDFLib.PDFDict) || annot.get(name('Subtype')) !== name('Widget')) continue;
            const chain = new Set();
            let top = annot;
            while (top.lookup(name('Parent')) instanceof PDFLib.PDFDict && !chain.has(top)) {
                chain.add(top);
                top = top.lookup(name('Parent'));
            }
            prune(top);
        }
    }

    /** Gives a page, form, pattern or Type3 font its own resources without unused entries of old content */
    function pruneSharedResources(context, object, oldContent) {
        const name = key => PDFLib.PDFName.of(key);
        const dict = object instanceof PDFLib.PDFStream ? object.dict : object;
        const resources = dict instanceof PDFLib.PDFDict ? dict.lookup(name('Resources')) : undefined;
        if (!(resources instanceof PDFLib.PDFDict)) return;

        // Inline dictionaries (ActualText lists) may be copied into every page, so those always count
        const isOld = value => value instanceof PDFLib.PDFDict || oldContent.has(context.lookup(value));
        const categories = resources.entries()
            .map(entry => [entry[0], context.lookup(entry[1])])
            .filter(entry => entry[1] instanceof PDFLib.PDFDict && entry[1].values().some(isOld));
        if (categories.length === 0) return;

        // Names used by the content, and by nested objects that borrow these resources
        const used = new Set();
        const scanned = new Set();
        const scan = item => {
            const source = context.lookup(item);
            if (!source || scanned.has(source)) return;
            scanned.add(source);
            if (source instanceof PDFLib.PDFArray) {
                source.asArray().forEach(scan);
            } else if (source instanceof PDFLib.PDFStream) {
                contentNames(source).forEach(key => used.add(key));
            }
        };
        const scanContentOf = holder => {
            if (holder instanceof PDFLib.PDFStream) {
                const subtype = holder.dict.get(name('Subtype'));
                if (subtype === name('Form') || holder.dict.has(name('PatternType'))) scan(holder);
            } else if (holder instanceof PDFLib.PDFDict) {
                if (isPage(holder)) {
                    scan(holder.get(name('Contents')));
                    const annots = holder.lookup(name('Annots'));
                    if (annots instanceof PDFLib.PDFArray) {
                        for (const annot of annots.asArray().map(a => context.lookup(a))) {
                            const looks = annot instanceof PDFLib.PDFDict ? annot.get(name('AP')) : undefined;
                            for (const look of looks ? walk(context, looks, new Set()) : []) {
                                if (look instanceof PDFLib.PDFStream && !look.dict.has(name('Resources'))) scanContentOf(look);
                            }
                        }
                    }
                }
                const glyphs = holder.lookup(name('CharProcs'));
                if (glyphs instanceof PDFLib.PDFDict) glyphs.values().forEach(scan);
            }
        };

        scanContentOf(object);
        for (let before = -1; before !== used.size;) {
            before = used.size;
            for (const category of resources.values().map(value => context.lookup(value))) {
                if (!(category instanceof PDFLib.PDFDict)) continue;
                for (const [key, value] of category.entries()) {
                    const child = context.lookup(value);
                    const childDict = child instanceof PDFLib.PDFStream ? child.dict : child;
                    if (used.has(key) && childDict instanceof PDFLib.PDFDict && !childDict.has(name('Resources'))) {
                        scanContentOf(child);
                    }
                }
            }
        }

        const own = resources.clone();
        for (const [key, category] of categories) {
            const kept = category.clone();
            for (const [entry, value] of category.entries()) {
                if (isOld(value) && !used.has(entry) && !entry.decodeText().startsWith('Default')) kept.delete(entry);
            }
            own.set(key, kept);
        }
        dict.set(name('Resources'), own);
    }

    function contentNames(stream) {
        let bytes;
        try {
            bytes = PDFLib.decodePDFRawStream(stream).decode();
        } catch (err) {
            throw new Error('A page shares unreadable content with a redacted page, so the redaction cannot be guaranteed');
        }
        let text = '';
        for (let i = 0; i < bytes.length; i += 32768) {
            text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
        }
        return (text.match(/\/[^\s\0()<>[\]{}\/%]+/g) || []).map(token => PDFLib.PDFName.of(token.slice(1)));
    }

    return {
        redactPage: redactPage,
        redactPages: redactPages
    };
})();

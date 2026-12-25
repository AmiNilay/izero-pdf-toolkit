/**
 * MergeEngine - PDF merging functionality using pdf-lib
 */

const MergeEngine = (function() {
    'use strict';

    const NUMBER_SIZE = 10;
    const NUMBER_MARGIN = 50;
    const MAX_BOOKMARK_DEPTH = 100; // Deeper ones only occur in damaged files

    /**
     * Merge multiple PDFs
     */
    async function mergePDFs(pdfFiles, options = {}) {
        const {
            pageSize = null, // If null, use first PDF's size; 'original' keeps every page as it is
            orientation = null, // 'portrait', 'landscape', or null
            addPageNumbers = false,
            pageNumberPosition = 'bottom-center',
            pageNumberFormat = 'Page {page} of {total}',
            onNotice = null // Called with a text about something the merged PDF could not keep
        } = options;

        const { PDFDocument, PDFName, StandardFonts } = window.PDFLib;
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

        const form = { dict: null, names: new Set() };
        const bookmarks = [];

        // Merge all PDFs
        for (let i = 0; i < pdfFiles.length; i++) {
            const file = pdfFiles[i];
            const arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            const pdf = await PdfLoader.load(arrayBuffer, { fileName: file.name });
            const findDest = createDestinationFinder(pdf);
            const ownBookmarks = readBookmarks(pdf, findDest);
            resolveLinks(pdf, findDest);
            const transforms = targetSize ? fitPages(pdf, targetSize) : new Map();
            const hadSignatures = removeSignatures(pdf);
            if (addPageNumbers) {
                pdf.getPages().forEach(({ node }) => isolateContent(node, getPageView(node).box));
            }
            const { copier, refs } = createCopier(pdf, mergedPdf);
            const lostCalculations = addFormFields(pdf, copier, form); // Changes fields, so before the pages
            const pages = copyAllPages(pdf, mergedPdf, copier, refs);
            bookmarks.push(...copyBookmarks(ownBookmarks, copier, transforms));
            if (onNotice && hadSignatures) {
                onNotice(`The digital signature in "${file.name}" is no longer valid after merging. Only its appearance was kept.`);
            }
            if (onNotice && lostCalculations) {
                onNotice(`Form fields in "${file.name}" were renamed because another file uses the same names. They no longer calculate automatically.`);
            }
            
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

        const { context, catalog } = mergedPdf;
        if (form.dict) catalog.set(PDFName.of('AcroForm'), context.register(form.dict));
        if (bookmarks.length > 0) {
            const outlines = context.obj({ Type: 'Outlines' });
            const ref = context.register(outlines);
            outlines.set(PDFName.of('Count'), context.obj(linkBookmarks(context, outlines, ref, bookmarks)));
            catalog.set(PDFName.of('Outlines'), ref);
        }

        window.showProgress(false);
        
        const pdfBytes = await mergedPdf.save();
        return pdfBytes;
    }

    /**
     * Copies objects of a PDF, each one only once. It knows where every page will be, while
     * PDFDocument.copyPages would make links between pages point to extra copies of them.
     */
    function createCopier(pdf, mergedPdf) {
        const copier = window.PDFLib.PDFObjectCopier.for(pdf.context, mergedPdf.context);
        const refs = pdf.getPages().map(page => {
            const ref = mergedPdf.context.nextRef();
            copier.traversedObjects.set(page.ref, ref);
            return ref;
        });
        return { copier, refs };
    }

    function copyAllPages(pdf, mergedPdf, copier, refs) {
        const { PDFPage } = window.PDFLib;
        return pdf.getPages().map((page, i) => {
            const node = copier.copy(page.node);
            mergedPdf.context.assign(refs[i], node);
            return PDFPage.of(node, refs[i], mergedPdf);
        });
    }

    /** Reads an entry a form field can inherit from its parents */
    function getFieldEntry(field, key) {
        const { PDFName, PDFDict } = window.PDFLib;
        const seen = new Set();
        while (field instanceof PDFDict && !seen.has(field)) {
            seen.add(field);
            const value = field.context.lookup(field.get(PDFName.of(key)));
            if (value) return value;
            field = field.context.lookup(field.get(PDFName.of('Parent')));
        }
        return undefined;
    }

    function getAcroForm(pdf) {
        const { PDFName, PDFDict } = window.PDFLib;
        const acroForm = pdf.context.lookup(pdf.catalog.get(PDFName.of('AcroForm')));
        return acroForm instanceof PDFDict ? acroForm : null;
    }

    const isText = object => object instanceof window.PDFLib.PDFString || object instanceof window.PDFLib.PDFHexString;

    /** Changes the "/Font size Tf" of a default appearance string (DA). change(name, size) returns both */
    function changeFont(appearance, change) {
        const { PDFName, PDFString } = window.PDFLib;
        const source = appearance instanceof PDFString
            ? appearance.asString() : appearance.decodeText().replace(/[\\()]/g, '\\$&');
        return PDFString.of(source.replace(/\/([^\s/]+)\s+([\d.]+)\s+Tf/g, (all, name, size) => {
            const [font, newSize] = change(PDFName.of(name), Number(size));
            return `${font} ${Number(newSize.toFixed(3))} Tf`;
        }));
    }

    /**
     * Merging breaks digital signatures, so signed fields leave the form. What they show stays
     * on the page as a stamp. Signature fields that are still empty can be signed later.
     * @returns {boolean} Whether there was a signature
     */
    function removeSignatures(pdf) {
        const { PDFName, PDFArray, PDFDict, PDFStream } = window.PDFLib;
        const { context } = pdf;
        const name = key => PDFName.of(key);
        const isSigned = field => getFieldEntry(field, 'FT') === name('Sig') && getFieldEntry(field, 'V') instanceof PDFDict;
        const seen = new Set();
        let found = false;

        // Takes signed fields out of a list, and groups that have nothing else in them
        const prune = (owner, key) => {
            const list = context.lookup(owner.get(name(key)));
            if (!(list instanceof PDFArray) || seen.has(owner)) return true;
            seen.add(owner);
            let removed = false;
            const kept = list.asArray().filter(item => {
                const field = context.lookup(item);
                if (!(field instanceof PDFDict)) return false;
                const keep = !isSigned(field) && prune(field, 'Kids');
                if (!keep) removed = true;
                return keep;
            });
            owner.set(name(key), context.obj(kept));
            if (removed) found = true;
            return !removed || kept.length > 0;
        };
        const acroForm = getAcroForm(pdf);
        if (acroForm) prune(acroForm, 'Fields');

        for (const { node } of pdf.getPages()) {
            const annots = context.lookup(node.get(name('Annots')));
            if (!(annots instanceof PDFArray)) continue;
            const signed = new Set(annots.asArray().filter(item => {
                const annot = context.lookup(item);
                return annot instanceof PDFDict && annot.get(name('Subtype')) === name('Widget') && isSigned(annot);
            }));
            if (signed.size === 0) continue;
            found = true;
            node.set(name('Annots'), context.obj(annots.asArray().filter(item => {
                if (!signed.has(item)) return true;
                const annot = context.lookup(item);
                const looks = context.lookup(annot.get(name('AP')));
                if (!(looks instanceof PDFDict) || !(context.lookup(looks.get(name('N'))) instanceof PDFStream)) return false;
                const keep = ['Type', 'Rect', 'AP', 'P', 'F', 'OC'].map(name);
                annot.keys().filter(key => !keep.includes(key)).forEach(key => annot.delete(key));
                annot.set(name('Subtype'), name('Stamp'));
                return true;
            })));
        }
        return found;
    }

    /** Everything a small object contains, to compare objects of two PDFs. Streams count as different. */
    function describe(object, context, depth = 0) {
        const { PDFArray, PDFDict, PDFStream } = window.PDFLib;
        const value = context.lookup(object);
        if (value instanceof PDFStream || depth > 5) return Symbol('different');
        const parts = value instanceof PDFDict ? value.entries().sort(([a], [b]) => String(a) < String(b) ? -1 : 1).flat()
            : value instanceof PDFArray ? value.asArray() : null;
        if (!parts) return String(value);
        const texts = parts.map(part => describe(part, context, depth + 1));
        return texts.find(text => typeof text === 'symbol') || `${value.constructor.name}(${texts.join(' ')})`;
    }

    /**
     * Adds the form fields of a PDF to the form of the merged one. Fields with a name that another
     * file already uses are renamed, because fields of the same name always share their value.
     * @param {Object} form Collects the merged form: { dict, names }
     * @returns {boolean} Whether calculations had to be left out
     */
    function addFormFields(pdf, copier, form) {
        const { PDFName, PDFArray, PDFDict, PDFBool, PDFHexString } = window.PDFLib;
        const { context } = pdf;
        const name = key => PDFName.of(key);
        const acroForm = getAcroForm(pdf);
        const list = acroForm && context.lookup(acroForm.get(name('Fields')));
        const roots = (list instanceof PDFArray ? list.asArray() : [])
            .filter(item => context.lookup(item) instanceof PDFDict)
            .map(item => item instanceof PDFDict ? context.register(item) : item);
        if (roots.length === 0) return false;

        const target = copier.dest;
        const isFirst = !form.dict;
        if (isFirst) form.dict = target.obj({ Fields: [] });

        // Fonts and other resources for typed text. The same name can mean another font here
        const resources = context.lookup(acroForm.get(name('DR')));
        const renamedFonts = new Map();
        if (resources instanceof PDFDict) {
            if (!form.dict.has(name('DR'))) form.dict.set(name('DR'), target.obj({}));
            const merged = form.dict.get(name('DR'));
            for (const [kind, value] of resources.entries()) {
                const source = context.lookup(value);
                if (!(source instanceof PDFDict)) {
                    if (!merged.has(kind)) merged.set(kind, copier.copy(source));
                    continue;
                }
                if (!(merged.get(kind) instanceof PDFDict)) merged.set(kind, target.obj({}));
                const group = merged.get(kind);
                for (const [key, item] of source.entries()) {
                    let free = key;
                    if (group.has(key)) {
                        if (kind !== name('Font') || describe(item, context) === describe(group.get(key), target)) continue;
                        for (let n = 2; group.has(free) || source.has(free); n++) free = name(`${key.decodeText()}_${n}`);
                        renamedFonts.set(key, free);
                    }
                    group.set(free, copier.copy(item));
                }
            }
        }

        // Defaults of the whole form: those of later files move to their fields
        const defaults = { DA: context.lookup(acroForm.get(name('DA'))), Q: context.lookup(acroForm.get(name('Q'))) };
        for (const key in defaults) {
            if (!defaults[key]) continue;
            if (isFirst) form.dict.set(name(key), copier.copy(defaults[key]));
            else roots.map(root => context.lookup(root)).filter(root => !root.has(name(key)))
                .forEach(root => root.set(name(key), defaults[key]));
        }
        if (context.lookup(acroForm.get(name('NeedAppearances'))) === PDFBool.True) {
            form.dict.set(name('NeedAppearances'), PDFBool.True);
        }

        const pageRefs = new Set(pdf.getPages().map(page => page.ref));
        const fields = new Set();
        const visit = field => {
            if (!(field instanceof PDFDict) || fields.has(field)) return;
            fields.add(field);
            const appearance = context.lookup(field.get(name('DA')));
            if (renamedFonts.size > 0 && isText(appearance)) {
                field.set(name('DA'), changeFont(appearance, (font, size) => [renamedFonts.get(font) || font, size]));
            }
            // A page that is no longer in the PDF would be copied with the field
            if (field.has(name('P')) && !pageRefs.has(field.get(name('P')))) field.delete(name('P'));
            const kids = context.lookup(field.get(name('Kids')));
            if (kids instanceof PDFArray) kids.asArray().forEach(kid => visit(context.lookup(kid)));
        };
        roots.forEach(root => visit(context.lookup(root)));

        const getName = root => {
            const title = context.lookup(context.lookup(root).get(name('T')));
            return isText(title) ? title.decodeText() : '';
        };
        const ownNames = new Set(roots.map(getName).filter(Boolean));
        const newNames = new Map();
        for (const own of ownNames) {
            let free = own;
            for (let n = 2; form.names.has(free) || (free !== own && ownNames.has(free)); n++) free = `${own}_${n}`;
            newNames.set(own, free);
        }
        let isRenamed = false;
        const merged = form.dict.get(name('Fields'));
        for (const root of roots) {
            const own = getName(root);
            if (own && newNames.get(own) !== own) {
                isRenamed = true;
                context.lookup(root).set(name('T'), PDFHexString.fromText(newNames.get(own)));
            }
            merged.push(copier.copy(root));
        }
        newNames.forEach(value => form.names.add(value));

        // Calculations find fields by name, so after renaming they would use values of another file
        const order = context.lookup(acroForm.get(name('CO')));
        const calculated = (order instanceof PDFArray ? order.asArray() : []).filter(item => fields.has(context.lookup(item)));
        if (calculated.length === 0 || isRenamed) return calculated.length > 0;
        if (!form.dict.has(name('CO'))) form.dict.set(name('CO'), target.obj([]));
        calculated.forEach(item => form.dict.get(name('CO')).push(copier.copy(item)));
        return false;
    }

    /**
     * Names of destinations only have a meaning within their own PDF.
     * @returns {Function} Gives the [page /View ...] array for a destination or its name, or null
     */
    function createDestinationFinder(pdf) {
        const { PDFName, PDFArray, PDFDict, PDFNumber } = window.PDFLib;
        const { context, catalog } = pdf;
        const read = (dict, key) => context.lookup(dict.get(PDFName.of(key)));
        const pageRefs = pdf.getPages().map(page => page.ref);
        const knownRefs = new Set(pageRefs);
        const toKey = value => Array.from(value.asBytes(), byte => String.fromCharCode(byte)).join('');
        const named = new Map();
        const oldNames = read(catalog, 'Dests');
        if (oldNames instanceof PDFDict) oldNames.entries().forEach(([key, value]) => named.set(toKey(key), value));
        const nameTrees = read(catalog, 'Names');
        const nodes = new Set(nameTrees instanceof PDFDict ? [read(nameTrees, 'Dests')] : []);
        for (const node of nodes) { // Also visits what is added on the way
            if (!(node instanceof PDFDict)) continue;
            const [names, kids] = [read(node, 'Names'), read(node, 'Kids')];
            if (names instanceof PDFArray) {
                for (let i = 0; i + 1 < names.size(); i += 2) {
                    const key = context.lookup(names.get(i));
                    if (isText(key)) named.set(toKey(key), names.get(i + 1));
                }
            }
            if (kids instanceof PDFArray) kids.asArray().forEach(kid => nodes.add(context.lookup(kid)));
        }

        return value => {
            let dest = context.lookup(value);
            if (isText(dest) || dest instanceof PDFName) dest = context.lookup(named.get(toKey(dest)));
            if (dest instanceof PDFDict) dest = read(dest, 'D');
            if (!(dest instanceof PDFArray) || dest.size() === 0) return null;
            const [first, ...view] = dest.asArray();
            const page = first instanceof PDFNumber ? pageRefs[first.asNumber()] : first;
            if (!knownRefs.has(page)) return null;
            return context.obj([page, ...(view.length > 0 ? view : [PDFName.of('Fit')])]);
        };
    }

    /** Every place of an annotation that can hold a destination: [dictionary, key], also in chained actions */
    function getJumps(annot) {
        const { PDFName, PDFArray, PDFDict } = window.PDFLib;
        const { context } = annot;
        const jumps = [[annot, PDFName.of('Dest')]];
        const actions = new Set([context.lookup(annot.get(PDFName.of('A')))]);
        for (const action of actions) { // Also visits what is added on the way
            if (action instanceof PDFArray) action.asArray().forEach(item => actions.add(context.lookup(item)));
            if (!(action instanceof PDFDict)) continue;
            if (context.lookup(action.get(PDFName.of('S'))) === PDFName.of('GoTo')) jumps.push([action, PDFName.of('D')]);
            actions.add(context.lookup(action.get(PDFName.of('Next'))));
        }
        return jumps;
    }

    /**
     * Makes links point to pages instead of names or page numbers, which would be lost or mean
     * another file's page after merging. Links that lead nowhere lose their destination.
     */
    function resolveLinks(pdf, findDest) {
        const { PDFName, PDFArray, PDFDict } = window.PDFLib;
        const { context } = pdf;
        for (const { node } of pdf.getPages()) {
            const annots = context.lookup(node.get(PDFName.of('Annots')));
            if (!(annots instanceof PDFArray)) continue;
            for (const item of annots.asArray()) {
                const annot = context.lookup(item);
                if (!(annot instanceof PDFDict)) continue;
                for (const [owner, key] of getJumps(annot)) {
                    if (!owner.has(key)) continue;
                    const dest = findDest(owner.get(key));
                    if (dest) owner.set(key, dest);
                    else owner.delete(key);
                }
            }
        }
    }

    /**
     * Reads the bookmarks of a PDF, with named destinations resolved
     * @returns {Array<{dict, dest, action, isOpen, children}>}
     */
    function readBookmarks(pdf, findDest) {
        const { PDFName, PDFDict, PDFNumber } = window.PDFLib;
        const { context, catalog } = pdf;
        const read = (dict, key) => context.lookup(dict.get(PDFName.of(key)));
        const outlines = read(catalog, 'Outlines');
        if (!(outlines instanceof PDFDict)) return [];

        const seen = new Set();
        const readItems = (parent, depth) => {
            const items = [];
            let dict = depth < MAX_BOOKMARK_DEPTH ? read(parent, 'First') : null;
            while (dict instanceof PDFDict && !seen.has(dict)) {
                seen.add(dict);
                const action = read(dict, 'A');
                const hasAction = action instanceof PDFDict;
                const isGoTo = hasAction && read(action, 'S') === PDFName.of('GoTo');
                const count = read(dict, 'Count');
                items.push({
                    dict,
                    dest: findDest(dict.get(PDFName.of('Dest'))) || (isGoTo ? findDest(action.get(PDFName.of('D'))) : null),
                    action: hasAction && !isGoTo ? action : null,
                    isOpen: count instanceof PDFNumber && count.asNumber() > 0,
                    children: readItems(dict, depth + 1)
                });
                dict = read(dict, 'Next');
            }
            return items;
        };
        return readItems(outlines, 0);
    }

    /** Copies bookmarks to the merged PDF. linkBookmarks connects them once all files are read. */
    function copyBookmarks(items, copier, transforms) {
        const { PDFName, PDFHexString } = window.PDFLib;
        return items.map(({ dict, dest, action, isOpen, children }) => {
            const { context } = dict;
            const title = context.lookup(dict.get(PDFName.of('Title')));
            const copy = copier.dest.obj({ Title: isText(title) ? title.clone() : PDFHexString.fromText('') });
            for (const key of ['C', 'F']) {
                const value = context.lookup(dict.get(PDFName.of(key)));
                if (value) copy.set(PDFName.of(key), copier.copy(value));
            }
            if (dest) copy.set(PDFName.of('Dest'), copier.copy(moveDestination(context, dest, transforms)));
            else if (action) copy.set(PDFName.of('A'), copier.copy(action));
            return { dict: copy, isOpen, children: copyBookmarks(children, copier, transforms) };
        });
    }

    /** Connects bookmarks with their parent and each other. Returns how many are visible when it is open. */
    function linkBookmarks(context, parent, parentRef, items) {
        const { PDFName } = window.PDFLib;
        const refs = items.map(({ dict }) => context.register(dict));
        let visible = items.length;
        items.forEach(({ dict, isOpen, children }, i) => {
            dict.set(PDFName.of('Parent'), parentRef);
            if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1]);
            if (i < refs.length - 1) dict.set(PDFName.of('Next'), refs[i + 1]);
            if (children.length === 0) return;
            const inside = linkBookmarks(context, dict, refs[i], children);
            dict.set(PDFName.of('Count'), context.obj(isOpen ? inside : -inside));
            if (isOpen) visible += inside;
        });
        parent.set(PDFName.of('First'), refs[0]);
        parent.set(PDFName.of('Last'), refs[refs.length - 1]);
        return visible;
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
     * Returns how the others were changed: page ref -> { scale, x, y }
     */
    function fitPages(pdf, targetSize) {
        const { PDFName } = window.PDFLib;
        const [shortSide, longSide] = [...targetSize].sort((a, b) => a - b);
        const transforms = new Map();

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
        return transforms;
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

    /** map(value, index) for the numbers of an array that may be nested or indirect */
    function mapNumbers(context, array, map) {
        const { PDFArray, PDFNumber } = window.PDFLib;
        return context.obj(array.asArray().map((item, i) => {
            const value = context.lookup(item);
            if (value instanceof PDFArray) return mapNumbers(context, value, map);
            return value instanceof PDFNumber ? map(value.asNumber(), i) : item;
        }));
    }

    /** The same place on a page changed by fitPages */
    function moveDestination(context, dest, transforms) {
        const target = transforms.get(dest.get(0));
        if (!target) return dest;
        // [page /XYZ left top zoom], [page /FitH top], [page /FitV left], [page /FitR left bottom right top]
        const axes = { XYZ: 'xy', FitH: 'y', FitBH: 'y', FitV: 'x', FitBV: 'x', FitR: 'xyxy' }[
            String(dest.get(1)).slice(1)] || '';
        return mapNumbers(context, dest, (value, i) => {
            const axis = axes[i - 2];
            return axis ? value * target.scale + target[axis] : value;
        });
    }

    /**
     * Moves links, form fields and comments, and the places links jump to, along with the content
     */
    function transformAnnotations(pdf, transforms) {
        const { PDFName, PDFArray, PDFDict } = window.PDFLib;
        const { context } = pdf;
        const name = key => PDFName.of(key);
        const acroForm = getAcroForm(pdf);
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
                        annot.set(name(key), mapNumbers(context, points, (value, i) => value * scale + (i % 2 ? y : x)));
                    }
                    const inset = context.lookup(annot.get(name('RD')));
                    if (inset instanceof PDFArray) annot.set(name('RD'), mapNumbers(context, inset, value => value * scale));

                    // Text typed into a field later has to fit the new size too
                    const appearance = annot.get(name('Subtype')) === name('Widget') &&
                        (getFieldEntry(annot, 'DA') || (acroForm && getFieldEntry(acroForm, 'DA')));
                    if (isText(appearance)) annot.set(name('DA'), changeFont(appearance, (font, size) => [font, size * scale]));
                }

                for (const [owner, key] of getJumps(annot)) {
                    const dest = context.lookup(owner.get(key));
                    if (!(dest instanceof PDFArray) || retargeted.has(owner)) continue;
                    retargeted.add(owner);
                    owner.set(key, moveDestination(context, dest, transforms));
                }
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
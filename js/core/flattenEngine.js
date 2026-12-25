/**
 * iZeroPDF - Form & Annotation Flattening Engine
 * 100% Client-Side PDF Form Freezing
 *
 * What a viewer shows for each form field and annotation (its "appearance") is drawn into the
 * page content, and the field or annotation itself is removed. Links are kept.
 */

const FlattenEngine = (function() {
    'use strict';

    const HIDDEN_FLAGS = 2 | 32; // Hidden, NoView
    const FIELD_FLAG = {
        MULTILINE: 1 << 12, PASSWORD: 1 << 13, RADIO: 1 << 15, PUSH_BUTTON: 1 << 16, COMBO: 1 << 17, COMB: 1 << 24
    };
    const ANNOTATION_LABELS = {
        Text: 'Note', FreeText: 'Text Box', Line: 'Line', Square: 'Rectangle', Circle: 'Ellipse',
        Polygon: 'Polygon', PolyLine: 'Connected Lines', Highlight: 'Highlight', Underline: 'Underline',
        Squiggly: 'Squiggly Underline', StrikeOut: 'Strikethrough', Stamp: 'Stamp', Caret: 'Insertion Mark',
        Ink: 'Freehand Drawing', FileAttachment: 'File Attachment', Sound: 'Sound', Movie: 'Movie',
        Screen: 'Media', RichMedia: 'Media', Redact: 'Redaction Mark', Watermark: 'Watermark', '3D': '3D Model'
    };
    const ATTACHMENT_TYPES = ['FileAttachment', 'Sound', 'Movie', 'Screen', 'RichMedia', '3D'];
    const XFA_ONLY = 'This PDF is a dynamic XFA form, which only Adobe Acrobat can display, so it cannot be flattened. ' +
        'Print it to a new PDF from Acrobat first.';
    const TEXT_IMAGE_SCALE = 4;
    const MAX_CANVAS_PIXELS = 16000000;

    const name = key => PDFLib.PDFName.of(key);

    /**
     * Inspects a PDF and retrieves form fields and interactive annotations.
     * @param {File|ArrayBuffer} file 
     * @returns {Promise<Object>}
     */
    async function inspectPdfForms(file) {
        const pdfDoc = await loadPdf(file);
        const pages = pdfDoc.getPages();
        const form = getForm(pdfDoc);

        const annotations = [];
        const widgets = [];
        let popupTexts = 0;
        pages.forEach((page, index) => {
            for (const { dict, subtype } of readAnnotations(page.node)) {
                if (subtype === 'Widget') widgets.push(dict);
                if (!isFlattenable(subtype) || subtype === 'Widget') continue;
                if (hasPopupText(dict, subtype)) popupTexts++;
                if (isHidden(dict)) continue;
                annotations.push({
                    page: index + 1,
                    type: ANNOTATION_LABELS[subtype] || subtype || 'Annotation',
                    value: toText(dict.lookup(name('Contents')))
                });
            }
        });

        const fields = collectFields(form, widgets).map(field => ({
            name: getFieldName(field) || 'Unnamed Field',
            type: getFieldType(field).label,
            value: describeValue(field)
        }));

        return {
            pageCount: pages.length,
            fieldCount: fields.length,
            hasForm: fields.length > 0,
            fields: fields,
            annotations: annotations,
            popupTexts: popupTexts,
            signed: hasSignature(pdfDoc, form, widgets)
        };
    }

    /**
     * Flattens all AcroForms and annotations into permanent, non-editable vectors.
     * @param {File|ArrayBuffer} file
     * @returns {Promise<Uint8Array>}
     */
    async function flattenPdf(file) {
        const { bytes, report } = await flattenWithReport(file);
        const warnings = describeWarnings(report);
        if (warnings.length) {
            console.warn('Flattened with warnings:', file.name || '', warnings);
            if (typeof window.showToast === 'function') {
                window.showToast('warning', (file.name ? file.name + ': ' : '') + warnings.join(' '), 8000);
            }
        }
        return bytes;
    }

    /**
     * Same as flattenPdf, but also tells what was done. Throws if anything visible fails to flatten.
     * @param {File|ArrayBuffer} file
     * @returns {Promise<{bytes: Uint8Array, report: Object}>} See describeWarnings for the report
     */
    async function flattenWithReport(file) {
        const pdfDoc = await loadPdf(file);
        const context = pdfDoc.context;
        const form = getForm(pdfDoc);
        const pages = pdfDoc.getPages();

        const report = {
            fieldCount: 0,       // Form fields drawn into a page
            annotationCount: 0,  // Annotations drawn into a page
            hiddenCount: 0,      // Not shown on screen, so removed without drawing
            popupTexts: 0,       // Comments whose text only shows in a pop-up
            attachments: 0,      // Attached files or media removed
            notDrawn: [],        // { page, type } of annotations that do not say what they look like
            unplacedFields: [],  // Names of filled in fields that are on no page
            signed: false
        };

        const removed = new Set();
        const widgets = [];
        const drawnFields = new Set();
        const fonts = new Map();

        for (let index = 0; index < pages.length; index++) {
            const node = pages[index].node;
            const kept = [];
            const drawings = [];

            for (const { item, dict, subtype } of readAnnotations(node)) {
                if (!isFlattenable(subtype)) {
                    if (subtype !== 'Popup') kept.push(item);
                    else removed.add(dict);
                    continue;
                }
                removed.add(dict);
                const isWidget = subtype === 'Widget';
                if (isWidget) widgets.push(dict);
                if (hasPopupText(dict, subtype)) report.popupTexts++;
                if (ATTACHMENT_TYPES.includes(subtype)) report.attachments++;

                const type = isWidget ? getFieldType(dict).label : ANNOTATION_LABELS[subtype] || subtype || 'Annotation';
                if (isHidden(dict)) {
                    report.hiddenCount++;
                    continue;
                }

                let drawing;
                try {
                    const env = { pdfDoc, context, form, fonts };
                    drawing = isWidget ? await getWidgetDrawing(env, dict) : await getAnnotationDrawing(env, dict, subtype);
                } catch (err) {
                    console.error('Flatten error:', err);
                    const label = (isWidget && getFieldName(getFieldNode(dict))) || type;
                    throw new Error(`"${label}" on page ${index + 1} could not be flattened (${err.message}). No file was created.`);
                }

                if (drawing) {
                    drawings.push({ ...drawing, layer: dict.get(name('OC')) });
                    if (!isWidget) report.annotationCount++;
                } else if (!isWidget) {
                    report.notDrawn.push({ page: index + 1, type: type });
                }
                if (isWidget) drawnFields.add(getFieldNode(dict));
            }

            if (drawings.length) drawOnPage(context, node, drawings);
            if (kept.length) node.set(name('Annots'), context.obj(kept));
            else node.delete(name('Annots'));
        }

        const fields = collectFields(form, widgets);
        const onPages = new Set(widgets.map(getFieldNode));
        report.fieldCount = drawnFields.size;
        report.signed = hasSignature(pdfDoc, form, widgets);
        report.unplacedFields = fields
            .filter(field => !onPages.has(field) && ['Tx', 'Ch'].includes(getFieldType(field).kind) && describeValue(field))
            .map(field => getFieldName(field) || 'Unnamed Field');

        removeInteractiveObjects(pdfDoc, form, removed);
        const bytes = await pdfDoc.save({ addDefaultPage: false, updateFieldAppearances: false });
        return { bytes, report };
    }

    /**
     * What the user should know about a flattened file.
     * @param {Object} report From flattenWithReport
     * @returns {Array<string>}
     */
    function describeWarnings(report) {
        const warnings = [];
        const count = (n, one, many) => n === 1 ? '1 ' + one : n + ' ' + many;

        if (report.signed) {
            warnings.push('This PDF was digitally signed. The signature is now only a picture and is no longer valid.');
        }
        if (report.notDrawn.length) {
            const list = Array.from(new Set(report.notDrawn.map(item => `${item.type}, page ${item.page}`)));
            const shown = list.slice(0, 5).join('; ') + (list.length > 5 ? `; and ${list.length - 5} more` : '');
            warnings.push(count(report.notDrawn.length, 'annotation contains', 'annotations contain') +
                ` no drawing and could not be shown on the page, so removed: ${shown}.`);
        }
        if (report.popupTexts) {
            warnings.push(count(report.popupTexts, 'comment has', 'comments have') +
                ' pop-up text. Only the mark on the page was kept; the pop-up text was removed.');
        }
        if (report.attachments) {
            warnings.push(count(report.attachments, 'attached file or media item was', 'attached files or media items were') + ' removed.');
        }
        if (report.unplacedFields.length) {
            warnings.push('Filled in, but not placed on any page, so removed: ' + report.unplacedFields.slice(0, 5).join(', ') +
                (report.unplacedFields.length > 5 ? ` and ${report.unplacedFields.length - 5} more` : '') + '.');
        }
        if (report.hiddenCount) {
            warnings.push(count(report.hiddenCount, 'hidden item was', 'hidden items were') + ' removed without being shown.');
        }
        return warnings;
    }

    // ------------------------------------------------------------------
    // Reading the document
    // ------------------------------------------------------------------

    async function loadPdf(file) {
        const arrayBuffer = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
        const pdfDoc = await PdfLoader.load(arrayBuffer);
        const form = getForm(pdfDoc);
        const fields = form && form.lookup(name('Fields'));
        if (String(pdfDoc.catalog.lookup(name('NeedsRendering'))) === 'true' ||
            (form && form.has(name('XFA')) && !(fields instanceof PDFLib.PDFArray && fields.size()))) {
            throw new Error(XFA_ONLY);
        }
        return pdfDoc;
    }

    function getForm(pdfDoc) {
        const form = pdfDoc.catalog.lookup(name('AcroForm'));
        return form instanceof PDFLib.PDFDict ? form : null;
    }

    /** Returns the readable annotations of a page as { item, dict, subtype }; item is the reference to dict, if it has one */
    function readAnnotations(node) {
        const annots = node.lookup(name('Annots'));
        if (!(annots instanceof PDFLib.PDFArray)) return [];
        return annots.asArray().map(item => {
            const dict = node.context.lookup(item);
            if (!(dict instanceof PDFLib.PDFDict)) return null;
            const subtype = dict.lookup(name('Subtype'));
            return { item, dict, subtype: subtype instanceof PDFLib.PDFName ? subtype.decodeText() : '' };
        }).filter(Boolean);
    }

    /** Links stay clickable. Pop-ups are only the windows of other annotations. */
    function isFlattenable(subtype) {
        return subtype !== 'Link' && subtype !== 'Popup';
    }

    function isHidden(dict) {
        return (toNumber(dict.lookup(name('F'))) & HIDDEN_FLAGS) !== 0;
    }

    function hasPopupText(dict, subtype) {
        return subtype !== 'Widget' && subtype !== 'FreeText' && toText(dict.lookup(name('Contents'))).trim() !== '';
    }

    function toNumber(object, fallback = 0) {
        return object instanceof PDFLib.PDFNumber ? object.asNumber() : fallback;
    }

    /** Returns the numbers of an array, or null if it is not a list of (at least minLength) numbers */
    function toNumbers(object, minLength = 1) {
        if (!(object instanceof PDFLib.PDFArray) || object.size() < minLength) return null;
        const numbers = object.asArray().map((_, i) => toNumber(object.lookup(i), NaN));
        return numbers.every(Number.isFinite) ? numbers : null;
    }

    function toText(object) {
        if (object instanceof PDFLib.PDFString || object instanceof PDFLib.PDFHexString || object instanceof PDFLib.PDFName) {
            return object.decodeText();
        }
        if (object instanceof PDFLib.PDFRawStream) { // Long texts may be stored as a stream
            const bytes = PDFLib.decodePDFRawStream(object).decode();
            return PDFLib.PDFHexString.of(Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')).decodeText();
        }
        return '';
    }

    /** Looks an entry up in a field, its parents, and optionally the form's defaults */
    function inherited(dict, key, form) {
        const seen = new Set();
        while (dict instanceof PDFLib.PDFDict && !seen.has(dict)) {
            seen.add(dict);
            const value = dict.lookup(name(key));
            if (value !== undefined) return value;
            dict = dict.lookup(name('Parent'));
        }
        return form ? form.lookup(name(key)) : undefined;
    }

    /** A field with several widgets keeps its name in their parent */
    function getFieldNode(widget) {
        const parent = widget.lookup(name('Parent'));
        return !widget.has(name('T')) && parent instanceof PDFLib.PDFDict ? parent : widget;
    }

    function getFieldName(field) {
        const parts = [];
        const seen = new Set();
        while (field instanceof PDFLib.PDFDict && !seen.has(field)) {
            seen.add(field);
            if (field.has(name('T'))) parts.unshift(toText(field.lookup(name('T'))));
            field = field.lookup(name('Parent'));
        }
        return parts.join('.');
    }

    function getFieldType(field) {
        const kind = toText(inherited(field, 'FT'));
        const flags = toNumber(inherited(field, 'Ff'));
        let label = 'Form Element';
        if (kind === 'Tx') label = 'Text Field';
        else if (kind === 'Ch') label = flags & FIELD_FLAG.COMBO ? 'Dropdown' : 'Option List';
        else if (kind === 'Sig') label = 'Signature';
        else if (kind === 'Btn') {
            label = flags & FIELD_FLAG.PUSH_BUTTON ? 'Button' : flags & FIELD_FLAG.RADIO ? 'Radio Group' : 'Checkbox';
        }
        return { kind, flags, label };
    }

    /** Returns the fields of the form, and those of widgets the form does not list */
    function collectFields(form, widgets) {
        const fields = new Set();
        const seen = new Set();
        const roots = form ? form.lookup(name('Fields')) : undefined;
        const stack = [];
        const pushAll = array => {
            for (let i = array.size() - 1; i >= 0; i--) stack.push(array.lookup(i));
        };
        if (roots instanceof PDFLib.PDFArray) pushAll(roots);

        while (stack.length) {
            const field = stack.pop();
            if (!(field instanceof PDFLib.PDFDict) || seen.has(field)) continue;
            seen.add(field);
            const kids = field.lookup(name('Kids'));
            const hasSubfields = kids instanceof PDFLib.PDFArray && kids.asArray().some((_, i) => {
                const kid = kids.lookup(i);
                return kid instanceof PDFLib.PDFDict && kid.has(name('T'));
            });
            if (hasSubfields) pushAll(kids);
            else fields.add(field);
        }
        widgets.forEach(widget => fields.add(getFieldNode(widget)));
        return Array.from(fields);
    }

    function hasSignature(pdfDoc, form, widgets) {
        return pdfDoc.catalog.has(name('Perms')) || collectFields(form, widgets).some(field =>
            getFieldType(field).kind === 'Sig' && inherited(field, 'V') instanceof PDFLib.PDFDict);
    }

    /** Returns { labels, selected } of a dropdown or list, as shown to the user */
    function getChoices(field) {
        const labels = [];
        const byValue = new Map();
        const options = inherited(field, 'Opt');
        if (options instanceof PDFLib.PDFArray) {
            for (let i = 0; i < options.size(); i++) {
                const option = options.lookup(i);
                const isPair = option instanceof PDFLib.PDFArray;
                const label = toText(isPair ? option.lookup(option.size() - 1) : option);
                labels.push(label);
                byValue.set(toText(isPair ? option.lookup(0) : option), label);
            }
        }
        const value = inherited(field, 'V');
        const values = value instanceof PDFLib.PDFArray ? value.asArray().map((_, i) => toText(value.lookup(i))) : [toText(value)];
        const selected = values.filter(text => text !== '').map(text => byValue.has(text) ? byValue.get(text) : text);
        return { labels, selected };
    }

    function getFieldText(field, type) {
        if (type.kind === 'Ch') return getChoices(field).selected.join(', ');
        const text = toText(inherited(field, 'V'));
        return type.flags & FIELD_FLAG.PASSWORD ? '*'.repeat(text.length) : text;
    }

    function describeValue(field) {
        const type = getFieldType(field);
        if (type.kind === 'Tx' || type.kind === 'Ch') return getFieldText(field, type);
        if (type.kind === 'Sig') {
            const signature = inherited(field, 'V');
            if (!(signature instanceof PDFLib.PDFDict)) return 'Not signed';
            const signer = toText(signature.lookup(name('Name')));
            return signer ? 'Signed by ' + signer : 'Signed';
        }
        if (type.kind !== 'Btn') return '';
        if (type.flags & FIELD_FLAG.PUSH_BUTTON) {
            const look = field.lookup(name('MK'));
            return look instanceof PDFLib.PDFDict ? toText(look.lookup(name('CA'))) : '';
        }

        const state = toText(inherited(field, 'V')) || toText(field.lookup(name('AS')));
        const isOn = state !== '' && state !== 'Off';
        if (!(type.flags & FIELD_FLAG.RADIO)) return isOn ? 'Checked (True)' : 'Unchecked (False)';
        const options = inherited(field, 'Opt');
        const label = options instanceof PDFLib.PDFArray && /^\d+$/.test(state) && Number(state) < options.size()
            ? toText(options.lookup(Number(state))) : '';
        return isOn ? label || state : '';
    }

    // ------------------------------------------------------------------
    // What each field and annotation looks like
    // ------------------------------------------------------------------

    /** Returns [x1, y1, x2, y2] with the lower left corner first, or null if there is no area */
    function getRect(dict) {
        const rect = toNumbers(dict.lookup(name('Rect')), 4);
        if (!rect) return null;
        const [x1, y1, x2, y2] = rect;
        if (x1 === x2 || y1 === y2) return null;
        return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
    }

    /** Returns the normal appearance as { hasStates, ref, stream }, the last two only if there is one for the current state */
    function getAppearance(dict) {
        const appearances = dict.lookup(name('AP'));
        let item = appearances instanceof PDFLib.PDFDict ? appearances.get(name('N')) : undefined;
        let object = dict.context.lookup(item);
        const hasStates = object instanceof PDFLib.PDFDict;
        if (hasStates) {
            const states = object;
            const candidates = [dict.lookup(name('AS')), inherited(dict, 'V'), name('Off')];
            const state = candidates.find(key => key instanceof PDFLib.PDFName && states.has(key));
            item = state && states.get(state);
            object = dict.context.lookup(item);
        }
        return object instanceof PDFLib.PDFStream && item instanceof PDFLib.PDFRef
            ? { hasStates, ref: item, stream: object } : { hasStates };
    }

    /** Places an appearance as the PDF specification says (12.5.5): its transformed BBox has to fill Rect */
    function placeAppearance(context, rect, appearance) {
        const dict = appearance.stream.dict;
        const box = toNumbers(dict.lookup(name('BBox')), 4);
        const matrix = toNumbers(dict.lookup(name('Matrix')), 6) || [1, 0, 0, 1, 0, 0];
        if (!rect || !box) return null;

        const [a, b, c, d, e, f] = matrix;
        const corners = [[box[0], box[1]], [box[0], box[3]], [box[2], box[1]], [box[2], box[3]]];
        const xs = corners.map(([x, y]) => a * x + c * y + e);
        const ys = corners.map(([x, y]) => b * x + d * y + f);
        const left = Math.min(...xs);
        const bottom = Math.min(...ys);
        const width = Math.max(...xs) - left;
        const height = Math.max(...ys) - bottom;
        if (!(width > 0) || !(height > 0)) return null;

        // Optional in an annotation, but required to draw it from a page
        dict.set(name('Type'), name('XObject'));
        dict.set(name('Subtype'), name('Form'));

        // A plain transparency group makes no difference to the result, but PDF.js draws every group
        // in isolation, so a highlight in one would cover the text
        const group = dict.lookup(name('Group'));
        const isSet = key => String(group.lookup(name(key))) === 'true';
        if (group instanceof PDFLib.PDFDict && !isSet('I') && !isSet('K')) dict.delete(name('Group'));

        const scaleX = (rect[2] - rect[0]) / width;
        const scaleY = (rect[3] - rect[1]) / height;
        return { ref: appearance.ref, matrix: [scaleX, 0, 0, scaleY, rect[0] - left * scaleX, rect[1] - bottom * scaleY] };
    }

    async function getWidgetDrawing(env, dict) {
        const { context, form } = env;
        const rect = getRect(dict);
        if (!rect) return null;

        const type = getFieldType(dict);
        let appearance = getAppearance(dict);
        const isText = type.kind === 'Tx' || type.kind === 'Ch';
        const isStale = isText && form && String(form.lookup(name('NeedAppearances'))) === 'true' &&
            appearance.stream && !showsText(appearance.stream, getFieldText(dict, type));

        if (!appearance.stream || isStale) {
            if (appearance.hasStates && !isText) return null; // For example the "Off" state of a checkbox
            const created = await createWidgetAppearance(env, dict, rect, type);
            if (!created) return null;
            appearance = created;
        } else if (!appearance.stream.dict.has(name('Resources')) && form && form.has(name('DR'))) {
            appearance.stream.dict.set(name('Resources'), form.get(name('DR')));
        }
        return placeAppearance(context, rect, appearance);
    }

    /** Whether an appearance already shows a text. When unsure it says no, and a new one is created. */
    function showsText(stream, text) {
        let content;
        try {
            content = decodeStream(stream);
        } catch (err) {
            return false;
        }
        text = text.trim();
        if (!text) return !/\bT[jJ]\b|['"]/.test(content);
        const escaped = text.replace(/[\\()]/g, '\\$&');
        const hex = Array.from(text, char => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
        return content.includes('(' + escaped + ')') || content.toLowerCase().includes('<' + hex + '>');
    }

    function decodeStream(stream) {
        const bytes = stream instanceof PDFLib.PDFRawStream
            ? PDFLib.decodePDFRawStream(stream).decode() : stream.getUnencodedContents();
        return toBinaryString(bytes);
    }

    function toBinaryString(bytes) {
        const parts = [];
        for (let i = 0; i < bytes.length; i += 8192) {
            parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
        }
        return parts.join('');
    }

    /** Draws a field that has no usable appearance. Returns null if there is nothing to see. */
    async function createWidgetAppearance(env, dict, rect, type) {
        const look = dict.lookup(name('MK'));
        const hasLook = look instanceof PDFLib.PDFDict;
        if (type.kind === 'Btn' && !(type.flags & FIELD_FLAG.PUSH_BUTTON)) {
            return createCheckAppearance(env, dict, rect, type, hasLook ? look : null);
        }
        if (type.kind === 'Btn') {
            return hasLook ? createTextAppearance(env, dict, rect, { button: true, text: toText(look.lookup(name('CA'))), align: 1 }) : null;
        }
        if (type.kind !== 'Tx' && type.kind !== 'Ch') return null;

        const align = toNumber(inherited(dict, 'Q', env.form));
        if (type.kind === 'Ch' && !(type.flags & FIELD_FLAG.COMBO)) {
            const { labels, selected } = getChoices(dict);
            const options = labels.slice(Math.max(0, toNumber(inherited(dict, 'TI'))));
            return createTextAppearance(env, dict, rect, { text: options.join('\n'), options, selected, multiline: true, align });
        }

        const text = getFieldText(dict, type);
        if (!text && !hasLook) return null;
        const cells = toNumber(inherited(dict, 'MaxLen'));
        const isPlain = type.kind === 'Tx' && !(type.flags & FIELD_FLAG.PASSWORD);
        const multiline = isPlain && (type.flags & FIELD_FLAG.MULTILINE) !== 0;
        const comb = isPlain && !multiline && (type.flags & FIELD_FLAG.COMB) !== 0 && cells > 0 && text.length <= cells;
        return createTextAppearance(env, dict, rect, { text, multiline, align, cells: comb ? cells : 0 });
    }

    /**
     * Draws a text into the area of a field, with its border and background.
     * @param {Object} options text, align (0 left, 1 center, 2 right), multiline, cells (per character boxes),
     *                         options and selected (list box), button, fontSize (if the default appearance has none), opacity
     */
    async function createTextAppearance(env, dict, rect, options) {
        const { context, form, pdfDoc } = env;
        const defaults = toText(inherited(dict, 'DA', form));
        const [, fontKey = '', size = '0'] = /\/([^\s/]*)\s+(-?[\d.]+)\s+Tf/.exec(defaults) || [];
        const color = (defaults.match(/(?:-?[\d.]+\s+){1,4}(?:g|rg|k)(?=\s|$)/g) || ['0 g']).pop();
        // A list scrolls, so it is not shrunk until everything fits
        const fontSize = Math.abs(Number(size)) || options.fontSize || (options.options ? 12 : 0);
        const style = getFontStyle(form, dict, fontKey);
        const font = await getFont(env, style);

        // The appearance providers of pdf-lib read these entries from the widget only
        const source = context.obj({
            Rect: [0, 0, rect[2] - rect[0], rect[3] - rect[1]],
            DA: PDFLib.PDFHexString.fromText(`/F ${fontSize} Tf ${color}`),
            BS: { W: getBorderWidth(dict, dict.lookup(name('MK'))) }
        });
        if (dict.lookup(name('MK')) instanceof PDFLib.PDFDict) source.set(name('MK'), dict.lookup(name('MK')).clone());
        const look = source.lookup(name('MK'));
        const widget = PDFLib.PDFWidgetAnnotation.fromDict(source);

        // Fonts built into PDF viewers only have Western European characters
        const canEncode = options.text.split(/[\r\n\t\f\u000B]+/).every(line => {
            try {
                font.encodeText(line);
                return true;
            } catch (err) {
                return false;
            }
        });
        const text = canEncode ? options.text : '';
        const field = {
            acroField: { getDefaultAppearance: () => undefined, setDefaultAppearance: () => {} },
            getText: () => text,
            getAlignment: () => options.align,
            isMultiline: () => !!options.multiline,
            isCombed: () => options.cells > 0,
            getMaxLength: () => options.cells,
            getOptions: () => canEncode ? options.options.slice() : [],
            getSelected: () => options.selected,
            isSorted: () => false
        };

        let operators;
        if (options.button) {
            if (!canEncode) look.delete(name('CA'));
            operators = PDFLib.defaultButtonAppearanceProvider(field, widget, font).normal;
        } else if (options.options) {
            operators = PDFLib.defaultOptionListAppearanceProvider(field, widget, font);
        } else {
            operators = PDFLib.defaultTextFieldAppearanceProvider(field, widget, font);
        }

        const resources = context.obj({ Font: { [font.name]: font.ref } });
        if (!canEncode) {
            const border = getBorderWidth(dict, look) + (options.cells ? 0 : 1);
            const isTurned = look && Math.abs(toNumber(look.lookup(name('R')))) % 180 === 90;
            const width = (isTurned ? rect[3] - rect[1] : rect[2] - rect[0]) - border * 2;
            const height = (isTurned ? rect[2] - rect[0] : rect[3] - rect[1]) - border * 2;
            if (width > 0 && height > 0) {
                const image = await pdfDoc.embedPng(await drawTextImage(width, height, { ...options, fontSize, color, style }));
                resources.set(name('XObject'), context.obj({ Text: image.ref }));
                operators = operators.concat([
                    PDFLib.pushGraphicsState(),
                    PDFLib.concatTransformationMatrix(width, 0, 0, height, border, border),
                    PDFLib.drawObject('Text'),
                    PDFLib.popGraphicsState()
                ]);
            }
        }
        if (options.opacity !== undefined) {
            resources.set(name('ExtGState'), context.obj({ Opacity: { CA: options.opacity, ca: options.opacity } }));
            operators = [PDFLib.setGraphicsState('Opacity')].concat(operators);
        }

        const stream = context.formXObject(operators, { BBox: source.get(name('Rect')), Resources: resources });
        return { ref: context.register(stream), stream };
    }

    function getBorderWidth(dict, look) {
        const style = dict.lookup(name('BS'));
        if (style instanceof PDFLib.PDFDict) return Math.max(0, toNumber(style.lookup(name('W')), 1));
        const border = dict.lookup(name('Border'));
        if (border instanceof PDFLib.PDFArray && border.size() >= 3) return Math.max(0, toNumber(border.lookup(2), 1));
        return look instanceof PDFLib.PDFDict && look.has(name('BC')) ? 1 : 0;
    }

    /** Finds the closest built-in font: { family: 'Helvetica' | 'Times' | 'Courier', bold } */
    function getFontStyle(form, dict, fontKey) {
        const findFont = resources => {
            const fonts = resources instanceof PDFLib.PDFDict ? resources.lookup(name('Font')) : undefined;
            const font = fonts instanceof PDFLib.PDFDict && fontKey ? fonts.lookup(name(fontKey)) : undefined;
            return font instanceof PDFLib.PDFDict ? toText(font.lookup(name('BaseFont'))) : '';
        };
        const fontName = findFont(inherited(dict, 'DR')) || (form && findFont(form.lookup(name('DR')))) || fontKey;
        const family = /times|serif|roman|georgia|garamond|^ti/i.test(fontName) && !/sans/i.test(fontName) ? 'Times'
            : /cour|mono|consol/i.test(fontName) ? 'Courier' : 'Helvetica';
        return { family, bold: /bold|black|^(hebo|tibo|cobo)$/i.test(fontName) };
    }

    async function getFont(env, style) {
        const key = (style.family === 'Times' ? 'TimesRoman' : style.family) + (style.bold ? 'Bold' : '');
        const standardFont = PDFLib.StandardFonts[key === 'TimesRomanBold' ? 'TimesBold' : key];
        if (!env.fonts.has(standardFont)) env.fonts.set(standardFont, await env.pdfDoc.embedFont(standardFont));
        return env.fonts.get(standardFont);
    }

    /** Draws a text with the fonts of this device, for scripts the built-in PDF fonts do not have */
    async function drawTextImage(width, height, options) {
        const scale = Math.min(TEXT_IMAGE_SCALE, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('the text could not be drawn');
        ctx.scale(canvas.width / width, canvas.height / height);

        const families = { Helvetica: 'Helvetica, Arial, sans-serif', Times: '"Times New Roman", Times, serif', Courier: '"Courier New", monospace' };
        const setSize = size => {
            ctx.font = (options.style.bold ? 'bold ' : '') + size + 'px ' + families[options.style.family];
        };
        const paragraphs = options.multiline ? options.text.split(/\r\n?|\n/) : [options.text.replace(/[\r\n]+/g, ' ')];
        const layout = () => options.multiline && !options.options
            ? [].concat(...paragraphs.map(line => wrapLine(ctx, line, width))) : paragraphs;

        const LINE_HEIGHT = 1.2;
        let size = options.fontSize || (options.multiline ? 12 : height / 1.35);
        setSize(size);
        let lines = layout();
        const fits = () => lines.length * size * LINE_HEIGHT <= height + 0.01 &&
            (options.cells > 0 ? splitCharacters(lines[0]).every(char => ctx.measureText(char).width <= width / options.cells)
                : lines.every(line => ctx.measureText(line).width <= width));
        while (!options.fontSize && size > 4 && !fits()) {
            size *= 0.95;
            setSize(size);
            lines = layout();
        }

        // Some scripts are taller than the line: keep their marks inside the field
        ctx.textBaseline = 'middle';
        let shift = 0;
        if (!options.multiline) {
            let ink = ctx.measureText(lines[0]);
            while (size > 4 && ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent > height) {
                size *= 0.95;
                setSize(size);
                ink = ctx.measureText(lines[0]);
            }
            shift = Math.max(0, ink.actualBoundingBoxAscent - height / 2) || Math.min(0, height / 2 - ink.actualBoundingBoxDescent);
        }

        const values = options.color.trim().split(/\s+/).slice(0, -1).map(Number);
        const [c, m, y, k] = values;
        const rgb = values.length === 1 ? [c, c, c] : values.length === 3 ? values
            : [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
        const textColor = 'rgb(' + rgb.map(v => Math.round(v * 255)).join(',') + ')';

        ctx.direction = /[\u0590-\u08FF]/.test(options.text) ? 'rtl' : 'ltr';
        const lineHeight = size * LINE_HEIGHT;
        const top = options.multiline ? 0 : (height - lineHeight) / 2 + shift;
        lines.forEach((line, index) => {
            const middle = top + lineHeight * (index + 0.5);
            if (options.selected && options.selected.includes(line)) {
                ctx.fillStyle = 'rgb(153,193,218)';
                ctx.fillRect(0, middle - lineHeight / 2, width, lineHeight);
            }
            ctx.fillStyle = textColor;
            if (options.cells > 0) {
                ctx.textAlign = 'center';
                splitCharacters(line).forEach((char, i) => ctx.fillText(char, width / options.cells * (i + 0.5), middle));
            } else {
                ctx.textAlign = ['left', 'center', 'right'][options.align] || 'left';
                ctx.fillText(line, [0, width / 2, width][options.align] || 0, middle);
            }
        });

        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        canvas.width = canvas.height = 0;
        if (!blob) throw new Error('the text could not be drawn');
        return await blob.arrayBuffer();
    }

    /** Splits a text where it is safe to: a letter stays together with its accents and vowel signs */
    function splitCharacters(text) {
        return typeof Intl !== 'undefined' && Intl.Segmenter
            ? Array.from(new Intl.Segmenter().segment(text), part => part.segment) : Array.from(text);
    }

    function wrapLine(ctx, text, width) {
        const lines = [];
        let line = '';
        const isTooWide = candidate => ctx.measureText(candidate.trimEnd()).width > width;
        for (const word of text.match(/\S*\s*/g)) {
            if (line && isTooWide(line + word)) {
                lines.push(line.trimEnd());
                line = '';
            }
            if (!isTooWide(word)) {
                line += word;
                continue;
            }
            for (const char of splitCharacters(word)) { // Longer than a line, or a script without spaces
                if (line && isTooWide(line + char)) {
                    lines.push(line);
                    line = '';
                }
                line += char;
            }
        }
        return lines.concat(line.trimEnd());
    }

    /** Draws a ticked checkbox or radio button that comes without an appearance */
    function createCheckAppearance(env, dict, rect, type, look) {
        const isRadio = (type.flags & FIELD_FLAG.RADIO) !== 0;
        // A radio button without appearances does not tell which value it stands for
        const state = toText(dict.lookup(name('AS'))) || (isRadio ? '' : toText(inherited(dict, 'V')));
        const isOn = state !== '' && state !== 'Off';
        const background = look && toColor(look.lookup(name('BG')));
        const border = look && toColor(look.lookup(name('BC')));
        if (!isOn && !background && !border) return null;

        const width = rect[2] - rect[0];
        const height = rect[3] - rect[1];
        const line = border ? getBorderWidth(dict, look) : 0;
        const parts = [];
        const outline = isRadio
            ? ellipse(line / 2, line / 2, width - line / 2, height - line / 2)
            : `${fmt(line / 2, line / 2, width - line, height - line)} re`;
        if (background) parts.push(`${fmt(...background)} rg ${outline} f`);
        if (line) parts.push(`${fmt(...border)} RG ${fmt(line)} w ${outline} S`);
        if (isOn) {
            const color = (toText(inherited(dict, 'DA', env.form)).match(/(?:-?[\d.]+\s+){1,4}(?:g|rg|k)(?=\s|$)/g) || ['0 g']).pop();
            const size = Math.min(width, height);
            const at = (x, y) => fmt(width / 2 + x * size, height / 2 + y * size);
            const mark = look ? toText(look.lookup(name('CA'))) : '';
            parts.push(color, color.replace(/(g|rg|k)$/, op => op.toUpperCase()), `${fmt(size * 0.12)} w`);
            if (mark === '8') parts.push(`${at(-0.28, -0.28)} m ${at(0.28, 0.28)} l ${at(-0.28, 0.28)} m ${at(0.28, -0.28)} l S`);
            else if (mark === 'n') parts.push(`${at(-0.25, -0.25)} ${fmt(size / 2, size / 2)} re f`);
            else if (mark === 'l' || (isRadio && mark !== '4')) {
                const radius = size * 0.25;
                parts.push(ellipse(width / 2 - radius, height / 2 - radius, width / 2 + radius, height / 2 + radius) + ' f');
            } else parts.push(`${at(-0.28, 0.02)} m ${at(-0.08, -0.22)} l ${at(0.3, 0.26)} l S`);
        }
        return createForm(env.context, parts.join('\n'), [0, 0, width, height]);
    }

    async function getAnnotationDrawing(env, dict, subtype) {
        const { context, form } = env;
        const rect = getRect(dict);
        const appearance = getAppearance(dict);
        if (appearance.stream) {
            // Like PDF.js: such a highlight would cover the text instead of marking it
            const resources = appearance.stream.dict.lookup(name('Resources'));
            const isOpaque = subtype === 'Highlight' && getQuads(dict) &&
                !(resources instanceof PDFLib.PDFDict && resources.has(name('ExtGState')));
            const placed = isOpaque ? null : placeAppearance(context, rect, appearance);
            if (placed) return placed;
        }

        if (subtype === 'FreeText') {
            const text = toText(dict.lookup(name('Contents')));
            if (!rect || !text.trim()) return null;
            const source = context.obj({
                DA: PDFLib.PDFHexString.fromText(toText(inherited(dict, 'DA', form))),
                MK: { R: toNumber(dict.lookup(name('Rotate'))) },
                BS: { W: 0 }
            });
            const opacity = toNumber(dict.lookup(name('CA')), 1);
            return placeAppearance(context, rect, await createTextAppearance(env, source, rect, {
                text, multiline: true, align: toNumber(dict.lookup(name('Q'))), fontSize: 10,
                opacity: opacity < 1 ? opacity : undefined
            }));
        }
        const shape = createShape(context, dict, subtype, rect);
        return shape && { ref: shape.ref, matrix: [1, 0, 0, 1, 0, 0] };
    }

    /** Draws the simple annotation types from their geometry, the same way PDF.js does */
    function createShape(context, dict, subtype, rect) {
        const stroke = toColor(dict.lookup(name('C'))) || [0, 0, 0];
        const fill = toColor(dict.lookup(name('IC')));
        const parts = [`${fmt(...stroke)} RG`];
        const states = { CA: toNumber(dict.lookup(name('CA')), 1), ca: toNumber(dict.lookup(name('CA')), 1) };

        if (['Highlight', 'Underline', 'Squiggly', 'StrikeOut'].includes(subtype)) {
            const quads = getQuads(dict);
            if (!quads) return null;
            if (subtype === 'Highlight') {
                states.BM = 'Multiply';
                parts.push(`${fmt(...(toColor(dict.lookup(name('C'))) || [1, 1, 0]))} rg`);
            } else {
                parts.push(subtype === 'Underline' ? '0.571 w' : '1 w');
            }
            for (const [left, bottom, right, top] of quads) {
                if (subtype === 'Highlight') {
                    parts.push(`${fmt(left, bottom, right - left, top - bottom)} re f`);
                } else if (subtype === 'Underline') {
                    parts.push(`${fmt(left, bottom + 1.3)} m ${fmt(right, bottom + 1.3)} l S`);
                } else if (subtype === 'StrikeOut') {
                    parts.push(`${fmt(left, (top + bottom) / 2)} m ${fmt(right, (top + bottom) / 2)} l S`);
                } else {
                    const wave = (top - bottom) / 6;
                    const points = [];
                    for (let x = left, up = true; x < right + 2; x += 2, up = !up) points.push([x, bottom + (up ? wave : 0)]);
                    parts.push(polyline(points) + ' S');
                }
            }
            const pad = subtype === 'Squiggly' ? 2 : 0;
            return createForm(context, parts.join('\n'), [
                Math.min(...quads.map(q => q[0])), Math.min(...quads.map(q => q[1])) - pad,
                Math.max(...quads.map(q => q[2])), Math.max(...quads.map(q => q[3]))
            ], states);
        }

        const hasBorder = dict.has(name('BS')) || dict.has(name('Border'));
        const line = hasBorder ? getBorderWidth(dict) : 1;
        if (fill) parts.push(`${fmt(...fill)} rg`);
        if (subtype === 'Square' || subtype === 'Circle') {
            if (!rect || (!line && !fill)) return null;
            const box = [rect[0] + line / 2, rect[1] + line / 2, rect[2] - line / 2, rect[3] - line / 2];
            const paint = fill && line ? 'B' : fill ? 'f' : 'S';
            parts.push(`${fmt(line)} w`, (subtype === 'Circle' ? ellipse(...box)
                : `${fmt(box[0], box[1], box[2] - box[0], box[3] - box[1])} re`) + ' ' + paint);
            return createForm(context, parts.join('\n'), rect, states);
        }

        let paths = [];
        const toPoints = numbers => {
            const points = [];
            for (let i = 0; numbers && i + 1 < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]]);
            return points;
        };
        if (subtype === 'Line') paths = [toPoints(toNumbers(dict.lookup(name('L')), 4))];
        if (subtype === 'PolyLine' || subtype === 'Polygon') paths = [toPoints(toNumbers(dict.lookup(name('Vertices')), 4))];
        if (subtype === 'Ink') {
            const lists = dict.lookup(name('InkList'));
            if (lists instanceof PDFLib.PDFArray) paths = lists.asArray().map((_, i) => toPoints(toNumbers(lists.lookup(i), 2)));
        }
        paths = paths.filter(points => points.length);
        if (!paths.length) return null;

        const width = line || 1;
        parts.push(`${fmt(width)} w`);
        if (subtype === 'Ink') parts.push('1 J 1 j');
        const close = subtype === 'Polygon' ? (fill ? ' b' : ' s') : ' S';
        paths.forEach(points => parts.push(polyline(points) + close));
        const xs = [].concat(...paths.map(points => points.map(p => p[0])));
        const ys = [].concat(...paths.map(points => points.map(p => p[1])));
        const min = list => list.reduce((a, b) => Math.min(a, b)) - width * 2;
        const max = list => list.reduce((a, b) => Math.max(a, b)) + width * 2;
        return createForm(context, parts.join('\n'), [min(xs), min(ys), max(xs), max(ys)], states);
    }

    function createForm(context, content, box, graphicsState) {
        const stream = context.flateStream(graphicsState ? '/State gs\n' + content : content, {
            Type: 'XObject',
            Subtype: 'Form',
            BBox: box,
            Resources: graphicsState ? { ExtGState: { State: graphicsState } } : {}
        });
        return { ref: context.register(stream), stream };
    }

    /** Returns the marked text areas as [left, bottom, right, top], or null */
    function getQuads(dict) {
        const numbers = toNumbers(dict.lookup(name('QuadPoints')), 8);
        if (!numbers || numbers.length % 8) return null;
        const quads = [];
        for (let i = 0; i < numbers.length; i += 8) {
            const xs = [0, 2, 4, 6].map(k => numbers[i + k]);
            const ys = [1, 3, 5, 7].map(k => numbers[i + k]);
            quads.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        }
        return quads;
    }

    function toColor(object) {
        const values = toNumbers(object);
        if (!values) return null;
        if (values.length === 1) return [values[0], values[0], values[0]];
        if (values.length === 3) return values;
        if (values.length !== 4) return null;
        return values.slice(0, 3).map(v => (1 - v) * (1 - values[3]));
    }

    /** Formats numbers for a content stream, where exponents like 1e-7 are not allowed */
    function fmt(...numbers) {
        return numbers.map(n => String(Number(n.toFixed(5)))).join(' ');
    }

    function polyline(points) {
        return points.map((point, i) => fmt(...point) + (i ? ' l' : ' m')).join(' ');
    }

    function ellipse(x1, y1, x2, y2) {
        const x = (x1 + x2) / 2;
        const y = (y1 + y2) / 2;
        const dx = (x2 - x1) / 2 * 0.5523;
        const dy = (y2 - y1) / 2 * 0.5523;
        return [
            `${fmt(x, y2)} m`,
            `${fmt(x + dx, y2, x2, y + dy, x2, y)} c`,
            `${fmt(x2, y - dy, x + dx, y1, x, y1)} c`,
            `${fmt(x - dx, y1, x1, y - dy, x1, y)} c`,
            `${fmt(x1, y + dy, x - dx, y2, x, y2)} c h`
        ].join(' ');
    }

    // ------------------------------------------------------------------
    // Changing the document
    // ------------------------------------------------------------------

    /** Appends drawings to a page. Objects it may share with other pages are copied, not changed. */
    function drawOnPage(context, node, drawings) {
        const asDict = object => object instanceof PDFLib.PDFDict ? object.clone() : context.obj({});
        const resources = asDict(context.lookup(node.getInheritableAttribute(name('Resources'))));
        const xObjects = asDict(resources.lookup(name('XObject')));
        const properties = asDict(resources.lookup(name('Properties')));
        const add = (dict, prefix, value) => {
            let index = 1;
            while (dict.has(name(prefix + index))) index++;
            dict.set(name(prefix + index), value);
            return '/' + prefix + index;
        };

        const parts = drawings.map(({ ref, matrix, layer }) => {
            const draw = `q ${fmt(...matrix)} cm ${add(xObjects, 'Flat', ref)} Do Q`;
            // An annotation on a layer goes on that layer, so it shows and hides with it
            return context.lookup(layer) instanceof PDFLib.PDFDict
                ? `/OC ${add(properties, 'FlatLayer', layer)} BDC ${draw} EMC` : draw;
        });
        resources.set(name('XObject'), xObjects);
        if (properties.keys().length) resources.set(name('Properties'), properties);
        node.set(name('Resources'), resources);

        const { contents, openStates } = readContents(context, node);
        const start = context.register(context.stream('q\n'));
        const end = context.register(context.flateStream('\n' + 'Q '.repeat(openStates + 1) + '\n' + parts.join('\n') + '\n'));
        node.set(name('Contents'), context.obj([start, ...contents, end]));
    }

    /**
     * Returns the content streams of a page, and how many saved graphics states they leave open.
     * Those have to be closed, or the drawings that follow end up in the wrong place.
     */
    function readContents(context, node) {
        const item = node.get(name('Contents'));
        const object = context.lookup(item);
        const items = object instanceof PDFLib.PDFArray ? object.asArray() : [item];
        const contents = items.filter(entry => context.lookup(entry) instanceof PDFLib.PDFStream);

        let text;
        try {
            text = contents.map(entry => decodeStream(context.lookup(entry))).join('\n');
        } catch (err) {
            console.warn('Page content could not be checked:', err.message);
            return { contents, openStates: 0 };
        }

        let openStates = 0;
        const stray = [];
        // Comments, strings and inline images can contain anything. Strings may nest parentheses.
        const token = /%[^\r\n]*|\(|<<|<[^>]*>|\/[^\s()<>[\]{}/%]*|[^\s()<>[\]{}/%]+/g;
        for (let match; (match = token.exec(text));) {
            if (match[0] === '(') {
                let depth = 1;
                let i = match.index + 1;
                for (; i < text.length && depth; i++) {
                    if (text[i] === '\\') i++;
                    else if (text[i] === '(') depth++;
                    else if (text[i] === ')') depth--;
                }
                token.lastIndex = i;
            } else if (match[0] === 'ID') {
                const imageEnd = /\sEI(?=\s|$)/g;
                imageEnd.lastIndex = token.lastIndex;
                if (!imageEnd.exec(text)) break;
                token.lastIndex = imageEnd.lastIndex;
            } else if (match[0] === 'q') {
                openStates++;
            } else if (match[0] === 'Q') {
                if (openStates) openStates--;
                else stray.push(match.index);
            }
        }
        if (!stray.length) return { contents, openStates };

        // Viewers ignore a Q too many, but here it would undo the q put in front of the page
        const bytes = Uint8Array.from(text, char => char.charCodeAt(0));
        stray.forEach(index => { bytes[index] = 32; });
        return { contents: [context.register(context.flateStream(bytes))], openStates };
    }

    /** Removes the form and every trace of what was flattened. pdf-lib writes unused objects too, so they are deleted. */
    function removeInteractiveObjects(pdfDoc, form, removed) {
        const context = pdfDoc.context;
        const catalog = pdfDoc.catalog;
        const stack = [form && form.lookup(name('Fields'))];
        const seen = new Set();
        while (stack.length) {
            const object = stack.pop();
            if (!object || seen.has(object)) continue;
            seen.add(object);
            if (object instanceof PDFLib.PDFArray) {
                for (let i = 0; i < object.size(); i++) stack.push(object.lookup(i));
            } else if (object instanceof PDFLib.PDFDict) {
                removed.add(object);
                stack.push(object.lookup(name('Kids')));
            }
        }

        // Certification, usage rights and validation data belong to signatures, which no longer hold
        ['AcroForm', 'Perms', 'DSS', 'NeedsRendering'].forEach(key => catalog.delete(name(key)));
        pruneStructure(context, catalog.lookup(name('StructTreeRoot')), removed);
        for (const [ref, object] of context.enumerateIndirectObjects()) {
            if (removed.has(object)) context.delete(ref);
        }

        const reachable = new Set();
        const visited = new Set();
        const pending = [context.trailerInfo.Root, context.trailerInfo.Info];
        while (pending.length) {
            let object = pending.pop();
            if (object instanceof PDFLib.PDFRef) {
                if (reachable.has(object)) continue;
                reachable.add(object);
                object = context.lookup(object);
            }
            if (object instanceof PDFLib.PDFStream) object = object.dict;
            if (!object || visited.has(object)) continue;
            visited.add(object);
            if (object instanceof PDFLib.PDFArray) object.asArray().forEach(item => pending.push(item));
            else if (object instanceof PDFLib.PDFDict) object.values().forEach(item => pending.push(item));
        }
        for (const [ref] of context.enumerateIndirectObjects()) {
            if (!reachable.has(ref)) context.delete(ref);
        }
    }

    /** Removes the links from the accessibility structure to annotations that no longer exist */
    function pruneStructure(context, root, removed) {
        const isGone = item => {
            const object = context.lookup(item);
            return object instanceof PDFLib.PDFDict && object.get(name('Type')) === name('OBJR') &&
                removed.has(object.lookup(name('Obj')));
        };
        const stack = [root];
        const seen = new Set();
        while (stack.length) {
            const element = stack.pop();
            if (!(element instanceof PDFLib.PDFDict) || seen.has(element)) continue;
            seen.add(element);
            const kids = element.lookup(name('K'));
            if (kids instanceof PDFLib.PDFArray) {
                const kept = kids.asArray().filter(item => !isGone(item));
                if (kept.length < kids.size()) element.set(name('K'), context.obj(kept));
                kept.forEach(item => stack.push(context.lookup(item)));
            } else if (isGone(kids)) {
                element.delete(name('K'));
            } else {
                stack.push(kids);
            }
        }
    }

    return {
        inspectPdfForms,
        flattenPdf,
        flattenWithReport,
        describeWarnings
    };
})();

if (typeof window !== 'undefined') {
    window.FlattenEngine = FlattenEngine;
}

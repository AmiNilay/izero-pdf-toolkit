// Merging keeps bookmarks and leaves form fields fillable
const test = require('node:test');
const assert = require('node:assert/strict');
const { useSite } = require('./helpers');

const open = useSite();

/** Runs in the page: window.M makes PDFs with bookmarks and forms, and reads merged ones */
function mergeHelpers() {
    const { PDFDocument, PDFName, PDFString, PDFHexString } = PDFLib;
    const N = key => PDFName.of(key);
    const M = window.M = {};

    M.merge = async (list, options = {}) => {
        const notices = [];
        const files = list.map((bytes, i) => T.file(bytes, `${i + 1}.pdf`));
        const bytes = await MergeEngine.mergePDFs(files, { pageSize: 'original', onNotice: text => notices.push(text), ...options });
        return { bytes, notices };
    };

    M.withBookmarks = () => T.pdf(['a', 'b', 'c'], (page, i, doc) => {
        if (i !== 2) return;
        const { context, catalog } = doc;
        const pages = doc.getPages().map(item => item.ref);
        const names = context.register(context.obj({ Names: [PDFString.of('ch2'), context.obj({ D: [pages[1], 'XYZ', 0, 500, null] })] }));
        catalog.set(N('Names'), context.obj({ Dests: { Kids: [names] } }));
        catalog.set(N('Dests'), context.obj({ old: [pages[2], 'Fit'] }));
        const add = (parent, items) => {
            const refs = items.map(() => context.nextRef());
            items.forEach(([title, entries, kids], n) => {
                const dict = context.obj({ Title: PDFHexString.fromText(title), Parent: parent, ...entries });
                if (n > 0) dict.set(N('Prev'), refs[n - 1]);
                if (n < refs.length - 1) dict.set(N('Next'), refs[n + 1]);
                context.assign(refs[n], dict);
                if (kids) add(refs[n], kids).forEach((ref, k) => dict.set(N(k ? 'Last' : 'First'), ref));
            });
            return [refs[0], refs[refs.length - 1]];
        };
        const root = context.nextRef();
        const [First, Last] = add(root, [
            ['Kapitel \u4e00', { Dest: [pages[0], 'FitH', 250], Count: 2, C: [1, 0, 0], F: 2 }, [
                ['Named', { A: { S: 'GoTo', D: PDFHexString.of('636832') } }],
                ['Old name', { Dest: 'old' }]
            ]],
            ['Broken', { Dest: PDFString.of('missing'), Count: -1 }, [
                ['Web', { A: { S: 'URI', URI: PDFString.of('https://example.com/') } }]
            ]]
        ]);
        context.assign(root, context.obj({ Type: 'Outlines', First, Last, Count: 4 }));
        catalog.set(N('Outlines'), root);
    });

    /** [title, page number, view, count, children] */
    M.outline = async bytes => {
        const pdf = await T.open(bytes);
        const read = async items => Promise.all((items || []).map(async item => [
            item.title,
            item.dest ? await pdf.getPageIndex(item.dest[0]) + 1 : item.url || null,
            item.dest ? item.dest.slice(1).map(value => value && value.name || value) : null,
            item.count || 0,
            await read(item.items)
        ]));
        return read(await pdf.getOutline());
    };

    M.withForm = async (value, each) => {
        const doc = await PDFDocument.create();
        const pages = [doc.addPage([400, 500]), doc.addPage([400, 500])];
        const form = doc.getForm();
        const text = form.createTextField('person.name');
        text.setText(value);
        text.addToPage(pages[0], { x: 20, y: 400, width: 200, height: 24 });
        text.addToPage(pages[1], { x: 20, y: 400, width: 200, height: 24 });
        const check = form.createCheckBox('agree');
        check.addToPage(pages[0], { x: 20, y: 350, width: 20, height: 20 });
        check.check();
        const radio = form.createRadioGroup('colour');
        radio.addOptionToPage('red', pages[0], { x: 20, y: 300, width: 20, height: 20 });
        radio.addOptionToPage('blue', pages[1], { x: 20, y: 300, width: 20, height: 20 });
        radio.select('blue');
        const list = form.createDropdown('size');
        list.addOptions(['S', 'M']);
        list.select('M');
        list.addToPage(pages[0], { x: 20, y: 250, width: 100, height: 24 });
        form.updateFieldAppearances();
        if (each) await each(doc, form, pages);
        return doc.save();
    };

    M.values = async bytes => {
        const form = (await PDFDocument.load(bytes)).getForm();
        return form.getFields().map(field => {
            const value = field.getText ? field.getText() : field.isChecked ? field.isChecked()
                : field.getSelected ? field.getSelected() : null;
            return `${field.getName()}=${value}/${field.acroField.getWidgets().length}`;
        });
    };

    /** A signed field with an appearance on page 1 and an empty one on page 2 */
    M.addSignatures = (doc, form, pages) => {
        const { context } = doc;
        const fields = form.acroForm.dict.lookup(N('Fields'));
        const looks = context.register(context.stream('0 1 0 rg 0 0 100 50 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 50] }));
        [['signed', { V: { Type: 'Sig', Contents: PDFHexString.of('00ff'), ByteRange: [0, 1, 2, 3] }, AP: { N: looks } }], ['empty', {}]].forEach(([title, entries], i) => {
            const ref = context.register(context.obj({
                Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of(title), Rect: [100, 100, 200, 150], F: 132, P: pages[i].ref, ...entries
            }));
            pages[i].node.addAnnot(ref);
            fields.push(ref);
        });
    };
}

async function openMerge() {
    const page = await open('/?tool=merge');
    await page.evaluate(mergeHelpers);
    return page;
}

const OUTLINE = (first, top = 250, corner = 500) => [
    ['Kapitel \u4e00', first, ['FitH', top], 2, [
        ['Named', first + 1, ['XYZ', 0, corner, null], 0, []],
        ['Old name', first + 2, ['Fit'], 0, []]
    ]],
    ['Broken', null, null, -1, [['Web', 'https://example.com/', null, 0, []]]]
];

test('merge keeps the bookmarks of every file', async () => {
    const page = await openMerge();
    const result = await page.evaluate(async () => {
        const marked = await M.withBookmarks();
        const plain = await T.pdf(['x']);
        const styled = (await (await T.open((await M.merge([plain, marked])).bytes)).getOutline())[0];
        return {
            kept: await M.outline((await M.merge([marked, plain, marked])).bytes),
            scaled: await M.outline((await M.merge([plain, marked], { pageSize: 'a5', addPageNumbers: true })).bytes),
            none: await M.outline((await M.merge([plain, plain])).bytes),
            style: [Array.from(styled.color), styled.bold]
        };
    });
    assert.deepEqual(result.kept, [...OUTLINE(1), ...OUTLINE(5)]);
    const scale = 419.53 / 400;
    const shift = (595.28 - 500 * scale) / 2;
    const near = JSON.stringify(result.scaled, (key, value) => typeof value === 'number' ? Math.round(value) : value);
    assert.deepEqual(JSON.parse(near), OUTLINE(2, Math.round(250 * scale + shift), Math.round(500 * scale + shift)));
    assert.deepEqual(result.none, []);
    assert.deepEqual(result.style, [[255, 0, 0], true]);
});

test('merge keeps links to named destinations working', async () => {
    const page = await openMerge();
    const result = await page.evaluate(async () => {
        const { PDFName, PDFString, PDFHexString } = PDFLib;
        const make = damage => T.pdf(['a', 'b', 'c'], (page, i, doc) => {
            if (i !== 2) return;
            const { context, catalog } = doc;
            const pages = doc.getPages();
            const [, second, third] = pages.map(item => item.ref);
            const root = context.nextRef();
            const leaf = context.obj({ Names: [PDFString.of('new'), context.obj({ D: [second, 'XYZ', 10, 300, null] })] });
            // The tree contains itself and things that do not belong there
            context.assign(root, context.obj({ Kids: damage ? [root, 7, context.nextRef(), context.register(leaf)] : [context.register(leaf)] }));
            if (damage) leaf.lookup(PDFName.of('Names')).push(PDFString.of('odd'));
            catalog.set(PDFName.of('Names'), context.obj({ Dests: root }));
            catalog.set(PDFName.of('Dests'), context.obj({ old: [third, 'FitH', 200] }));
            if (damage) catalog.set(PDFName.of('Outlines'), context.obj({ First: 5 }));

            const shared = context.register(context.obj({ S: 'GoTo', D: PDFHexString.of('6E6577') }));
            const chained = context.register(context.obj({ S: 'GoTo', D: PDFString.of('new') }));
            [
                { Dest: PDFString.of('new') }, { Dest: 'old' }, { A: shared }, { A: shared },
                { Dest: [1, 'FitV', 40] }, { Dest: PDFString.of('missing') }, { A: { S: 'GoTo', D: [4, 'Fit'] } },
                { A: { S: 'URI', URI: PDFString.of('https://example.com/'), Next: [chained] } },
                { A: { S: 'GoToR', F: PDFString.of('other.pdf'), D: PDFString.of('new') } }
            ].forEach(entries => pages[0].node.addAnnot(context.register(context.obj({
                Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 50], ...entries
            }))));
        });
        const read = async (list, options) => {
            const { bytes } = await M.merge(list, options);
            const pdf = await T.open(bytes);
            const links = [];
            for (const first of [1, 4]) {
                const annots = await (await pdf.getPage(first)).getAnnotations();
                links.push(await Promise.all(annots.map(async ({ dest, url }) => Array.isArray(dest)
                    ? [await pdf.getPageIndex(dest[0]) + 1, ...dest.slice(1).map(value => value && value.name || (value && Math.round(value)))]
                    : url || dest || null)));
            }
            const doc = await PDFLib.PDFDocument.load(bytes);
            const action = doc.getPage(3).node.Annots().lookup(7).lookup(PDFName.of('A'));
            const next = action.lookup(PDFName.of('Next')).lookup(0).lookup(PDFName.of('D'));
            const remote = doc.getPage(3).node.Annots().lookup(8).lookup(PDFName.of('A')).lookup(PDFName.of('D'));
            return { links, next: [next.get(0) === doc.getPage(4).ref, Math.round(next.lookup(3).asNumber())], remote: remote.decodeText() };
        };
        const file = await make(false);
        return { original: await read([file, file]), scaled: await read([file, file], { pageSize: 'a5' }), damaged: await read([file, await make(true)]) };
    });
    const scale = 419.53 / 400;
    const shift = (595.28 - 500 * scale) / 2;
    const expected = (first, x = value => value, y = x) => {
        const named = [first + 1, 'XYZ', x(10), y(300), null];
        return [named, [first + 2, 'FitH', y(200)], named, named, [first + 1, 'FitV', x(40)], null, null, 'https://example.com/'];
    };
    const [x, y] = [value => Math.round(value * scale), value => Math.round(value * scale + shift)];
    const local = ({ links }) => links.map(list => list.slice(0, 8));
    assert.deepEqual(local(result.original), [expected(1), expected(4)]);
    assert.deepEqual(local(result.damaged), [expected(1), expected(4)]);
    assert.deepEqual(local(result.scaled), [expected(1, x, y), expected(4, x, y)]);
    assert.deepEqual(result.original.next, [true, 300]);
    assert.deepEqual(result.scaled.next, [true, y(300)]);
    assert.equal(result.scaled.remote, 'new');
});

test('merge keeps forms fillable, and fields of different files apart', async () => {
    const page = await openMerge();
    const result = await page.evaluate(async () => {
        const [one, two] = [await M.withForm('Ann'), await M.withForm('Bob')];
        const { bytes, notices } = await M.merge([one, await T.pdf(['x']), two, two], { addPageNumbers: true });
        const doc = await PDFLib.PDFDocument.load(bytes);
        const fields = [...doc.context.enumerateIndirectObjects()]
            .filter(([, object]) => object instanceof PDFLib.PDFDict && object.has(PDFLib.PDFName.of('FT'))).length;
        const form = doc.getForm();
        form.getTextField('person_2.name').setText('Changed');
        form.getRadioGroup('colour_2').select('red');
        const filled = await doc.save();
        const objects = await (await T.open(filled)).getFieldObjects();
        const widgets = await (await (await T.open(filled)).getPage(5)).getAnnotations();
        return {
            notices, fields,
            before: await M.values(bytes),
            after: await M.values(filled),
            names: Object.keys(objects).sort(),
            shown: widgets.filter(item => item.fieldName === 'person_2.name').map(item => item.fieldValue)
        };
    });
    const values = (name, suffix, colour) => [`person${suffix}.name=${name}/2`, `agree${suffix}=true/1`, `colour${suffix}=${colour}/2`, `size${suffix}=M/1`];
    assert.deepEqual(result.notices, []);
    assert.deepEqual(result.before, [...values('Ann', '', 'blue'), ...values('Bob', '_2', 'blue'), ...values('Bob', '_3', 'blue')]);
    assert.deepEqual(result.after, [...values('Ann', '', 'blue'), ...values('Changed', '_2', 'red'), ...values('Bob', '_3', 'blue')]);
    assert.equal(result.fields, 12);
    assert.ok(result.names.includes('person_3.name'));
    assert.deepEqual(result.shown, ['Changed']);
});

test('merge combines the fonts and defaults of forms', async () => {
    const page = await openMerge();
    const result = await page.evaluate(async () => {
        const { PDFDocument, PDFName, PDFString } = PDFLib;
        const N = key => PDFName.of(key);
        const make = (title, font, size) => M.withForm('x', (doc, form) => {
            const dict = form.acroForm.dict;
            dict.set(N('DR'), doc.context.obj({ Font: { Helv: doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: font })) } }));
            dict.set(N('DA'), PDFString.of(`/Helv ${size} Tf 0 g`));
            dict.set(N('XFA'), PDFString.of('xfa'));
            const field = form.getTextField('person.name');
            field.acroField.dict.delete(N('DA'));
            field.acroField.getWidgets().forEach(widget => widget.dict.delete(N('DA')));
            field.acroField.dict.set(N('T'), PDFString.of(title));
            dict.set(N('CO'), doc.context.obj([field.ref]));
        });
        const files = [await make('a', 'Helvetica', 10), await make('b', 'Courier', 12), await make('c', 'Helvetica', 14)];
        const read = async options => {
            const { bytes, notices } = await M.merge(files, options);
            const doc = await PDFDocument.load(bytes);
            const dict = doc.getForm().acroForm.dict;
            const fonts = dict.lookup(N('DR')).lookup(N('Font'));
            const inherited = field => {
                const own = field.lookup(N('DA'));
                const parent = field.lookup(N('Parent'));
                return own ? own.asString() : parent ? inherited(parent) : dict.lookup(N('DA')).asString();
            };
            return {
                notices: notices.length,
                xfa: dict.has(N('XFA')),
                order: dict.lookup(N('CO')).size(),
                fonts: fonts.keys().filter(key => /^\/Helv(_|$)/.test(String(key))).map(key => key + fonts.lookup(key).get(N('BaseFont'))),
                texts: doc.getForm().getFields().filter(field => field.getText).map(field => inherited(field.acroField.getWidgets()[0].dict))
            };
        };
        return { original: await read(), larger: await read({ pageSize: 'a3' }) };
    });
    assert.deepEqual(result.original, {
        notices: 2, xfa: false, order: 1, fonts: ['/Helv/Helvetica', '/Helv_2/Courier'],
        texts: ['/Helv 10 Tf 0 g', '/Helv_2 12 Tf 0 g', '/Helv 14 Tf 0 g']
    });
    assert.deepEqual(result.larger.texts, ['/Helv 21.047 Tf 0 g', '/Helv_2 25.257 Tf 0 g', '/Helv 29.466 Tf 0 g']);
});

test('merge shows a signature but does not keep it as valid', async () => {
    const page = await openMerge();
    const result = await page.evaluate(async () => {
        const signed = await M.withForm('Ann', M.addSignatures);
        const { bytes } = await M.merge([await T.pdf(['x']), signed]);
        const pixel = await T.pixel(bytes, 2, 150 / 400, 1 - 125 / 500);

        T.choose('mergeFileInput', T.file(signed, '<b>.pdf'), T.file(signed, '<b>.pdf'));
        document.getElementById('mergePageSize').value = 'original';
        document.getElementById('mergePdfBtn').click();
        await T.until(() => T.isShown('mergeResult'), 'the result');
        return {
            pixel,
            fields: await M.values(bytes),
            signature: /ByteRange/.test(await T.dump(bytes)),
            info: document.getElementById('mergeInfo').textContent
        };
    });
    assert.deepEqual(result.pixel, [0, 255, 0]);
    assert.ok(result.fields.includes('empty=null/1'));
    assert.ok(!result.fields.some(field => field.startsWith('signed')));
    assert.equal(result.signature, false);
    assert.match(result.info, /^Size: [^.]+(\.\d+)? \w+\. The digital signature in "<b>\.pdf" is no longer valid after merging\. Only its appearance was kept\.$/);
    assert.deepEqual(page.errors, []);
});

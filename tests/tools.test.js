// What the tools produce. Each test calls an engine in the browser and reads its output back.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, useSite } = require('./helpers');

const open = useSite();
const run = (name, inPage, check, ...args) => test(name, async () => {
    const page = await open();
    try {
        check(await page.evaluate(inPage, ...args));
    } finally {
        await page.close();
    }
});

run('merge: page order, page numbers and sizes', async () => {
    const files = [T.file(await T.pdf(['A1', 'A2'])), T.file(await T.pdf(['B1'], page => page.setRotation(PDFLib.degrees(90))))];
    const numbered = await MergeEngine.mergePDFs(files, { pageSize: 'original', addPageNumbers: true });
    const a4 = await PDFLib.PDFDocument.load(await MergeEngine.mergePDFs(files, { pageSize: 'a4' }));
    return { text: await T.text(numbered), a4: a4.getPages().map(page => [page.getWidth(), page.getHeight()].map(Math.round)) };
}, ({ text, a4 }) => {
    assert.deepEqual(text, ['A1Page 1 of 3', 'A2Page 2 of 3', 'B1Page 3 of 3']);
    // The rotated page is shown in landscape on a landscape sheet, stored as 595 x 842 plus its rotation
    assert.deepEqual(a4, [[595, 842], [595, 842], [595, 842]]);
});

run('split: ranges, split points and invalid input', async () => {
    const file = T.file(await T.pdf(['1', '2', '3', '4', '5']));
    const read = async parts => Promise.all(parts.map(async part => (await T.text(part.blob)).join('')));
    let error = '';
    try { SplitEngine.parsePageList('1-3, abc', 5); } catch (err) { error = err.message; }
    return {
        at: await read(await SplitEngine.splitAtPages(file, [3])),
        ranges: await read(await SplitEngine.splitByRanges(file, SplitEngine.parsePageList('1-2, 4-', 5))),
        single: await read(await SplitEngine.extractPages(file, SplitEngine.parsePageList('5, 1-2', 5).flat())),
        error
    };
}, result => {
    assert.deepEqual(result.at, ['12', '345']);
    assert.deepEqual(result.ranges, ['12', '45']);
    assert.deepEqual(result.single, ['1', '2', '5']);
    assert.match(result.error, /"abc" is not a valid page number/);
});

run('redact: marked text is removed from the file, not only covered', async () => {
    const source = await T.pdf(['SECRET', 'PUBLIC']);
    const output = await RedactEngine.redactPages(source.slice().buffer,
        { 1: [{ xRatio: 0, yRatio: 0, widthRatio: 1, heightRatio: 0.4 }] });
    const has = async (bytes, word) => {
        const hex = Array.from(word, c => c.charCodeAt(0).toString(16)).join('');
        const dump = await T.dump(bytes);
        return dump.includes(word) || dump.toLowerCase().includes(hex);
    };
    return {
        text: await T.text(output), pixel: await T.pixel(output, 1, 0.2, 0.2),
        before: await has(source, 'SECRET'), after: await has(output, 'SECRET')
    };
}, result => {
    assert.deepEqual(result.text, ['', 'PUBLIC']);
    assert.ok(result.pixel.every(value => value < 10), 'the box is black');
    assert.equal(result.before, true);
    assert.equal(result.after, false);
});

run('metadata: document fields and photo EXIF are removed', async () => {
    const jpeg = new Uint8Array(await (await T.image(60, 40, 'image/jpeg', T.noise)).arrayBuffer());
    const exif = new TextEncoder().encode('Exif\0\0PHOTO-SECRET');
    const photo = new Uint8Array([...jpeg.slice(0, 2), 0xFF, 0xE1, 0, exif.length + 2, ...exif, ...jpeg.slice(2)]);
    const source = await T.pdf(['Body'], async (page, i, doc) => {
        doc.setTitle('TITLE-SECRET');
        page.drawImage(await doc.embedJpg(photo), { x: 0, y: 0 });
    });
    const output = await MetadataEngine.scrubPdfMetadata(source.slice().buffer);
    const { title } = await MetadataEngine.readPdfMetadata(output.slice().buffer);
    return {
        title, text: await T.text(output),
        before: (await T.latin1(source)).includes('PHOTO-SECRET'), after: (await T.latin1(output)).includes('PHOTO-SECRET')
    };
}, result => {
    assert.deepEqual(result, { title: '', text: ['Body'], before: true, after: false });
});

run('flatten: field values and annotations become part of the page', async () => {
    const source = await T.pdf(['Form'], (page, i, doc) => {
        const field = doc.getForm().createTextField('name');
        field.setText('Ann');
        field.addToPage(page, { x: 40, y: 200, width: 200, height: 30 });
        page.node.addAnnot(doc.context.register(doc.context.obj({
            Type: 'Annot', Subtype: 'Square', Rect: [40, 40, 140, 140], C: [1, 0, 0], IC: [1, 0, 0]
        })));
    });
    const { bytes } = await FlattenEngine.flattenWithReport(T.file(source));
    const annotations = await (await (await T.open(bytes)).getPage(1)).getAnnotations();
    return { text: await T.text(bytes), annotations: annotations.length, pixel: await T.pixel(bytes, 1, 0.22, 0.82) };
}, result => {
    assert.match(result.text[0], /Form.*Ann/);
    assert.equal(result.annotations, 0);
    assert.deepEqual(result.pixel, [255, 0, 0]);
});

run('n-up: blank and rotated pages', async () => {
    const source = await T.pdf(['P1', '', 'P3', 'P4', 'P5'], (page, i) => { if (i === 2) page.setRotation(PDFLib.degrees(90)); });
    return T.text(await NupEngine.imposePdf(T.file(source), { nup: 4, orientation: 'portrait', paperSize: 'A4' }));
}, text => assert.deepEqual(text, ['P1P3P4', 'P5']));

run('sign: the signature lands where it was placed, also on a rotated page', async () => {
    const source = await T.pdf(['One', 'Two'], (page, i) => { if (i === 1) page.setRotation(PDFLib.degrees(90)); });
    const image = await T.image(100, 50, 'image/png', (ctx, w, h) => { ctx.fillStyle = '#00f'; ctx.fillRect(0, 0, w, h); });
    const place = pageNumber => ({ image, pageNumber, xRatio: 0.5, yRatio: 0.6, widthRatio: 0.2, heightRatio: 0.1 });
    const output = await SignEngine.signPages(source.slice().buffer, [place(1), place(2)]);
    return Promise.all([1, 2].flatMap(n => [T.pixel(output, n, 0.6, 0.65), T.pixel(output, n, 0.45, 0.65)]));
}, pixels => {
    const [blue, white] = [[0, 0, 255], [255, 255, 255]];
    assert.deepEqual(pixels, [blue, white, blue, white]);
});

run('extract images: a shared image is found once', async () => {
    const png = await (await T.image(60, 40, 'image/png', T.noise)).arrayBuffer();
    let embedded;
    const source = await T.pdf(['One', 'Two'], async (page, i, doc) => {
        embedded = embedded || await doc.embedPng(png);
        page.drawImage(embedded, { x: 10, y: 10 });
    });
    const { images, failed } = await PDFProcessor.extractImagesFromPDF(T.file(source), { minSize: 0 });
    return { sizes: images.map(image => [image.width, image.height]), failed };
}, result => assert.deepEqual(result, { sizes: [[60, 40]], failed: 0 }));

run('compress: PDF images shrink and text stays, image targets are met', async () => {
    const photo = await T.image(1200, 900, 'image/jpeg', T.noise);
    const source = await T.pdf(['Keep me'], async (page, i, doc) =>
        page.drawImage(await doc.embedJpg(await photo.arrayBuffer()), { x: 0, y: 0, width: 400, height: 300 }));
    const pdf = await CompressEngine.compressPDF(T.file(source), { strategy: 'balanced' });
    const image = await CompressEngine.compressToTargetSize(T.file(photo, 'photo.jpg', 'image/jpeg'), 100);
    return {
        ratio: pdf.compressedSize / pdf.originalSize, text: await T.text(pdf.pdfBlob),
        imageKB: image.blob.size / 1024, achieved: image.achieved
    };
}, result => {
    assert.ok(result.ratio < 0.8, `compressed to ${result.ratio} of the original`);
    assert.deepEqual(result.text, ['Keep me']);
    assert.ok(result.achieved && result.imageKB <= 100, `${result.imageKB} KB`);
});

run('image converter: files really have the chosen format', async () => {
    const png = T.file(await T.image(40, 30, 'image/png', T.noise), 'a.png', 'image/png');
    const starts = {};
    for (const format of ['jpg', 'webp', 'bmp', 'ico']) {
        const { blob } = await ImageConverter.convertImage(png, format);
        starts[format] = (await T.latin1(blob)).slice(0, 12);
    }
    return starts;
}, starts => {
    assert.ok(starts.jpg.startsWith('\u00ff\u00d8'));
    assert.match(starts.webp, /^RIFF[^]{4}WEBP/);
    assert.ok(starts.bmp.startsWith('BM'));
    assert.ok(starts.ico.startsWith('\0\0\u0001\0'));
});

run('batch: good files are processed, broken ones are reported', async () => {
    const pdf = await T.pdf(['Body'], (page, i, doc) => doc.setTitle('TITLE-SECRET'));
    const { results, zipBlob } = await BatchEngine.processBatch(
        [T.file(pdf, 'good.pdf'), T.file(new Uint8Array(500), 'bad.pdf')], 'scrub-metadata');
    const zip = await JSZip.loadAsync(zipBlob);
    const files = Object.values(zip.files).filter(entry => !entry.dir);
    return { status: results.map(result => result.status), text: await T.text(await files[0].async('uint8array')), count: files.length };
}, result => assert.deepEqual(result, { status: ['success', 'error'], text: ['Body'], count: 1 }));

run('protected PDFs: owner restrictions open, passwords give a clear message', async (restricted, locked) => {
    let error = '';
    try { await PdfLoader.load(T.bytes(locked)); } catch (err) { error = err.message; }
    return { pages: (await PdfLoader.load(T.bytes(restricted))).getPageCount(), error };
}, result => {
    assert.ok(result.pages > 0);
    assert.match(result.error, /password-protected/);
}, fixture('restricted.pdf'), fixture('password.pdf'));

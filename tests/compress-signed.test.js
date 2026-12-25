// Compressing breaks a digital signature, so the tool warns about it first
const test = require('node:test');
const assert = require('node:assert/strict');
const { useSite } = require('./helpers');

const open = useSite();

test('compress: warns before breaking a digital signature, and only then', async () => {
    const page = await open('/?tool=compress');
    const result = await page.evaluate(async () => {
        const { PDFDocument, PDFName, PDFHexString } = PDFLib;
        const make = async change => {
            const doc = await PDFDocument.load(await T.pdf(['Contract']));
            const { context, catalog } = doc;
            const signature = context.register(context.obj({
                Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 10, 20, 10], Contents: PDFHexString.of('00'.repeat(50))
            }));
            const add = (...fields) => catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: fields }));
            change(context, signature, add, catalog);
            context.register(context.stream('0 0 m '.repeat(5000))); // Something to save
            return T.file(await doc.save({ useObjectStreams: false }));
        };
        const field = (context, entries) => context.register(context.obj(entries));
        const files = {
            signed: await make((c, signature, add) => add(field(c, { FT: 'Sig', T: PDFHexString.fromText('a'), V: signature }))),
            child: await make((c, signature, add) => add(field(c, { FT: 'Sig', Kids: [field(c, { V: signature })] }))),
            permission: await make((c, signature, add, catalog) => catalog.set(PDFName.of('Perms'), c.obj({ DocMDP: signature }))),
            // The signature is in the file, but not in the field
            empty: await make((c, signature, add) => add(field(c, { FT: 'Sig', T: PDFHexString.fromText('a') }))),
            image: T.file(await T.image(50, 50, 'image/png', T.noise), 'signature.png', 'image/png')
        };

        const button = document.getElementById('compressBtn');
        const choose = async file => {
            T.choose('compressFileInput', file);
            await T.until(() => !button.disabled, 'the check of the file');
            return T.isShown('compressSignedWarning');
        };
        const compress = async () => {
            button.click();
            await T.until(() => T.isShown('compressResult') && !button.disabled, 'the result');
            return { note: document.getElementById('compressNote').textContent, warning: T.isShown('compressSignedWarning') };
        };

        const warned = {};
        for (const [name, file] of Object.entries(files)) warned[name] = await choose(file);
        await choose(files.signed);
        const changed = await compress();
        document.querySelector('.compression-mode[data-mode="size"]').click();
        const again = T.isShown('compressSignedWarning');
        document.getElementById('targetSizeInput').value = 500;
        const unchanged = await compress();
        await choose(files.empty);
        document.querySelector('.compression-mode[data-mode="quality"]').click();
        const unsigned = await compress();
        return { warned, changed, again, unchanged, unsigned };
    });

    assert.deepEqual(result.warned, { signed: true, child: true, permission: true, empty: false, image: false });
    assert.match(result.changed.note, /signature is not valid in the compressed file/);
    assert.equal(result.changed.warning, false);
    assert.equal(result.again, true);
    assert.match(result.unchanged.note, /left unchanged/);
    assert.doesNotMatch(result.unchanged.note, /signature/);
    assert.equal(result.unchanged.warning, false);
    assert.doesNotMatch(result.unsigned.note, /signature/);
    assert.deepEqual(page.errors, []);
});

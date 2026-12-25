// Lock PDF: the two passwords and the permissions written to the file
const test = require('node:test');
const assert = require('node:assert/strict');
const { useSite } = require('./helpers');

const open = useSite();
const PRINT = 0x804, COPY = 0x10, EDIT = 0x408, COMMENT = 0x120;
const ALL = PRINT | COPY | EDIT | COMMENT;

// Fills in the form, locks the open file and reads the saved one back
function lockHelpers() {
    T.set = (id, value) => {
        const input = document.getElementById(id);
        if (typeof value === 'boolean') input.checked = value;
        else input.value = value;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    T.load = async () => {
        T.captureDownloads();
        T.choose('lockFileInput', T.file(await T.pdf(['Private'])));
        await T.until(() => !document.getElementById('lockPdfBtn').disabled, 'the file');
        T.set('passwordInput', 'Open-123');
        T.set('confirmPasswordInput', 'Open-123');
    };
    T.lock = async () => {
        document.getElementById('lockPdfBtn').click();
        await T.until(() => T.isShown('lockResult'), 'the result');
        document.getElementById('downloadLockedBtn').click();
        return T.saved.pop().blob;
    };
    T.tryOpen = (blob, password) => T.text(blob, password).then(pages => pages[0], error => error.name);
    T.flags = async blob => {
        const doc = await PDFLib.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
        const { PDFName } = PDFLib;
        return doc.context.lookup(doc.context.trailerInfo.Encrypt).get(PDFName.of('P')).asNumber();
    };
}

for (const level of ['128', '256']) {
    test(`lock: AES-${level} takes both passwords and writes the permissions`, async () => {
        const page = await open('/?tool=lock');
        await page.evaluate(lockHelpers);
        const result = await page.evaluate(async level => {
            await T.load();
            T.set('encryptionLevel', level);
            const byDefault = await T.lock();
            const out = { flags: [await T.flags(byDefault)], opened: [] };
            T.set('ownerPasswordInput', 'Owner-456');
            for (const id of ['allowPrinting', 'allowCopying', 'allowEditing', 'allowComments', 'none']) {
                ['allowPrinting', 'allowCopying', 'allowEditing', 'allowComments'].forEach(other => T.set(other, other === id));
                out.flags.push(await T.flags(await T.lock()));
            }
            const locked = await T.lock(); // nothing allowed
            for (const password of ['Open-123', 'Owner-456', 'Wrong-789', undefined]) {
                out.opened.push(await T.tryOpen(locked, password));
            }
            return out;
        }, level);
        assert.deepEqual(result.flags.map(flags => flags & ALL), [PRINT, PRINT, COPY, EDIT, COMMENT, 0]);
        assert.ok(result.flags.every(flags => flags & 0x200), 'screen readers are always allowed');
        assert.deepEqual(result.opened, ['Private', 'Private', 'PasswordException', 'PasswordException']);
        assert.deepEqual(page.errors, []);
    });
}

test('lock: without a second password the open password is not the owner password', async () => {
    const page = await open('/?tool=lock');
    await page.evaluate(lockHelpers);
    const owners = await page.evaluate(async () => {
        const owners = [];
        const encrypt = PDFLib.PDFDocument.prototype.encrypt;
        PDFLib.PDFDocument.prototype.encrypt = function(options) {
            owners.push(options.ownerPassword);
            return encrypt.call(this, options);
        };
        await T.load();
        await T.lock();
        await T.lock();
        return owners;
    });
    assert.match(owners[0], /^[0-9a-f]{32}$/);
    assert.notEqual(owners[0], owners[1]);
});

test('lock: a bad second password is refused and any change drops the result', async () => {
    const page = await open('/?tool=lock');
    await page.evaluate(lockHelpers);
    const result = await page.evaluate(async () => {
        await T.load();
        const refused = [];
        for (const owner of ['Open-123', 'abc', '\u5bc6\u7801\u5bc6\u7801']) {
            T.set('ownerPasswordInput', owner);
            document.getElementById('lockPdfBtn').click();
            refused.push(!document.getElementById('lockPdfBtn').disabled && !T.isShown('lockResult'));
        }
        T.set('ownerPasswordInput', '');
        const kept = [];
        const changes = [['passwordInput', 'Open-123'], ['confirmPasswordInput', 'Open-123'], ['ownerPasswordInput', 'Owner-456'],
            ['encryptionLevel', '128'], ['allowPrinting', false], ['allowCopying', true], ['allowEditing', true], ['allowComments', true]];
        for (const [id, value] of changes) {
            await T.lock();
            T.set(id, value);
            document.getElementById('downloadLockedBtn').click();
            if (T.isShown('lockResult') || T.saved.length) kept.push(id);
        }
        // A change while the file is being locked
        document.getElementById('lockPdfBtn').click();
        T.set('allowPrinting', true);
        await T.until(() => !document.getElementById('lockPdfBtn').disabled, 'the button');
        if (T.isShown('lockResult')) kept.push('while locking');
        return { refused, kept };
    });
    assert.deepEqual(result, { refused: [true, true, true], kept: [] });
});

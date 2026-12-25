// The site as people use it: navigation, uploads, buttons and downloads
const test = require('node:test');
const assert = require('node:assert/strict');
const { useSite } = require('./helpers');

const open = useSite();
const TOOLS = [
    'image-to-pdf', 'crop', 'resize', 'photo-resizer', 'compress-image', 'rotate-image', 'watermark', 'merge', 'split',
    'rotate', 'extract-pages', 'extract', 'organize-pdf', 'compress', 'lock', 'sign-pdf', 'metadata-scrubber',
    'redact-pdf', 'remove-pages', 'ocr-pdf', 'pdf-to-jpg', 'image-converter', 'remove-bg', 'pdf-to-docx',
    'grayscale-pdf', 'flatten-pdf', 'nup-pdf', 'compare-pdf', 'batch-folder', 'image-editor'
];

test('every tool opens without errors and fits a phone', async () => {
    const page = await open();
    await page.setViewport({ width: 390, height: 844 });
    const problems = [];
    for (const tool of TOOLS) {
        const state = await page.evaluate(async name => {
            Router.navigate(name);
            await new Promise(resolve => setTimeout(resolve, 100));
            return {
                route: Router.getCurrentRoute(),
                length: document.getElementById('toolContent').textContent.trim().length,
                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                widest: [...document.querySelectorAll('#toolContent *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(-3).map(e => e.tagName + '#' + e.id + '.' + e.className).join(' ')
            };
        }, tool);
        if (state.route !== tool || state.length < 20) problems.push(`${tool}: did not open`);
        if (state.overflow > 0) problems.push(`${tool}: ${state.overflow}px wider than the screen (${state.widest})`);
    }
    assert.deepEqual(problems.concat(page.errors), []);
});

test('links open a tool directly and the Back button works', async () => {
    const page = await open('/?tool=split');
    assert.equal(await page.evaluate(() => Router.getCurrentRoute()), 'split');
    await page.evaluate(() => Router.navigate('merge'));
    await page.goBack();
    await page.waitForFunction(() => Router.getCurrentRoute() === 'split', { timeout: 5000 });
});

test('static pages open without errors', async () => {
    for (const name of ['privacy', 'support', 'license', 'open-source', 'github']) {
        const page = await open(`/${name}.html`);
        assert.deepEqual(page.errors, [], name);
        await page.close();
    }
});

test('rotate: the saved file matches the preview, however often it is created', async () => {
    const page = await open('/?tool=rotate');
    const angles = await page.evaluate(async () => {
        T.captureDownloads();
        T.choose('rotateFileInput', T.file(await T.pdf(['1', '2'])));
        const turn = await T.until(() => document.querySelector('.rotate-btn[data-page="2"][data-angle="90"]'), 'the pages');
        turn.click();
        for (let i = 0; i < 2; i++) {
            document.getElementById('rotatePdfBtn').click();
            await T.until(() => T.isShown('rotateResult'), 'the result');
            document.getElementById('downloadRotateBtn').click();
            await T.until(() => !document.getElementById('rotatePdfBtn').disabled, 'the button');
        }
        return Promise.all(T.saved.map(async ({ blob }) =>
            (await PDFLib.PDFDocument.load(await blob.arrayBuffer())).getPages().map(p => p.getRotation().angle)));
    });
    assert.deepEqual(angles, [[0, 90], [0, 90]]);
});

test('lock: the file needs the password', async () => {
    const page = await open('/?tool=lock');
    const result = await page.evaluate(async () => {
        T.captureDownloads();
        T.choose('lockFileInput', T.file(await T.pdf(['Private'])));
        await T.until(() => !document.getElementById('lockPdfBtn').disabled, 'the file');
        ['passwordInput', 'confirmPasswordInput'].forEach(id => {
            const input = document.getElementById(id);
            input.value = 'Secret123';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        document.getElementById('lockPdfBtn').click();
        await T.until(() => T.isShown('lockResult'), 'the result');
        document.getElementById('downloadLockedBtn').click();
        const { blob } = T.saved[0];
        let error = '';
        try { await T.text(blob); } catch (err) { error = err.name; }
        return { error, text: await T.text(blob, 'Secret123') };
    });
    assert.deepEqual(result, { error: 'PasswordException', text: ['Private'] });
});

test('leaving a tool drops its result', async () => {
    const page = await open('/?tool=split');
    const shown = await page.evaluate(async () => {
        T.choose('splitFileInput', T.file(await T.pdf(['1', '2', '3'])));
        await T.until(() => !document.getElementById('splitPdfBtn').disabled, 'the file');
        document.getElementById('pageRanges').value = '1-2,3';
        document.getElementById('splitPdfBtn').click();
        await T.until(() => T.isShown('splitResult'), 'the result');
        Router.navigate('home');
        Router.navigate('split');
        return T.isShown('splitResult');
    });
    assert.equal(shown, false);
});

test('file names cannot inject HTML', async () => {
    const page = await open('/?tool=merge');
    const result = await page.evaluate(async () => {
        const name = '<img src=x onerror="window.pwned=1">.pdf';
        T.choose('mergeFileInput', T.file(await T.pdf(['1']), name));
        await T.until(() => document.getElementById('pdfList').textContent.includes('onerror'), 'the file list');
        await new Promise(resolve => setTimeout(resolve, 300));
        return { ran: !!window.pwned, images: document.querySelectorAll('#pdfList img[src="x"]').length };
    });
    assert.deepEqual(result, { ran: false, images: 0 });
});

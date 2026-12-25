// Text recognition: every run reports its progress to its own screen. Tesseract is replaced, so no language data is downloaded
const test = require('node:test');
const assert = require('node:assert/strict');
const { useSite } = require('./helpers');

const open = useSite();

// Like the real worker: one logger for its whole life, and failures are plain strings that also go to errorHandler.
// recognize() waits until the test calls OCR.jobs[n].finish() or .fail()
function stubTesseract() {
    const OCR = window.OCR = { workers: [], jobs: [], failNextDownload: false };
    window.Tesseract = {
        createWorker: async (lang, oem, { logger, errorHandler }) => {
            OCR.workers.push(lang);
            logger({ status: 'loading ' + lang, progress: 1 });
            if (OCR.failNextDownload) {
                OCR.failNextDownload = false;
                errorHandler('no connection');
                return new Promise(() => {}); // Tesseract 5 never settles here
            }
            return {
                recognize: () => new Promise((resolve, reject) => {
                    OCR.jobs.push({
                        progress: value => logger({ status: 'recognizing text', progress: value }),
                        finish: text => resolve({ data: { text, confidence: 90 } }),
                        fail: message => { errorHandler(message); reject(message); }
                    });
                }),
                terminate: async () => {}
            };
        }
    };
}

test('ocr engine: each run gets its own progress from the shared worker', async () => {
    const page = await open();
    await page.evaluate(stubTesseract);
    const result = await page.evaluate(async () => {
        const seen = {};
        const start = (name, lang) => {
            seen[name] = [];
            return OcrEngine.recognizeImage(name, lang, m => seen[name].push(m.status + ' ' + m.progress))
                .then(r => r.text, err => 'failed: ' + (err.message || err));
        };
        const job = n => T.until(() => OCR.jobs[n], 'job ' + n);
        const texts = [];

        // The second run is asked for while the first one is still busy
        const first = start('first', 'eng');
        const second = start('second', 'eng');
        (await job(0)).progress(0.5);
        OCR.jobs[0].finish('one');
        texts.push(await first);
        (await job(1)).progress(0.6);
        OCR.jobs[1].fail('bad image');
        texts.push(await second);

        const third = start('third', 'eng');
        (await job(2)).progress(0.7);
        OCR.jobs[2].finish('three');
        texts.push(await third);

        OCR.failNextDownload = true;
        texts.push(await start('offline', 'fra'));
        const french = start('french', 'fra');
        (await job(3)).progress(0.8);
        OCR.jobs[3].finish('quatre');
        texts.push(await french);
        return { seen, texts, workers: OCR.workers };
    });
    assert.deepEqual(result, {
        seen: {
            first: ['loading eng 1', 'recognizing text 0.5'],
            second: ['recognizing text 0.6'],
            third: ['recognizing text 0.7'],
            offline: ['loading fra 1'],
            french: ['loading fra 1', 'recognizing text 0.8']
        },
        texts: ['one', 'failed: bad image', 'three', 'failed: no connection', 'quatre'],
        workers: ['eng', 'fra', 'fra']
    });
    assert.deepEqual(page.errors, []);
});

test('ocr tool: the progress shown is that of the current file, also after leaving and returning', async () => {
    const page = await open('/?tool=ocr-pdf');
    await page.evaluate(stubTesseract);
    const result = await page.evaluate(async () => {
        const el = id => document.getElementById(id);
        const label = () => el('ocrProgressText').textContent;
        const read = async (name, n) => {
            T.choose('ocrFileInput', T.file(new Uint8Array(4), name, 'image/png'));
            el('btnStartOcr').click();
            if (n !== undefined) await T.until(() => OCR.jobs[n], 'job ' + n);
        };
        const shown = {};

        await read('a.png', 0);
        OCR.jobs[0].progress(0.4);
        shown.first = label();
        OCR.jobs[0].finish('one');
        await T.until(() => T.isShown('ocrResultSection'), 'the first text');

        // Right away, while the first run is about to hide its progress
        await read('b.png', 1);
        shown.reset = label();
        OCR.jobs[1].progress(0.5);
        await new Promise(resolve => setTimeout(resolve, 800));
        shown.second = label();
        shown.stillShown = T.isShown('ocrProgress');

        // Leave during the second run, return and start a third
        const oldText = el('ocrProgressText');
        Router.navigate('merge');
        OCR.jobs[1].progress(0.9);
        shown.detached = oldText.textContent;
        Router.navigate('ocr-pdf');
        await read('c.png');
        OCR.jobs[1].progress(0.95);
        shown.waiting = label();
        OCR.jobs[1].finish('two');
        await T.until(() => OCR.jobs[2], 'job 2');
        OCR.jobs[2].progress(0.6);
        shown.third = label();
        shown.busy = el('btnStartOcr').disabled;
        shown.oldResult = T.isShown('ocrResultSection');
        OCR.jobs[2].finish('three');
        await T.until(() => T.isShown('ocrResultSection'), 'the third text');
        shown.text = el('ocrOutputText').value;
        shown.workers = OCR.workers.length;
        return shown;
    });
    assert.deepEqual(result, {
        first: 'Recognizing text (40%)',
        reset: 'Starting the text reader...',
        second: 'Recognizing text (50%)',
        stillShown: true,
        detached: 'Recognizing text (50%)',
        waiting: 'Starting the text reader...',
        third: 'Recognizing text (60%)',
        busy: true,
        oldResult: false,
        text: 'three',
        workers: 1
    });
    assert.deepEqual(page.errors, []);
});

test('ocr tool: a slow PDF does not fill the page list of the file chosen after it', async () => {
    const page = await open('/?tool=ocr-pdf');
    const result = await page.evaluate(async () => {
        const waiting = [];
        PdfLoader.openWithPdfJs = task => {
            task.promise.catch(() => {}); // The files are not real PDFs
            return new Promise(resolve => waiting.push(numPages => resolve({ numPages })));
        };
        const pages = () => T.isShown('ocrPageSelectGroup') ? document.getElementById('ocrPageSelect').options.length : 0;
        const choose = async (name, type, n) => {
            T.choose('ocrFileInput', T.file(new Uint8Array(4), name, type));
            if (n !== undefined) await T.until(() => waiting[n], name);
        };
        const settle = () => new Promise(resolve => setTimeout(resolve, 50));
        const shown = {};

        await choose('slow.pdf', 'application/pdf', 0);
        await choose('quick.pdf', 'application/pdf', 1);
        waiting[1](3);
        await T.until(pages, 'the pages of the quick file');
        waiting[0](9);
        await settle();
        shown.quick = pages();

        await choose('slow.pdf', 'application/pdf', 2);
        shown.whileReading = pages();
        await choose('photo.png', 'image/png');
        waiting[2](9);
        await settle();
        shown.photo = pages();
        return shown;
    });
    assert.deepEqual(result, { quick: 3, whileReading: 0, photo: 0 });
    assert.deepEqual(page.errors, []);
});

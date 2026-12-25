// Serves the site and opens it in headless Chrome. Runs on GitHub Actions, see .github/workflows/tests.yml
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { before, after } = require('node:test');
const puppeteer = require('puppeteer');

const ROOT = path.resolve(__dirname, '..');
const TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2'
};

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name)).toString('base64');

// Available to the tests inside the page as window.T
function pageHelpers() {
    const T = window.T = { saved: [] };
    T.bytes = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    T.file = (bytes, name = 'test.pdf', type = 'application/pdf') => new File([bytes], name, { type });

    /** One page per label; each(page, index, doc) can change it */
    T.pdf = async (labels, each) => {
        const doc = await PDFLib.PDFDocument.create();
        const font = await doc.embedFont('Helvetica');
        for (const [i, label] of labels.entries()) {
            const page = doc.addPage([400, 500]);
            if (label) page.drawText(label, { x: 40, y: 400, size: 30, font });
            if (each) await each(page, i, doc);
        }
        return doc.save();
    };
    T.open = async (data, password) => {
        const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
        return pdfjsLib.getDocument({ data: new Uint8Array(bytes).slice(), password }).promise;
    };
    T.text = async (data, password) => {
        const pdf = await T.open(data, password);
        const pages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const content = await (await pdf.getPage(i)).getTextContent();
            pages.push(content.items.map(item => item.str).join(''));
        }
        return pages;
    };
    /** Colour of the displayed page at a position from 0 to 1 */
    T.pixel = async (data, pageNumber, x, y) => {
        const page = await (await T.open(data)).getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const canvasContext = canvas.getContext('2d');
        await page.render({ canvasContext, viewport }).promise;
        return Array.from(canvasContext.getImageData(canvas.width * x, canvas.height * y, 1, 1).data.slice(0, 3));
    };
    T.image = async (width, height, type, draw) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        draw(canvas.getContext('2d'), width, height);
        return new Promise(resolve => canvas.toBlob(resolve, type, 0.95));
    };
    T.noise = (ctx, width, height) => {
        const image = ctx.createImageData(width, height);
        let seed = 1;
        for (let i = 0; i < image.data.length; i++) {
            seed = seed * 16807 % 2147483647;
            image.data[i] = i % 4 === 3 ? 255 : seed & 255;
        }
        ctx.putImageData(image, 0, 0);
    };
    T.latin1 = async data => new TextDecoder('latin1').decode(data instanceof Blob ? await data.arrayBuffer() : data);
    /** Everything stored in a PDF, decompressed */
    T.dump = async bytes => {
        const doc = await PDFLib.PDFDocument.load(bytes);
        let text = await T.latin1(bytes);
        for (const [, object] of doc.context.enumerateIndirectObjects()) {
            text += String(object);
            if (!(object instanceof PDFLib.PDFRawStream)) continue;
            try {
                text += await T.latin1(PDFLib.decodePDFRawStream(object).decode());
            } catch (err) { /* image data */ }
        }
        return text;
    };
    T.until = async (check, what) => {
        for (let i = 0; i < 200; i++) {
            const value = await check();
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error('Waited too long for ' + what);
    };
    T.choose = (inputId, ...files) => {
        const transfer = new DataTransfer();
        files.forEach(file => transfer.items.add(file));
        const input = document.getElementById(inputId);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    T.isShown = id => {
        const element = document.getElementById(id);
        return !!element && element.getClientRects().length > 0;
    };
    T.captureDownloads = () => {
        DownloadHelpers.downloadBlob = (blob, name) => T.saved.push({ blob, name });
        window.saveAs = (blob, name) => T.saved.push({ blob, name });
    };
}

/** Starts a server and browser for one test file. Returns open(path) => page, with page.errors */
function useSite() {
    let server, browser, base;
    before(async () => {
        server = http.createServer((request, response) => {
            const name = decodeURIComponent(request.url.split('?')[0]);
            fs.readFile(path.join(ROOT, name === '/' ? 'index.html' : name), (err, data) => {
                response.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(name) || '.html'] || 'application/octet-stream' });
                response.end(err ? '' : data);
            });
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${server.address().port}`;
        browser = await puppeteer.launch({ args: ['--no-sandbox'] });
    });
    after(async () => {
        if (browser) await browser.close();
        if (server) server.close();
    });

    return async (url = '/') => {
        const page = await browser.newPage();
        page.errors = [];
        page.on('pageerror', err => page.errors.push(err.message));
        page.on('dialog', dialog => dialog.accept());
        await page.evaluateOnNewDocument(() => localStorage.setItem('izero-pdf-cache-consent', 'declined'));
        await page.goto(base + url, { waitUntil: 'load', timeout: 60000 });
        await page.evaluate(pageHelpers);
        return page;
    };
}

module.exports = { ROOT, fixture, useSite };

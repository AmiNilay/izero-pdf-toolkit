// The files of the site fit together: no browser needed
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ROOT } = require('./helpers');

const read = name => fs.readFileSync(path.join(ROOT, name), 'utf8');
const exists = name => fs.existsSync(path.join(ROOT, name));
const listJs = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? listJs(`${dir}/${entry.name}`) : entry.name.endsWith('.js') ? [`${dir}/${entry.name}`] : []);
const pages = fs.readdirSync(ROOT).filter(name => name.endsWith('.html') && !name.startsWith('google'));

test('all scripts have valid syntax', () => {
    for (const file of [...listJs('js'), 'sw.js']) execFileSync(process.execPath, ['--check', path.join(ROOT, file)]);
});

test('every file of the offline cache exists, and every script of the page is in it', () => {
    const cached = [...read('sw.js').split('];')[0].matchAll(/^\s*'\.\/([^']*)'/gm)].map(match => match[1]);
    assert.ok(cached.length > 40);
    assert.deepEqual(cached.filter(name => name && !exists(name.split('?')[0])), []);
    const scripts = [...read('index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map(match => match[1]);
    // Including ?v=, or a returning visitor gets a new page with old scripts
    assert.ok(scripts.length > 40);
    assert.deepEqual(scripts.filter(name => !cached.includes(name)), []);
});

test('every script in js/ is loaded by the page', () => {
    const html = read('index.html');
    assert.deepEqual(listJs('js').filter(name => !html.includes(`src="${name}?v=`)), []);
});

test('the app, the footers, the ?v= tags and the offline cache have the same version', () => {
    const version = (read('js/app.js').match(/version: '(\d+\.\d+\.\d+)'/) || [])[1];
    assert.ok(version, 'no version in js/app.js');
    assert.equal((read('sw.js').match(/CACHE_NAME = '([^']+)'/) || [])[1], `izero-pdf-v${version}`);
    for (const file of [...pages, 'sw.js']) {
        const tags = [...read(file).matchAll(/\?v=([^"'\s]+)["']/g)].map(match => match[1]);
        assert.ok(tags.length > 0, `${file} has no ?v= tags`);
        assert.deepEqual(tags.filter(tag => tag !== version), [], file);
    }
    for (const page of pages) {
        const footers = [...read(page).matchAll(/class="footer-version">([^<]*)</g)].map(match => match[1]);
        assert.deepEqual(footers, [`v${version}`], page);
    }
});

for (const page of pages) {
    test(`${page}: local files exist and ids are unique`, () => {
        const html = read(page).replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/g, '$1'); // Not the code of inline scripts
        const links = [...html.matchAll(/\s(?:src|href)="([^"#?]+)[^"]*"/g)].map(match => match[1])
            .filter(link => !/^([a-z]+:|\/\/)/i.test(link) && !link.includes('$') && link !== '/');
        assert.deepEqual(links.filter(link => !exists(link)), []);
        const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
        assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
    });
}

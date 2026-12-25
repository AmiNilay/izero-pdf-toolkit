/**
 * Home - The drop zone, the tool search and the movement on the home page.
 */

(function() {
    'use strict';

    const SHOWN_FIRST = 8;

    const plural = function(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); };
    const byId = function(id) { return document.getElementById(id); };

    function node(tag, className, text) {
        const e = document.createElement(tag);
        if (className) e.className = className;
        if (text) e.textContent = text;
        return e;
    }

    document.addEventListener('DOMContentLoaded', function() {
        if (!byId('homeTray')) return;
        initTray();
        initSearch();
        initMotion();
    });

    // ============================================
    // DROP ZONE
    // ============================================

    function initTray() {
        const tray = byId('homeTray');
        const input = byId('homeFileInput');
        const onHome = function() { return typeof Router === 'undefined' || Router.getCurrentRoute() === 'home'; };
        const hasFiles = function(e) { return e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'); };

        input.addEventListener('change', function() {
            const files = Array.from(input.files);
            input.value = ''; // So the same file can be picked again
            if (files.length) offer(files);
        });

        document.addEventListener('dragover', function(e) {
            if (!onHome() || !hasFiles(e)) return;
            e.preventDefault();
            tray.classList.add('over');
        });
        document.addEventListener('dragleave', function(e) {
            if (!e.relatedTarget) tray.classList.remove('over');
        });
        document.addEventListener('drop', function(e) {
            tray.classList.remove('over');
            if (!onHome() || !hasFiles(e)) return;
            e.preventDefault();
            const files = Array.from(e.dataTransfer.files);
            if (!files.length) return;
            offer(files);
            tray.scrollIntoView({ block: 'nearest' });
        });

        // Files belong to one visit: coming back home starts with an empty tray
        document.addEventListener('routechange', function(e) { if (e.detail.tool === 'home') clear(); });
    }

    function clear() {
        byId('trayFiles').hidden = true;
        byId('trayFiles').textContent = '';
        byId('trayIdle').hidden = false;
        byId('trayStatus').textContent = '';
    }

    /** Show the chosen files and the tools that can open them */
    function offer(files) {
        const pdfs = files.filter(function(f) { return ToolCatalog.kindOf(f) === 'pdf'; });
        const images = files.filter(function(f) { return ToolCatalog.kindOf(f) === 'image'; });
        const rest = files.length - pdfs.length - images.length;

        if (!pdfs.length && !images.length) {
            const ext = ToolCatalog.extensionOf(files[0]);
            draw({
                title: files.length === 1 ? files[0].name : plural(files.length, 'file'),
                note: files.length === 1 && ext ? 'iZeroPDF can\'t open .' + ext + ' files.' : 'iZeroPDF can\'t open ' + (files.length === 1 ? 'this file' : 'these files') + '.',
                ask: 'Try a PDF, or a JPG, PNG, WebP, GIF or BMP image.',
                again: true
            });
            return;
        }

        const skipped = rest ? ' ' + plural(rest, 'other file') + ' left out: not a PDF or an image.' : '';

        if (pdfs.length && images.length) {
            draw({
                title: plural(pdfs.length, 'PDF') + ' and ' + plural(images.length, 'image'),
                note: 'No tool opens both kinds at once.' + skipped,
                ask: 'Which do you want to work on?',
                buttons: [
                    { icon: 'merge', group: 'org', text: 'The ' + (pdfs.length === 1 ? 'PDF' : plural(pdfs.length, 'PDF')), run: function() { offer(pdfs); } },
                    { icon: 'image-to-pdf', group: 'con', text: 'The ' + (images.length === 1 ? 'image' : plural(images.length, 'image')), run: function() { offer(images); } }
                ]
            });
            return;
        }

        const kept = pdfs.length ? pdfs : images;
        const tools = ToolCatalog.toolsFor(kept);
        const size = FileHelpers.formatFileSize(kept.reduce(function(sum, f) { return sum + f.size; }, 0));
        const names = kept.slice(0, 3).map(function(f) { return f.name; }).join(', ') + (kept.length > 3 ? ' and ' + (kept.length - 3) + ' more' : '');
        draw({
            title: kept.length === 1 ? kept[0].name : plural(kept.length, pdfs.length ? 'PDF' : 'image'),
            note: (kept.length === 1 ? size : size + ' in total: ' + names) + '.' + skipped,
            ask: tools.length ? 'What do you want to do?' : 'No tool opens these files together. Try one at a time.',
            again: !tools.length,
            buttons: tools.map(function(id) {
                const tool = ToolCatalog.get(id);
                return { icon: id, group: tool.group, text: tool.name, run: function() { openWith(id, kept); } };
            })
        });
    }

    function openWith(id, files) {
        Router.navigate(id);
        ToolShell.open(files);
    }

    function draw(view) {
        const box = byId('trayFiles');
        const buttons = view.buttons || [];
        box.textContent = '';

        const head = node('div', 'tray-head');
        const name = node('div', 'tray-name');
        name.append(node('b', '', view.title), node('span', '', view.note));
        const close = node('button', 'round-btn');
        close.type = 'button';
        close.setAttribute('aria-label', 'Remove these files');
        close.innerHTML = '<svg class="ui" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        close.addEventListener('click', function() { clear(); byId('homeFileInput').focus({ preventScroll: true }); });
        head.append(name, close);
        box.append(head, node('p', 'tray-pick', view.ask));

        if (buttons.length) {
            const chips = node('div', 'chips');
            buttons.forEach(function(b, i) {
                const chip = node('button', 'chip ' + b.group);
                chip.type = 'button';
                chip.innerHTML = ToolShell.icon(b.icon);
                chip.append(b.text);
                chip.hidden = buttons.length > SHOWN_FIRST + 1 && i >= SHOWN_FIRST;
                chip.addEventListener('click', b.run);
                chips.append(chip);
            });
            if (buttons.length > SHOWN_FIRST + 1) {
                const more = node('button', 'chip chip-more', (buttons.length - SHOWN_FIRST) + ' more');
                more.type = 'button';
                more.addEventListener('click', function() {
                    const hidden = chips.querySelectorAll('[hidden]');
                    hidden.forEach(function(c) { c.hidden = false; });
                    hidden[0].focus();
                    more.remove();
                });
                chips.append(more);
            }
            box.append(chips);
        }

        if (view.again) {
            const again = node('button', 'btn btn-primary', 'Choose another file');
            again.type = 'button';
            again.addEventListener('click', function() { byId('homeFileInput').click(); });
            box.append(again);
        }

        byId('trayIdle').hidden = true;
        box.hidden = false;
        byId('trayStatus').textContent = view.title + '. ' + view.note + ' ' + view.ask;
    }

    // ============================================
    // SEARCH
    // ============================================

    function initSearch() {
        const input = byId('toolSearch');
        const all = byId('allTools');
        const results = byId('searchResults');
        const cards = Array.from(all.querySelectorAll('.tool-card')).map(function(card) {
            const id = card.dataset.tool;
            const tool = ToolCatalog.get(id);
            const name = card.querySelector('h3').textContent.toLowerCase();
            return { id: id, card: card, group: tool.group, name: name, text: (name + ' ' + card.querySelector('p').textContent + ' ' + tool.about + ' ' + tool.words).toLowerCase() };
        });

        function find(query) {
            const words = query.split(/\s+/);
            return cards
                .filter(function(c) { return words.every(function(w) { return c.text.includes(w); }); })
                .sort(function(a, b) { return b.name.includes(query) - a.name.includes(query); });
        }

        function small(c) {
            const link = node('a', 'tool-card row ' + c.group);
            link.href = c.card.getAttribute('href');
            link.dataset.tool = c.id;
            link.append(c.card.querySelector('.ic').cloneNode(true), c.card.querySelector('.tx').cloneNode(true));
            return link;
        }

        function update() {
            const query = input.value.trim().toLowerCase();
            all.hidden = !!query;
            results.hidden = !query;
            if (!query) return;
            const found = find(query);
            byId('searchTitle').textContent = found.length ? plural(found.length, 'tool') + ' for “' + query + '”' : 'No tool matches “' + query + '”';
            byId('searchGrid').replaceChildren.apply(byId('searchGrid'), found.map(small));
            const top = document.querySelector('.hero').offsetHeight - 10;
            if (window.scrollY < top) window.scrollTo({ top: top });
        }

        input.addEventListener('input', update);
        input.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') {
                const query = input.value.trim().toLowerCase();
                const found = query ? find(query) : [];
                if (found.length) Router.navigate(found[0].id);
            } else if (e.key === 'Escape') {
                input.value = '';
                update();
            }
        });
        document.addEventListener('routechange', function() {
            if (!input.value) return;
            input.value = '';
            update();
        });
    }

    // ============================================
    // MOTION
    // ============================================

    function initMotion() {
        if (!matchMedia('(prefers-reduced-motion: no-preference)').matches || !('IntersectionObserver' in window)) return;

        const seen = new IntersectionObserver(function(entries) {
            entries.forEach(function(entry) {
                if (!entry.isIntersecting) return;
                entry.target.classList.add('on');
                seen.unobserve(entry.target);
            });
        }, { rootMargin: '0px 0px -8% 0px' });
        document.querySelectorAll('.bento').forEach(function(grid) {
            grid.classList.add('rv');
            seen.observe(grid);
        });

        // The balls around the hero document follow the pointer a little
        const art = byId('heroArt');
        document.querySelector('.hero').addEventListener('pointermove', function(e) {
            if (e.pointerType !== 'mouse') return;
            art.style.setProperty('--mx', (e.clientX / innerWidth - .5).toFixed(3));
            art.style.setProperty('--my', (e.clientY / innerHeight - .5).toFixed(3));
        });
    }
})();

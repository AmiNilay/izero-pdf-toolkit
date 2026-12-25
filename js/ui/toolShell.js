/**
 * ToolShell - The frame every tool sits in.
 *
 * A tool renders its own controls. The shell then adds what all tools share: the title, the
 * two-column layout (work on the left, options on the right), the drop zone, and friendlier
 * controls for short lists of choices. It moves and decorates elements but never recreates a
 * tool's own ones, so ids, values and listeners stay as the tool made them.
 */

const ToolShell = (function() {
    'use strict';

    // Parts of a tool that belong in the options column. data-slot="desk" or "options" overrides this.
    const OPTION_PARTS = '.settings-group, .resize-options, .result-actions, .progress-container, .result-section, .btn';

    let groupCount = 0;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function icon(id) {
        return '<svg class="ic" aria-hidden="true"><use href="#i-' + id + '"/></svg>';
    }

    function host() {
        return document.getElementById('toolContent');
    }

    function isShown(node) {
        return node.getClientRects().length > 0;
    }

    // ============================================
    // MOUNT
    // ============================================

    /** Dress the tool that has just been rendered into #toolContent */
    function mount(id) {
        const tool = ToolCatalog.get(id);
        const root = host() && host().querySelector('.tool-page, .tool-workspace');
        if (!tool || !root) return;

        host().className = 'wrap ' + tool.group;
        addTitle(root, id, tool);
        arrange(root);
        root.querySelectorAll('.upload-area, .upload-dropzone').forEach(function(zone) { dressZone(zone, tool); });
        root.querySelectorAll('select').forEach(enhanceSelect);
        root.querySelectorAll('input[type="range"]').forEach(enhanceRange);
    }

    function addTitle(root, id, tool) {
        const title = el('div', 'ttl' + (tool.name.length > 13 ? ' long' : ''));
        title.innerHTML = icon(id) +
            '<div>' +
            '<a class="back" href="./" data-tool="home"><svg class="ui" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>All tools</a>' +
            '<h1 tabindex="-1"></h1>' +
            '</div>' +
            '<p class="about"></p>';
        title.querySelector('h1').textContent = tool.name;
        title.querySelector('.about').textContent = tool.about;

        const old = root.querySelector('.tool-header');
        if (old) old.remove();
        root.prepend(title);
    }

    /** Sort the parts of the tool into the work area and the options column */
    function arrange(root) {
        const title = root.querySelector('.ttl');
        const layout = el('div', 'ws');
        const desk = el('section', 'desk');
        const options = el('aside', 'opt');
        desk.setAttribute('aria-label', 'Files');
        options.setAttribute('aria-label', 'Options');
        options.append(el('h2', '', 'Options'));

        Array.from(root.children).forEach(function(part) {
            if (part === title) return;
            const slot = part.dataset.slot || (part.matches(OPTION_PARTS) ? 'options' : 'desk');
            (slot === 'options' ? options : desk).append(part);
        });

        layout.append(desk);
        if (options.children.length > 1) layout.append(options);
        else layout.classList.add('single');
        root.append(layout);
    }

    // ============================================
    // DROP ZONES
    // ============================================

    function zoneWords(tool, input) {
        if (tool.takes === 'both') return { one: 'a PDF or an image', many: 'files', another: 'file' };
        const noun = tool.takes === 'image' ? 'image' : 'PDF';
        return { one: (noun === 'image' ? 'an ' : 'a ') + noun, many: noun + 's', another: noun };
    }

    function dressZone(zone, tool) {
        const input = zone.querySelector('input[type="file"]');
        if (!input) return;

        if (!('plain' in zone.dataset)) {
            const words = zoneWords(tool, input);
            const several = input.multiple;
            const hint = zone.querySelector('.upload-hint');
            Array.from(zone.children).forEach(function(child) { if (child !== input) child.remove(); });

            const art = el('div', 'drop-art');
            art.setAttribute('aria-hidden', 'true');
            const picture = tool.takes === 'image' ? ['photo', '0 0 150 116'] : ['page', '0 0 150 196'];
            art.classList.add(picture[0] === 'photo' ? 'photos' : 'pages');
            art.innerHTML = ['a', 'b', 'c'].map(function(c) {
                return '<svg class="' + c + '" viewBox="' + picture[1] + '"><use href="#' + picture[0] + '"/></svg>';
            }).join('');

            const copy = el('div', 'drop-copy');
            copy.append(el('p', 'upload-text', 'Drop ' + (several ? 'your ' + words.many : words.one) + ' here'));
            if (hint) copy.append(hint);

            const button = el('span', 'btn btn-primary drop-btn', 'Choose ' + (several ? words.many : words.one));

            // Shown instead of all that once a file is open
            const more = el('span', 'drop-more');
            more.innerHTML = '<svg class="ui" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span><b></b><span class="drop-anywhere"> or drop ' + (several ? 'them' : 'it') + ' anywhere on this page</span></span>';
            more.querySelector('b').textContent = several ? 'Add more ' + words.many : 'Choose another ' + words.another;

            zone.append(art, copy, button, more);
            zone.classList.add(several ? 'takes-many' : 'takes-one');
            zone.setAttribute('aria-label', 'Choose ' + (several ? words.many : words.one));
        }

        // A zone with its own button is reached through that button
        if (!zone.querySelector('button')) {
            zone.setAttribute('role', 'button');
            zone.tabIndex = 0;
            zone.addEventListener('keydown', function(e) {
                if (e.target !== zone || (e.key !== 'Enter' && e.key !== ' ')) return;
                e.preventDefault();
                zone.click();
            });
        }
    }

    function accepts(input, file) {
        const rules = input.accept.split(',').map(function(r) { return r.trim().toLowerCase(); }).filter(Boolean);
        const name = file.name.toLowerCase();
        return !rules.length || rules.some(function(rule) {
            if (rule.startsWith('.')) return name.endsWith(rule);
            if (rule.endsWith('/*')) return file.type.startsWith(rule.slice(0, -1));
            return file.type === rule;
        });
    }

    /** Give files to the open tool the same way its own file picker does */
    function open(files) {
        const inputs = Array.from(host().querySelectorAll('.upload-area, .upload-dropzone'))
            .filter(isShown)
            .map(function(zone) { return zone.querySelector('input[type="file"]'); })
            .filter(function(input) { return !!input; });
        if (!inputs.length) return false;

        const good = files.filter(function(f) { return accepts(inputs[0], f); });
        if (!good.length) {
            showToast('error', files.length === 1 ? 'This tool can\'t open ' + files[0].name : 'This tool can\'t open those files');
            return false;
        }

        // Tools with two zones (Compare) take one file each, starting with an empty zone
        const empty = inputs.filter(function(input) { return !input.files.length; });
        const targets = inputs.length > 1 ? (good.length > 1 || !empty.length ? inputs : empty) : inputs;
        targets.forEach(function(input, i) {
            const share = targets.length === 1 && input.multiple ? good : good.slice(i, i + 1);
            if (!share.length) return;
            const list = new DataTransfer();
            share.forEach(function(f) { list.items.add(f); });
            input.files = list.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        return true;
    }

    // ============================================
    // CONTROLS
    // ============================================

    /** Call back after the value changes, whether the visitor or the tool's code changed it */
    function onValue(control, callback) {
        const proto = Object.getPrototypeOf(control);
        const native = Object.getOwnPropertyDescriptor(proto, 'value');
        Object.defineProperty(control, 'value', {
            configurable: true,
            get: function() { return native.get.call(control); },
            set: function(v) { native.set.call(control, v); callback(); }
        });
        control.addEventListener('input', callback);
        control.addEventListener('change', callback);
        callback();
    }

    function enhanceRange(range) {
        onValue(range, function() {
            const min = Number(range.min || 0), max = Number(range.max || 100);
            range.style.setProperty('--fill', (max > min ? (Number(range.value) - min) / (max - min) * 100 : 0) + '%');
        });
    }

    /** "Balanced (Recommended)" is a name and a note */
    function splitLabel(text) {
        const match = /^(.*?)\s*\((.*)\)$/.exec(text.trim());
        return match ? { name: match[1], note: match[2] } : { name: text.trim(), note: '' };
    }

    /**
     * Show a short list of choices as buttons instead of a menu. The select stays in the page and
     * keeps the value, so the tool's code reads and sets it as before.
     */
    function enhanceSelect(select) {
        const options = Array.from(select.options).map(function(option) {
            return Object.assign({ value: option.value }, splitLabel(option.textContent));
        });
        if ('plain' in select.dataset || options.length < 2) return;

        const letters = options.reduce(function(sum, o) { return sum + o.name.length; }, 0);
        const isPlace = options.every(function(o) { return /^(center|(top|bottom)-(left|center|right))$/.test(o.value); });
        let kind;
        if (isPlace) kind = 'place';
        else if (options.length <= 5 && letters <= 26) kind = 'seg';
        else if (options.length <= 4) kind = 'list';
        else return;

        const label = select.closest('label') || (select.id && document.querySelector('label[for="' + select.id + '"]')) ||
            (select.previousElementSibling && select.previousElementSibling.matches('label') ? select.previousElementSibling : null);
        const name = 'choice-' + (++groupCount);
        const group = el('div', 'choice ' + kind);
        group.setAttribute('role', 'radiogroup');
        const labelText = label ? Array.from(label.childNodes).filter(function(n) { return n.nodeType === 3; }).map(function(n) { return n.textContent; }).join(' ').trim().replace(/:$/, '') : '';
        group.setAttribute('aria-label', select.getAttribute('aria-label') || labelText || 'Choose one');

        const radios = options.map(function(option) {
            const item = el('label', kind === 'place' ? 'at-' + option.value : '');
            const radio = el('input');
            radio.type = 'radio';
            radio.name = name;
            radio.value = option.value;
            const face = el('span');
            if (kind === 'place') {
                face.textContent = select.dataset.mark || '1';
                radio.setAttribute('aria-label', option.name);
            } else {
                face.append(kind === 'list' ? el('b', '', option.name) : option.name);
                if (kind === 'list' && option.note) face.append(el('small', '', option.note));
            }
            radio.addEventListener('change', function() {
                select.value = option.value;
                ['input', 'change'].forEach(function(type) { select.dispatchEvent(new Event(type, { bubbles: true })); });
            });
            item.append(radio, face);
            group.append(item);
            return radio;
        });

        const note = el('p', 'hint-text choice-note');
        select.classList.add('replaced');
        select.tabIndex = -1;
        select.setAttribute('aria-hidden', 'true');
        const anchor = select.closest('label') || select;
        anchor.after(group);
        if (kind !== 'list') group.after(note);
        if (label) {
            label.classList.add('choice-label');
            label.addEventListener('click', function(e) {
                if (e.target.closest('.choice')) return;
                e.preventDefault();
                (radios.find(function(r) { return r.checked; }) || radios[0]).focus();
            });
        }

        onValue(select, function() {
            const at = options.findIndex(function(o) { return o.value === select.value; });
            radios.forEach(function(r, i) { r.checked = i === at; });
            const text = at < 0 ? '' : kind === 'place' ? options[at].name : options[at].note;
            note.textContent = text;
            note.hidden = !text;
        });
    }

    // ============================================
    // DROP ANYWHERE ON A TOOL PAGE
    // ============================================

    function hasFiles(e) {
        return e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    }

    function toolIsOpen() {
        return typeof Router !== 'undefined' && Router.getCurrentRoute() !== 'home' && !!host();
    }

    function markZones(on) {
        host().querySelectorAll('.upload-area, .upload-dropzone').forEach(function(zone) {
            zone.classList.toggle('drop-ready', on);
        });
    }

    document.addEventListener('dragover', function(e) {
        if (!toolIsOpen() || !hasFiles(e)) return;
        e.preventDefault(); // Without this the browser would leave the site and open the file
        markZones(true);
    });
    document.addEventListener('dragleave', function(e) {
        if (toolIsOpen() && !e.relatedTarget) markZones(false);
    });
    document.addEventListener('drop', function(e) {
        if (!toolIsOpen() || !hasFiles(e)) return;
        markZones(false);
        if (e.defaultPrevented) return; // Dropped on a zone: the tool has it
        e.preventDefault();
        open(Array.from(e.dataTransfer.files));
    });

    // "Start over" in some tools renders them again
    if (host()) {
        new MutationObserver(function() {
            const root = host().querySelector('.tool-page, .tool-workspace');
            if (!root || root.querySelector('.ttl')) return;
            mount(Router.getCurrentRoute());
            const title = host().querySelector('h1');
            if (title) title.focus({ preventScroll: true });
        }).observe(host(), { childList: true });
    }

    return {
        mount: mount,
        open: open,
        icon: icon
    };
})();

window.ToolShell = ToolShell;

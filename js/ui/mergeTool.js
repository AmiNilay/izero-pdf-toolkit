/**
 * Merge PDF - UI Controller
 */

const MergeToolController = (function() {
    'use strict';

    let uploadedPDFs = [];
    let mergedBytes = null;
    let page = null;       // This visit's markup, detached once the user opens another tool
    let isMerging = false;
    let inputVersion = 0;  // Goes up when the files or settings change
    let previews = new WeakMap(); // File -> { canvas, pages } or { failed: true }, once read
    let isReading = false;
    let drag = null;       // { index, pointerId, startX, startY, card, target }

    const DRAG_START_PX = 6; // Shorter movements are clicks
    const PREVIEW_WIDTH = 360;

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        uploadedPDFs = [];
        previews = new WeakMap();
        isMerging = false;
        isReading = false;
        drag = null;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="mergeUploadArea">
                    <input type="file" id="mergeFileInput" accept=".pdf,application/pdf" multiple aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Add two or more. You can change their order next.</p>
                </div>

                <div id="pdfList" class="file-list"></div>

                <div class="settings-group">
                    <div class="field">
                        <label for="mergePageSize">Page size</label>
                        <select id="mergePageSize">
                            <option value="original">Keep original sizes</option>
                            <option value="">Match the first PDF</option>
                            <option value="a4">A4</option>
                            <option value="letter">Letter</option>
                            <option value="legal">Legal</option>
                            <option value="a3">A3</option>
                        </select>
                    </div>
                    <label><input type="checkbox" id="addPageNumbers"> Add page numbers</label>
                    <div class="field">
                        <label for="pageNumberPosition">Number position</label>
                        <select id="pageNumberPosition">
                            <option value="bottom-center">Bottom center</option>
                            <option value="bottom-left">Bottom left</option>
                            <option value="bottom-right">Bottom right</option>
                            <option value="top-center">Top center</option>
                            <option value="top-left">Top left</option>
                            <option value="top-right">Top right</option>
                        </select>
                    </div>
                </div>

                <button type="button" class="btn btn-primary" id="mergePdfBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">merge</span> Merge PDFs</button>

                <div class="progress-container" role="status">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="mergeResult" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your merged PDF is ready</strong>
                            <p id="mergeInfo"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadMergedBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download merged PDF</button>
                    </div>
                </div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        clearResult();
        attachEvents();
    }

    /** The merged PDF no longer matches what is on screen */
    function clearResult() {
        inputVersion++;
        mergedBytes = null;
        document.getElementById('mergeResult').style.display = 'none';
    }

    function updateMergeButton() {
        document.getElementById('mergePdfBtn').disabled = isMerging || uploadedPDFs.length === 0;
    }

    function attachEvents() {
        var fileInput = document.getElementById('mergeFileInput');
        var uploadArea = document.getElementById('mergeUploadArea');
        var mergeBtn = document.getElementById('mergePdfBtn');
        var downloadBtn = document.getElementById('downloadMergedBtn');

        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                var files = Array.from(this.files);
                this.value = ''; // So the same file can be picked again
                if (files.length > 0) {
                    addPDFs(files);
                }
            });
        }

        if (uploadArea) {
            uploadArea.addEventListener('dragover', function(e) {
                e.preventDefault();
                this.classList.add('dragover');
            });
            uploadArea.addEventListener('dragleave', function(e) {
                e.preventDefault();
                this.classList.remove('dragover');
            });
            uploadArea.addEventListener('drop', function(e) {
                e.preventDefault();
                this.classList.remove('dragover');
                var files = Array.from(e.dataTransfer.files);
                addPDFs(files);
            });
        }

        ['mergePageSize', 'addPageNumbers', 'pageNumberPosition'].forEach(function(id) {
            document.getElementById(id).addEventListener('change', clearResult);
        });

        if (mergeBtn) mergeBtn.addEventListener('click', mergePDFs);
        if (downloadBtn) downloadBtn.addEventListener('click', downloadMerged);
    }

    function addPDFs(files) {
        var validPDFs = files.filter(function(f) { return Validators.isPDF(f); });
        if (validPDFs.length === 0) {
            showToast('error', 'No valid PDF files found');
            return;
        }
        uploadedPDFs = uploadedPDFs.concat(validPDFs);
        clearResult();
        updatePDFList();
        updateMergeButton();
        showToast('success', 'Added ' + countLabel(validPDFs.length, 'PDF'));
    }

    function countLabel(count, noun) {
        return count + ' ' + noun + (count === 1 ? '' : 's');
    }

    function icon(name) {
        return '<span class="material-symbols-outlined" aria-hidden="true">' + name + '</span>';
    }

    /** Call after every change of uploadedPDFs */
    function updatePDFList() {
        var list = document.getElementById('pdfList');
        if (!list) return;
        drag = null;
        if (uploadedPDFs.length === 0) {
            list.innerHTML = '';
            return;
        }

        var last = uploadedPDFs.length - 1;
        list.innerHTML = '<div class="panel-head"><h2>' + (last ? uploadedPDFs.length + ' files, one PDF' : 'Add one more PDF') + '</h2>' +
            (last ? '<span>Drag to reorder</span>' : '') + '</div>' +
            '<div class="merge-grid">' + uploadedPDFs.map(function(pdf, i) {
                var name = FileHelpers.escapeHtml(pdf.name);
                return `
                <div class="file-item merge-card" data-index="${i}" role="group" aria-label="File ${i + 1}: ${name}">
                    <div class="merge-page"><span class="organizer-number">${i + 1}</span></div>
                    <span class="file-name" title="${name}">${name}</span>
                    <span class="file-size">${FileHelpers.formatFileSize(pdf.size)}</span>
                    <div class="organizer-actions">
                        <button type="button" class="organizer-move" data-index="${i}" data-step="-1" title="Move earlier" aria-label="Move ${name} earlier" ${i === 0 ? 'disabled' : ''}>${icon('chevron_left')}</button>
                        <span class="organizer-handle" title="Drag to reorder" aria-hidden="true">${icon('drag_indicator')}</span>
                        <button type="button" class="remove-file-btn" data-index="${i}" title="Remove" aria-label="Remove ${name}">${icon('close')}</button>
                        <button type="button" class="organizer-move" data-index="${i}" data-step="1" title="Move later" aria-label="Move ${name} later" ${i === last ? 'disabled' : ''}>${icon('chevron_right')}</button>
                    </div>
                </div>`;
            }).join('') + '</div>';

        list.querySelectorAll('.remove-file-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                uploadedPDFs.splice(parseInt(this.dataset.index), 1);
                filesChanged();
            });
        });
        list.querySelectorAll('.organizer-move').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var step = parseInt(this.dataset.step);
                var to = parseInt(this.dataset.index) + step;
                moveFile(to - step, to);

                // Stay on the moved file, so it can be moved again right away
                var buttons = list.querySelectorAll('.organizer-move[data-index="' + to + '"]');
                var button = buttons[step < 0 ? 0 : 1];
                (button.disabled ? buttons[step < 0 ? 1 : 0] : button).focus();
            });
        });
        list.querySelectorAll('.merge-card').forEach(function(card) {
            // A finger on the page scrolls, so touch drags by the handle
            attachDrag(card, card.querySelector('.merge-page'), false);
            attachDrag(card, card.querySelector('.organizer-handle'), true);
        });

        uploadedPDFs.forEach(showPreview);
        readPreviews();
    }

    function filesChanged() {
        clearResult();
        updatePDFList();
        updateMergeButton();
    }

    function moveFile(from, to) {
        if (from === to) return;
        uploadedPDFs.splice(to, 0, uploadedPDFs.splice(from, 1)[0]);
        filesChanged();
    }

    function attachDrag(card, grip, withTouch) {
        grip.addEventListener('pointerdown', function(e) {
            if (drag || !e.isPrimary || e.button !== 0 || (e.pointerType === 'touch' && !withTouch)) return;
            e.preventDefault();
            drag = { index: parseInt(card.dataset.index), pointerId: e.pointerId, startX: e.clientX, startY: e.clientY + window.scrollY, card: card, target: null };
            grip.setPointerCapture(e.pointerId);
        });
        grip.addEventListener('pointermove', function(e) {
            if (!drag || e.pointerId !== drag.pointerId) return;
            var dx = e.clientX - drag.startX;
            var dy = e.clientY + window.scrollY - drag.startY;
            if (!card.classList.contains('dragging') && Math.hypot(dx, dy) < DRAG_START_PX) return;
            card.classList.add('dragging');
            card.style.translate = dx + 'px ' + dy + 'px';

            // The dragged card lets the pointer through, see .dragging
            var under = document.elementFromPoint(e.clientX, e.clientY);
            var target = under && under.closest('.merge-card');
            if (target === drag.target) return;
            if (drag.target) drag.target.classList.remove('drop-target');
            if (target) target.classList.add('drop-target');
            drag.target = target;
        });
        grip.addEventListener('pointerup', function(e) {
            if (!drag || e.pointerId !== drag.pointerId) return;
            var from = drag.index;
            var target = drag.target;
            endDrag();
            if (target) moveFile(from, parseInt(target.dataset.index));
        });
        grip.addEventListener('pointercancel', endDrag);
        grip.addEventListener('lostpointercapture', endDrag);
    }

    function endDrag() {
        if (!drag) return;
        drag.card.classList.remove('dragging');
        drag.card.style.translate = '';
        if (drag.target) drag.target.classList.remove('drop-target');
        drag = null;
    }

    /** Puts what is known about a file on its card */
    function showPreview(file, index) {
        var preview = previews.get(file);
        var card = document.querySelector('#pdfList .merge-card[data-index="' + index + '"]');
        if (!preview || !card) return;
        var sheet = card.querySelector('.merge-page');
        if (preview.failed) {
            sheet.classList.add('no-preview');
            sheet.insertAdjacentHTML('beforeend', icon('lock') + '<span>No preview</span>');
            return;
        }
        // The same file can be in the list twice, and a canvas only in one place
        var canvas = document.createElement('canvas');
        canvas.width = preview.canvas.width;
        canvas.height = preview.canvas.height;
        canvas.getContext('2d').drawImage(preview.canvas, 0, 0);
        sheet.append(canvas);
        sheet.classList.add('ready');
        card.querySelector('.file-size').textContent = countLabel(preview.pages, 'page') + ', ' + FileHelpers.formatFileSize(file.size);
    }

    /** Reads the first page of every new file, one file at a time */
    async function readPreviews() {
        if (isReading) return;
        var visit = page;
        isReading = true;
        try {
            var file;
            while (visit.isConnected && (file = uploadedPDFs.find(function(f) { return !previews.has(f); }))) {
                var preview = await readPreview(file);
                if (!visit.isConnected) return;
                previews.set(file, preview);
                uploadedPDFs.forEach(function(f, i) { if (f === file) showPreview(f, i); });
            }
        } finally {
            if (visit === page) isReading = false;
        }
    }

    async function readPreview(file) {
        var task = null;
        try {
            task = pdfjsLib.getDocument({ data: await FileHelpers.readAsArrayBuffer(file) });
            var pdf = await PdfLoader.openWithPdfJs(task);
            var first = await pdf.getPage(1);
            var viewport = first.getViewport({ scale: PREVIEW_WIDTH / first.getViewport({ scale: 1 }).width });
            var canvas = document.createElement('canvas');
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            await first.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise;
            return { canvas: canvas, pages: pdf.numPages };
        } catch (error) {
            // Merging tells what is wrong with the file
            console.warn('No preview for ' + file.name + ':', error);
            return { failed: true };
        } finally {
            if (task) task.destroy().catch(function() {});
        }
    }

    async function mergePDFs() {
        if (uploadedPDFs.length < 2) {
            showToast('warning', 'Please add at least 2 PDF files');
            return;
        }
        var mergeBtn = document.getElementById('mergePdfBtn');
        var visit = page;
        var files = uploadedPDFs.slice();
        clearResult();
        var version = inputVersion;
        isMerging = true;
        updateMergeButton();
        var buttonHtml = mergeBtn.innerHTML;
        mergeBtn.textContent = 'Merging...';
        try {
            var pageSize = document.getElementById('mergePageSize').value;
            var addPageNumbers = document.getElementById('addPageNumbers').checked;
            var pageNumberPosition = document.getElementById('pageNumberPosition').value;
            var notices = [];
            var pdfBytes = await MergeEngine.mergePDFs(files, {
                pageSize: pageSize || null,
                addPageNumbers: addPageNumbers,
                pageNumberPosition: pageNumberPosition,
                onNotice: function(text) { if (!notices.includes(text)) notices.push(text); }
            });
            if (!visit.isConnected) return;
            if (version !== inputVersion) {
                showToast('info', 'Files or settings changed. Merge again.');
                return;
            }
            mergedBytes = pdfBytes;
            document.getElementById('mergeResult').style.display = 'block';
            document.getElementById('mergeInfo').textContent = ['Size: ' + FileHelpers.formatFileSize(pdfBytes.byteLength) + (notices.length ? '.' : '')].concat(notices).join(' ');
            showToast('success', 'Successfully merged ' + files.length + ' PDFs');
        } catch (error) {
            if (!visit.isConnected) return;
            console.error('Merge error:', error);
            showToast('error', 'Merge failed: ' + error.message);
        } finally {
            if (visit.isConnected) {
                window.showProgress(false);
                isMerging = false;
                updateMergeButton();
                mergeBtn.innerHTML = buttonHtml;
            }
        }
    }

    function downloadMerged() {
        if (!mergedBytes) {
            showToast('warning', 'Please merge PDFs first');
            return;
        }
        var blob = new Blob([mergedBytes], { type: 'application/pdf' });
        DownloadHelpers.downloadBlob(blob, 'merged.pdf');
        showToast('success', 'Merged PDF downloaded');
    }

    return { render: render };
})();

window.MergeToolController = MergeToolController;
/**
 * Metadata Scrubber - UI Controller
 * Inspects and scrubs tracking tags, author identities, and EXIF/GPS metadata
 */

const MetadataToolController = (function() {
    'use strict';

    let currentFile = null;
    let isPdf = false;
    let originalMetadata = null;
    let cleanedBlob = null;

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="metaUploadArea">
                    <input type="file" id="metaFileInput" accept=".pdf,image/png,image/jpeg,image/webp" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">See and remove names, dates, places and device details.</p>
                </div>

                <div class="file-info" id="metaFileInfo" style="display: none;">
                    <span id="metaFileName"></span>
                </div>

                <div id="metaWorkspace" class="desk-part" style="display: none;">
                    <div id="pdfMetaSection" class="desk-part" style="display: none;">
                        <h2>Hidden details in this PDF</h2>
                        <div id="metaFieldGrid" class="field-grid">
                            <div class="field">
                        <label for="metaInputTitle">Title</label>
                        <input id="metaInputTitle" type="text" placeholder="Empty" autocomplete="off">
                    </div>
                            <div class="field">
                        <label for="metaInputAuthor">Author</label>
                        <input id="metaInputAuthor" type="text" placeholder="Empty" autocomplete="off">
                    </div>
                            <div class="field">
                        <label for="metaInputSubject">Subject</label>
                        <input id="metaInputSubject" type="text" placeholder="Empty" autocomplete="off">
                    </div>
                            <div class="field">
                        <label for="metaInputKeywords">Keywords</label>
                        <input id="metaInputKeywords" type="text" placeholder="Empty" autocomplete="off">
                    </div>
                            <div class="field">
                        <label for="metaInputCreator">Made with</label>
                        <input id="metaInputCreator" type="text" placeholder="Empty" autocomplete="off">
                    </div>
                            <div class="field">
                        <label for="metaInputProducer">PDF made by</label>
                        <input id="metaInputProducer" type="text" placeholder="Empty" autocomplete="off">
                    </div>
                        </div>
                        <div class="facts">
                            <div id="metaCreationDate"></div>
                            <div id="metaModDate"></div>
                            <div id="metaHiddenData"></div>
                        </div>
                    </div>

                    <div id="imageMetaSection" class="desk-part" style="display: none;">
                        <h2>Your photo</h2>
                        <div class="viewer"><img id="imagePreviewEl" alt="The photo you opened"></div>
                    </div>
                </div>

                <div data-slot="options" class="note" id="metaPdfNote">
                    <span class="material-symbols-outlined" aria-hidden="true">info</span>
                    <div>
                        <p><strong>Removed from a PDF:</strong> document fields, dates, XMP metadata, and the EXIF, GPS and other hidden data inside its photos. Photo quality does not change.</p>
                        <p><strong>What stays:</strong> page content, form entries, attached files, and the names and dates on comments and signatures.</p>
                    </div>
                </div>

                <div data-slot="options" class="note" id="metaImageNote">
                    <span class="material-symbols-outlined" aria-hidden="true">info</span>
                    <div>
                        <p><strong>Removed from a photo:</strong> the EXIF block with place, time, camera and lens. The picture is saved again without it, as JPG or PNG.</p>
                    </div>
                </div>

                <div class="result-actions" id="pdfMetaActions" style="display: none;">
                    <button type="button" class="btn btn-primary main-action" id="btnScrubAll"><span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span> Remove all details</button>
                    <button type="button" class="btn btn-secondary" id="btnApplyCustomMeta"><span class="material-symbols-outlined" aria-hidden="true">save</span> Save with my fields</button>
                    <button type="button" class="btn btn-secondary" id="btnMetaReset"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>
                </div>

                <div class="result-actions" id="imageMetaActions" style="display: none;">
                    <button type="button" class="btn btn-primary main-action" id="btnScrubImageExif"><span class="material-symbols-outlined" aria-hidden="true">cleaning_services</span> Remove photo details</button>
                    <button type="button" class="btn btn-secondary" id="btnImageReset"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>
                </div>

                <div class="progress-container" id="metaProgress" role="status">
                    <div class="progress-bar" id="metaProgressBar"></div>
                    <div class="progress-text" id="metaProgressText">Removing details...</div>
                </div>

                <div id="metaResultSection" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong id="metaResultTitle"></strong>
                            <p id="metaResultDetails"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="btnDownloadScrubbed"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download clean file</button>
                    </div>
                </div>
            </div>
        `;

        initEvents();
    }

    function initEvents() {
        const fileInput = document.getElementById('metaFileInput');
        const uploadArea = document.getElementById('metaUploadArea');

        if (uploadArea && fileInput) {
            uploadArea.addEventListener('click', () => fileInput.click());
            uploadArea.addEventListener('dragover', (e) => {
                e.preventDefault();
                uploadArea.classList.add('dragover');
            });
            uploadArea.addEventListener('dragleave', () => {
                uploadArea.classList.remove('dragover');
            });
            uploadArea.addEventListener('drop', (e) => {
                e.preventDefault();
                uploadArea.classList.remove('dragover');
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    loadFile(e.dataTransfer.files[0]);
                }
            });
            fileInput.addEventListener('change', function() {
                const file = this.files && this.files[0];
                this.value = ''; // So the same file can be picked again
                if (file) loadFile(file);
            });
        }

        // PDF Actions
        const btnScrubAll = document.getElementById('btnScrubAll');
        if (btnScrubAll) btnScrubAll.addEventListener('click', () => executePdfScrub(null));

        const btnApplyCustom = document.getElementById('btnApplyCustomMeta');
        if (btnApplyCustom) {
            btnApplyCustom.addEventListener('click', () => {
                const custom = {
                    title: document.getElementById('metaInputTitle').value.trim(),
                    author: document.getElementById('metaInputAuthor').value.trim(),
                    subject: document.getElementById('metaInputSubject').value.trim(),
                    keywords: document.getElementById('metaInputKeywords').value.trim(),
                    creator: document.getElementById('metaInputCreator').value.trim(),
                    producer: document.getElementById('metaInputProducer').value.trim()
                };
                executePdfScrub(custom);
            });
        }

        const btnReset = document.getElementById('btnMetaReset');
        if (btnReset) btnReset.addEventListener('click', render);

        // Image Actions
        const btnScrubImage = document.getElementById('btnScrubImageExif');
        if (btnScrubImage) btnScrubImage.addEventListener('click', executeImageScrub);

        const btnImgReset = document.getElementById('btnImageReset');
        if (btnImgReset) btnImgReset.addEventListener('click', render);
    }

    async function loadFile(file) {
        if (!file) return;
        currentFile = file;

        const workspace = document.getElementById('metaWorkspace');
        const fileNameEl = document.getElementById('metaFileName');

        // Nothing of an earlier file may stay on screen
        document.getElementById('metaResultSection').style.display = 'none';
        document.getElementById('metaProgress').style.display = 'none';
        document.getElementById('btnDownloadScrubbed').onclick = null;
        document.querySelectorAll('#metaFieldGrid input').forEach(input => {
            input.value = '';
            input.placeholder = 'Empty';
        });
        ['metaCreationDate', 'metaModDate', 'metaHiddenData'].forEach(id => { document.getElementById(id).textContent = ''; });
        document.getElementById('metaFileInfo').style.display = 'block';
        if (workspace) workspace.style.display = 'block';
        if (fileNameEl) {
            fileNameEl.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
        }

        isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';

        const showActions = (id, shown) => { document.getElementById(id).style.display = shown ? '' : 'none'; };
        showActions('pdfMetaActions', isPdf);
        showActions('imageMetaActions', !isPdf);
        showActions('metaPdfNote', isPdf);
        showActions('metaImageNote', !isPdf);

        const pdfSection = document.getElementById('pdfMetaSection');
        const imgSection = document.getElementById('imageMetaSection');

        if (isPdf) {
            if (pdfSection) pdfSection.style.display = 'block';
            if (imgSection) imgSection.style.display = 'none';
            await inspectPdf(file);
        } else {
            if (pdfSection) pdfSection.style.display = 'none';
            if (imgSection) imgSection.style.display = 'block';
            inspectImage(file);
        }
    }

    async function inspectPdf(file) {
        const visit = document.getElementById('metaWorkspace');
        try {
            const buffer = await file.arrayBuffer();
            const metadata = await MetadataEngine.readPdfMetadata(buffer);
            if (!visit.isConnected || file !== currentFile) return;
            originalMetadata = metadata;

            document.getElementById('metaInputTitle').value = originalMetadata.title;
            document.getElementById('metaInputAuthor').value = originalMetadata.author;
            document.getElementById('metaInputSubject').value = originalMetadata.subject;
            document.getElementById('metaInputKeywords').value = Array.isArray(originalMetadata.keywords) 
                ? originalMetadata.keywords.join(', ') 
                : originalMetadata.keywords;
            document.getElementById('metaInputCreator').value = originalMetadata.creator;
            document.getElementById('metaInputProducer').value = originalMetadata.producer;

            const creationEl = document.getElementById('metaCreationDate');
            const modEl = document.getElementById('metaModDate');

            if (creationEl) creationEl.textContent = 'Created: ' + (originalMetadata.creationDate || 'not stored');
            if (modEl) modEl.textContent = 'Changed: ' + (originalMetadata.modificationDate || 'not stored');
            showHiddenData(originalMetadata);

        } catch (err) {
            if (!visit.isConnected || file !== currentFile) return;
            console.error('Failed to read PDF metadata:', err);
            if (typeof showToast === 'function') showToast('error', 'Error inspecting PDF: ' + err.message);
        }
    }

    /** Lists metadata that the document fields do not show: XMP values and data inside photos */
    function showHiddenData(metadata) {
        const labels = {
            title: 'Title', author: 'Author', subject: 'Subject', keywords: 'Keywords',
            creator: 'Creator', producer: 'Producer',
            creationDate: 'Creation Date', modificationDate: 'Modification Date'
        };
        const lines = [];
        const { xmp, photos } = metadata;

        if (xmp) {
            lines.push('Hidden XMP metadata: found');
            Object.keys(labels).forEach(key => {
                const input = document.getElementById('metaInput' + labels[key]);
                if (!xmp[key]) return;
                lines.push('- XMP ' + labels[key] + ': ' + xmp[key].slice(0, 200));
                if (input && !metadata[key]) input.placeholder = 'See XMP below';
            });
        }
        if (photos.cleaned) {
            lines.push('Photos with hidden data (EXIF, XMP, comments): ' + photos.cleaned +
                (photos.withGps ? ', ' + photos.withGps + ' with GPS location' : ''));
        }
        if (photos.unchecked) lines.push('Photos that could not be checked: ' + photos.unchecked);

        const hiddenEl = document.getElementById('metaHiddenData');
        if (hiddenEl) hiddenEl.textContent = lines.join('\n');
    }

    /** Describes what a scrub removed and, as plainly, what it did not */
    function describePdfScrub(report, isCustom) {
        const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
        let text = isCustom
            ? 'Your custom fields were applied. All other document fields, dates and XMP metadata were removed.'
            : 'Document fields, dates and XMP metadata were removed.';

        if (report.cleaned) {
            text += ' Hidden data was removed from ' + count(report.cleaned, 'photo', 'photos') +
                (report.withGps ? ' (' + report.withGps + ' with GPS location)' : '') + '.';
        }
        if (report.unchecked) {
            text += ' WARNING: ' + count(report.unchecked, 'photo', 'photos') +
                ' could not be checked and may still contain EXIF or GPS data.';
        }
        const kept = [];
        if (report.attachments) kept.push(count(report.attachments, 'attached file', 'attached files'));
        if (report.namedComments) kept.push('the names on ' + count(report.namedComments, 'comment', 'comments'));
        if (kept.length) text += ' Not removed: ' + kept.join(' and ') + '.';
        return text;
    }

    function inspectImage(file) {
        const previewEl = document.getElementById('imagePreviewEl');
        if (previewEl) {
            previewEl.src = URL.createObjectURL(file);
        }
    }

    async function executePdfScrub(customMetadata = null) {
        if (!currentFile) return;

        const visit = document.getElementById('metaWorkspace');
        const file = currentFile;
        const progress = document.getElementById('metaProgress');
        const progressBar = document.getElementById('metaProgressBar');

        document.getElementById('metaResultSection').style.display = 'none';
        if (progress) progress.style.display = 'block';
        if (progressBar) progressBar.style.width = '45%';

        try {
            const buffer = await file.arrayBuffer();
            if (progressBar) progressBar.style.width = '80%';

            const { bytes, report } = await MetadataEngine.scrubPdfWithReport(buffer, customMetadata);
            if (!visit.isConnected || file !== currentFile) return;
            if (progressBar) progressBar.style.width = '100%';

            cleanedBlob = new Blob([bytes], { type: 'application/pdf' });
            const outName = file.name.replace(/\.[^/.]+$/, '') + '-anonymized.pdf';

            showResult(cleanedBlob, outName, describePdfScrub(report, !!customMetadata),
                report.unchecked ? 'Details removed, but some photos were not checked' : undefined);

            // Trigger immediate download
            saveAs(cleanedBlob, outName);
            if (typeof incrementFileCount === 'function') incrementFileCount();
            if (typeof showToast === 'function') {
                if (report.unchecked) showToast('warning', 'Details removed, but some photos could not be checked.');
                else showToast('success', 'Hidden details removed');
            }

        } catch (err) {
            if (!visit.isConnected || file !== currentFile) return;
            console.error('Scrubbing failed:', err);
            if (typeof showToast === 'function') showToast('error', 'Could not remove the details: ' + err.message);
        } finally {
            setTimeout(() => {
                if (progress) progress.style.display = 'none';
            }, 500);
        }
    }

    async function executeImageScrub() {
        if (!currentFile) return;

        const visit = document.getElementById('metaWorkspace');
        const file = currentFile;
        const progress = document.getElementById('metaProgress');
        const progressBar = document.getElementById('metaProgressBar');

        document.getElementById('metaResultSection').style.display = 'none';
        if (progress) progress.style.display = 'block';
        if (progressBar) progressBar.style.width = '50%';

        try {
            const format = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
            const blob = await MetadataEngine.scrubImageMetadata(file, format, 0.95);
            if (!visit.isConnected || file !== currentFile) return;
            cleanedBlob = blob;
            if (progressBar) progressBar.style.width = '100%';

            const ext = format === 'image/jpeg' ? '.jpg' : '.png';
            const outName = file.name.replace(/\.[^/.]+$/, '') + '-clean' + ext;

            showResult(cleanedBlob, outName, 'The picture was saved again without its EXIF data, such as place, time and camera.');

            saveAs(cleanedBlob, outName);
            if (typeof incrementFileCount === 'function') incrementFileCount();
            if (typeof showToast === 'function') showToast('success', 'Photo details removed');

        } catch (err) {
            if (!visit.isConnected || file !== currentFile) return;
            console.error('Image EXIF scrub failed:', err);
            if (typeof showToast === 'function') showToast('error', 'Failed: ' + err.message);
        } finally {
            setTimeout(() => {
                if (progress) progress.style.display = 'none';
            }, 500);
        }
    }

    function showResult(blob, filename, detailsText, title = 'Your clean file is ready') {
        const resultSection = document.getElementById('metaResultSection');
        const downloadBtn = document.getElementById('btnDownloadScrubbed');
        const detailsEl = document.getElementById('metaResultDetails');

        document.getElementById('metaResultTitle').textContent = title;
        if (detailsEl) {
            detailsEl.textContent = detailsText + ' (' + FileHelpers.formatFileSize(blob.size) + ')';
        }
        if (resultSection) resultSection.style.display = 'block';

        if (downloadBtn) {
            downloadBtn.onclick = () => saveAs(blob, filename);
        }
    }

    return {
        render: render
    };
})();

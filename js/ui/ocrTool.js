/**
 * OCR Tool - UI Controller
 * Client-Side Text Extraction from PDFs and Images
 * Swiss Minimalist Design System Compliant
 */

const OcrToolController = (function() {
    'use strict';

    let currentFile = null;
    let isPdf = false;
    let totalPdfPages = 1;
    let extractedText = '';
    let visit = 0; // Goes up with each new file and each run, so a slow read can't show its text or progress for another one

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;
        currentFile = null;
        extractedText = '';
        visit++;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="ocrUploadArea">
                    <input type="file" id="ocrFileInput" accept=".pdf,image/png,image/jpeg,image/webp,image/bmp" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">A scanned PDF, a receipt or a photo of a page.</p>
                </div>

                <div id="ocrWorkspace" class="file-info" style="display: none;">
                    <span id="ocrFileName"></span>
                </div>

                <div id="ocrResultSection" class="preview-area" style="display: none;">
                    <div class="panel-head">
                        <h3>Text found</h3>
                        <span class="tag" id="ocrConfidenceBadge"></span>
                    </div>
                    <textarea id="ocrOutputText" rows="12" aria-label="Text found"></textarea>
                    <p class="hint-text" id="ocrResultStats" role="status"></p>
                    <div class="result-actions">
                        <button type="button" class="btn btn-primary" id="btnCopyOcrText"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span> Copy text</button>
                        <button type="button" class="btn btn-success" id="btnDownloadOcrTxt"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download as TXT</button>
                    </div>
                </div>

                <div class="settings-group">
                    <div class="field">
                        <label for="ocrLanguage">Language of the text</label>
                        <select id="ocrLanguage" data-plain>
                            <option value="eng" selected>English</option>
                            <option value="spa">Spanish</option>
                            <option value="fra">French</option>
                            <option value="deu">German</option>
                            <option value="ita">Italian</option>
                            <option value="por">Portuguese</option>
                        </select>
                    </div>
                    <div id="ocrPageSelectGroup" class="field" style="display: none;">
                        <label for="ocrPageSelect">Page to read</label>
                        <select id="ocrPageSelect" data-plain></select>
                    </div>
                    <p class="hint-text">The first time, the text reader and its language file are downloaded. Your document stays on your device.</p>
                </div>

                <button type="button" class="btn btn-primary" id="btnStartOcr" disabled><span class="material-symbols-outlined" aria-hidden="true">document_scanner</span> Read text</button>
                <button type="button" class="btn btn-secondary" id="btnOcrReset"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>

                <div class="progress-container" id="ocrProgress" role="status">
                    <div class="progress-bar" id="ocrProgressBar"></div>
                    <div class="progress-text"><span id="ocrProgressText">Starting the text reader...</span></div>
                </div>
            </div>
        `;

        initEvents();
    }

    function initEvents() {
        const fileInput = document.getElementById('ocrFileInput');
        const uploadArea = document.getElementById('ocrUploadArea');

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
                if (this.files && this.files[0]) {
                    loadFile(this.files[0]);
                }
            });
        }

        const btnStart = document.getElementById('btnStartOcr');
        if (btnStart) btnStart.addEventListener('click', executeOcr);

        const btnReset = document.getElementById('btnOcrReset');
        if (btnReset) btnReset.addEventListener('click', render);

        const btnCopy = document.getElementById('btnCopyOcrText');
        if (btnCopy) btnCopy.addEventListener('click', copyText);

        const btnDownloadTxt = document.getElementById('btnDownloadOcrTxt');
        if (btnDownloadTxt) btnDownloadTxt.addEventListener('click', downloadTxt);
    }

    async function loadFile(file) {
        if (!file) return;
        currentFile = file;
        extractedText = '';
        visit++;
        document.getElementById('ocrResultSection').style.display = 'none';
        document.getElementById('ocrProgress').style.display = 'none';
        document.getElementById('btnStartOcr').disabled = false;

        const workspace = document.getElementById('ocrWorkspace');
        const fileNameEl = document.getElementById('ocrFileName');

        if (workspace) workspace.style.display = 'flex';
        if (fileNameEl) {
            fileNameEl.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
        }

        isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
        const pageGroup = document.getElementById('ocrPageSelectGroup');
        const pageSelect = document.getElementById('ocrPageSelect');

        // The pages of the last file, until those of this one are known
        if (pageGroup) pageGroup.style.display = 'none';
        if (pageSelect) pageSelect.innerHTML = '';

        if (isPdf) {
            try {
                const buffer = await file.arrayBuffer();
                const pdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: buffer }));
                if (file !== currentFile) return; // Another file was chosen, or the tool was left
                totalPdfPages = pdf.numPages;

                if (pageGroup && pageSelect) {
                    pageGroup.style.display = 'grid';
                    pageSelect.innerHTML = '';
                    for (let i = 1; i <= totalPdfPages; i++) {
                        const opt = document.createElement('option');
                        opt.value = i;
                        opt.textContent = 'Page ' + i + ' of ' + totalPdfPages;
                        pageSelect.appendChild(opt);
                    }
                }
            } catch (err) {
                console.error('Error reading PDF pages for OCR:', err);
            }
        }
    }

    async function executeOcr() {
        if (!currentFile) return;

        const thisVisit = ++visit;
        const progress = document.getElementById('ocrProgress');
        const progressBar = document.getElementById('ocrProgressBar');
        const progressText = document.getElementById('ocrProgressText');
        const btnStart = document.getElementById('btnStartOcr');
        const lang = document.getElementById('ocrLanguage').value || 'eng';

        // False once there is a new file or run, or the user opened another tool
        const isCurrent = () => thisVisit === visit && progress.isConnected;

        if (progress) progress.style.display = 'block';
        if (progressBar) progressBar.style.width = '0%';
        if (progressText) progressText.textContent = 'Starting the text reader...';
        if (btnStart) btnStart.disabled = true;

        function updateProgress(m) {
            if (!m || !isCurrent()) return;
            const pct = Math.round((m.progress || 0) * 100);
            if (progressBar) progressBar.style.width = Math.max(15, pct) + '%';
            if (progressText) {
                const statusMsg = m.status ? m.status.replace(/_/g, ' ') : 'processing';
                progressText.textContent = statusMsg.charAt(0).toUpperCase() + statusMsg.slice(1) + ' (' + pct + '%)';
            }
        }

        try {
            let result;

            if (isPdf) {
                const pageNumber = parseInt(document.getElementById('ocrPageSelect').value) || 1;
                const buffer = await currentFile.arrayBuffer();
                result = await OcrEngine.recognizePdfPage(buffer, pageNumber, lang, updateProgress);
            } else {
                result = await OcrEngine.recognizeImage(currentFile, lang, updateProgress);
            }

            if (!isCurrent()) return;
            if (progressBar) progressBar.style.width = '100%';
            extractedText = result.text.trim();

            displayResult(extractedText, result.confidence);

            if (typeof showToast === 'function') showToast('success', 'OCR extraction finished!');

        } catch (err) {
            console.error('OCR failed:', err);
            if (!isCurrent()) return;
            if (typeof showToast === 'function') showToast('error', 'OCR error: ' + (err.message || err));
        } finally {
            if (isCurrent()) {
                if (btnStart) btnStart.disabled = false;
                setTimeout(() => {
                    if (isCurrent()) progress.style.display = 'none';
                }, 600);
            }
        }
    }

    function displayResult(text, confidence) {
        const resultSection = document.getElementById('ocrResultSection');
        const output = document.getElementById('ocrOutputText');
        const statsEl = document.getElementById('ocrResultStats');
        const confBadge = document.getElementById('ocrConfidenceBadge');

        if (output) output.value = text;
        if (confBadge) confBadge.textContent = confidence + '% confidence';
        if (statsEl) {
            const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
            const charCount = text.length;
            statsEl.textContent = 'Recognized ' + wordCount + ' words (' + charCount + ' characters).';
        }

        if (resultSection) resultSection.style.display = 'block';
    }

    function copyText() {
        if (!extractedText) return;
        navigator.clipboard.writeText(extractedText).then(() => {
            if (typeof showToast === 'function') showToast('success', 'Text copied to clipboard!');
        }).catch(() => {
            const output = document.getElementById('ocrOutputText');
            if (output) {
                output.select();
                document.execCommand('copy');
                if (typeof showToast === 'function') showToast('success', 'Text copied to clipboard!');
            }
        });
    }

    function downloadTxt() {
        if (!extractedText) return;
        const blob = new Blob([extractedText], { type: 'text/plain;charset=utf-8' });
        const outName = currentFile.name.replace(/\.[^/.]+$/, '') + '-extracted.txt';
        saveAs(blob, outName);
    }

    return {
        render: render
    };
})();

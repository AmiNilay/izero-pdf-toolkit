/**
 * iZeroPDF - PDF to Editable Word (.docx) Tool UI Controller
 * Swiss Minimalist Design System
 */

function renderPdfToDocxTool() {
    const container = document.getElementById('toolContent');
    const pageHome = document.getElementById('page-home') || document.getElementById('home');
    if (pageHome) pageHome.style.display = 'none';
    if (!container) return;
    container.style.display = 'block';
    container.style.visibility = 'visible';
    container.style.opacity = '1';

    let currentFile = null;
    let docxBlob = null;

    container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="docxDropzone">
                    <input type="file" id="docxFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Best for PDFs with real text. A scan has no text to convert.</p>
                </div>

                <div id="docxFileInfo" class="file-info" style="display: none;">
                    <div class="file-text"><strong id="pdfFileName"></strong><span id="pdfFileMeta"></span></div>
                    <button type="button" class="remove-file-btn" id="changeFileBtn" aria-label="Remove this file" title="Remove this file"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                </div>

                <div class="settings-group" id="docxPanel">
                    <ul class="ticks">
                        <li><span class="material-symbols-outlined" aria-hidden="true">check</span><span>Text you can edit, page by page</span></li>
                        <li><span class="material-symbols-outlined" aria-hidden="true">check</span><span>Bold titles and headings are detected</span></li>
                        <li><span class="material-symbols-outlined" aria-hidden="true">check</span><span>Opens in Word, Google Docs, Pages and LibreOffice</span></li>
                    </ul>
                </div>

                <button type="button" class="btn btn-primary" id="startDocxBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">description</span> Convert to Word</button>

                <div class="progress-container" id="docxProgressContainer" role="status">
                    <div class="progress-bar" id="docxProgressBar"></div>
                    <div class="progress-text"><span id="docxProgressStatus">Reading text...</span> <span id="docxProgressPercent">0%</span></div>
                </div>

                <div id="docxResultPanel" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your Word file is ready</strong>
                            <p>Check the layout before you send it on. Complex pages can look different.</p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadDocxBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download Word file</button>
                    </div>
                </div>
            </div>
        `;

    // Elements
    const dropzone = document.getElementById('docxDropzone');
    const fileInput = document.getElementById('docxFileInput');
    const fileInfo = document.getElementById('docxFileInfo');
    const changeFileBtn = document.getElementById('changeFileBtn');
    const startBtn = document.getElementById('startDocxBtn');
    const progressContainer = document.getElementById('docxProgressContainer');
    const progressBar = document.getElementById('docxProgressBar');
    const progressStatus = document.getElementById('docxProgressStatus');
    const progressPercent = document.getElementById('docxProgressPercent');
    const resultPanel = document.getElementById('docxResultPanel');
    const downloadBtn = document.getElementById('downloadDocxBtn');

    dropzone.addEventListener('click', () => fileInput.click());

    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleFileSelect(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            handleFileSelect(e.target.files[0]);
        }
    });

    changeFileBtn.addEventListener('click', () => {
        currentFile = null;
        docxBlob = null;
        fileInput.value = '';
        fileInfo.style.display = 'none';
        startBtn.disabled = true;
        resultPanel.style.display = 'none';
    });

    function formatBytes(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(2) + ' MB';
    }

    function handleFileSelect(file) {
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            showToast('error', 'Please choose a PDF file');
            return;
        }

        currentFile = file;
        document.getElementById('pdfFileName').textContent = file.name;
        document.getElementById('pdfFileMeta').textContent = formatBytes(file.size);

        docxBlob = null;
        fileInfo.style.display = 'flex';
        startBtn.disabled = false;
        resultPanel.style.display = 'none';
    }

    startBtn.addEventListener('click', async () => {
        if (!currentFile) return;

        startBtn.disabled = true;
        progressContainer.style.display = 'block';
        resultPanel.style.display = 'none';

        try {
            docxBlob = await DocxEngine.convertPdfToDocx(currentFile, {
                onProgress: (current, total, statusText) => {
                    const pct = Math.round((current / total) * 100);
                    progressBar.style.width = pct + '%';
                    progressPercent.textContent = pct + '%';
                    progressStatus.textContent = statusText;
                }
            });

            resultPanel.style.display = 'block';
            if (typeof window.incrementFileCount === 'function') {
                window.incrementFileCount();
            }
        } catch (err) {
            console.error('Docx conversion error:', err);
            showToast('error', 'Error converting to Word: ' + err.message);
        } finally {
            startBtn.disabled = false;
            progressContainer.style.display = 'none';
        }
    });

    downloadBtn.addEventListener('click', () => {
        if (!docxBlob) return;
        const originalName = currentFile ? currentFile.name.replace(/\.pdf$/i, '') : 'document';
        saveAs(docxBlob, `${originalName}.docx`);
    });
}

if (typeof window !== 'undefined') {
    window.renderPdfToDocxTool = renderPdfToDocxTool;
}

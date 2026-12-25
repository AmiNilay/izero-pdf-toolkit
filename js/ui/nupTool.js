/**
 * iZeroPDF - N-Up Multi-Page Imposition Tool UI Controller
 */

function renderNupTool() {
    const container = document.getElementById('toolContent');
    const pageHome = document.getElementById('page-home') || document.getElementById('home');
    if (pageHome) pageHome.style.display = 'none';
    if (!container) return;
    container.style.display = 'block';
    container.style.visibility = 'visible';
    container.style.opacity = '1';

    let currentFile = null;
    let pageCount = 0;
    let imposedPdfBytes = null;
    let inputVersion = 0; // Changes with the file and settings, so late results can be recognised

    container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="nupDropzone">
                    <input type="file" id="nupFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Print 2, 4, 6 or 8 pages on each sheet.</p>
                </div>

                <div id="nupFileInfo" class="file-info" style="display: none;">
                    <div class="file-text"><strong id="pdfFileName"></strong><span id="pdfFileSummary"></span></div>
                    <button type="button" class="remove-file-btn" id="changeFileBtn" aria-label="Remove this file" title="Remove this file"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                </div>

                <div class="sheet-preview" id="nupSketch" aria-hidden="true"></div>

                <div class="settings-group" id="nupPanel">
                    <div class="field">
                        <label for="nupSelect">Pages on each sheet</label>
                        <select id="nupSelect">
                            <option value="2">2</option>
                            <option value="4" selected>4</option>
                            <option value="6">6</option>
                            <option value="8">8</option>
                        </select>
                    </div>
                    <div class="field">
                        <label for="orientationSelect">Sheet direction</label>
                        <select id="orientationSelect">
                            <option value="landscape" selected>Landscape</option>
                            <option value="portrait">Portrait</option>
                        </select>
                    </div>
                    <div class="field">
                        <label for="paperSizeSelect">Paper size</label>
                        <select id="paperSizeSelect">
                            <option value="A4" selected>A4</option>
                            <option value="Letter">Letter</option>
                            <option value="Legal">Legal</option>
                        </select>
                    </div>
                    <label><input type="checkbox" id="drawBordersCheckbox" checked> Draw a thin line around each page</label>
                    <div class="estimate-box" role="status"><span id="calculatedSheetsBadge">Open a PDF to see how many sheets you need</span></div>
                </div>

                <button type="button" class="btn btn-primary" id="startNupBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">dashboard</span> Create sheets</button>

                <div class="progress-container" id="nupProgressContainer" role="status">
                    <div class="progress-bar" id="nupProgressBar"></div>
                    <div class="progress-text"><span id="nupProgressStatus">Placing pages...</span> <span id="nupProgressPercent">0%</span></div>
                </div>

                <div id="nupResultPanel" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your sheets are ready</strong>
                            <p id="resultSummaryText"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadNupBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download PDF</button>
                    </div>
                </div>
            </div>
        `;

    // Elements
    const dropzone = document.getElementById('nupDropzone');
    const fileInput = document.getElementById('nupFileInput');
    const fileInfo = document.getElementById('nupFileInfo');
    const sketch = document.getElementById('nupSketch');
    const panel = document.getElementById('nupPanel');
    const changeFileBtn = document.getElementById('changeFileBtn');
    const nupSelect = document.getElementById('nupSelect');
    const orientationSelect = document.getElementById('orientationSelect');
    const paperSizeSelect = document.getElementById('paperSizeSelect');
    const drawBordersCheckbox = document.getElementById('drawBordersCheckbox');
    const calculatedSheetsBadge = document.getElementById('calculatedSheetsBadge');
    const startBtn = document.getElementById('startNupBtn');
    const progressContainer = document.getElementById('nupProgressContainer');
    const progressBar = document.getElementById('nupProgressBar');
    const progressStatus = document.getElementById('nupProgressStatus');
    const progressPercent = document.getElementById('nupProgressPercent');
    const resultPanel = document.getElementById('nupResultPanel');
    const resultSummaryText = document.getElementById('resultSummaryText');
    const downloadBtn = document.getElementById('downloadNupBtn');

    /** The imposed PDF no longer matches what is on screen */
    function clearResult() {
        inputVersion++;
        imposedPdfBytes = null;
        resultPanel.style.display = 'none';
    }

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
        fileInput.value = ''; // So the same file can be picked again
    });

    changeFileBtn.addEventListener('click', () => {
        currentFile = null;
        clearResult();
        fileInfo.style.display = 'none';
        startBtn.disabled = true;
        updateYieldBadge();
    });

    /** A small picture of one sheet with the chosen settings */
    function updateSketch() {
        const n = parseInt(nupSelect.value, 10);
        const wide = orientationSelect.value === 'landscape';
        const columns = (wide ? { 2: 2, 4: 2, 6: 3, 8: 4 } : { 2: 1, 4: 2, 6: 2, 8: 2 })[n]; // As NupEngine lays them out
        sketch.className = 'sheet-preview' + (wide ? ' wide' : '') + (drawBordersCheckbox.checked ? ' lined' : '');
        sketch.style.setProperty('--columns', columns);
        sketch.innerHTML = Array.from({ length: n }, (_, i) => `<span>${i + 1}</span>`).join('');
    }

    function updateYieldBadge() {
        if (!currentFile) {
            calculatedSheetsBadge.textContent = 'Open a PDF to see how many sheets you need';
            return;
        }
        const n = parseInt(nupSelect.value, 10);
        const sheets = Math.ceil(pageCount / n) || 1;
        calculatedSheetsBadge.textContent = `${pageCount} page${pageCount === 1 ? '' : 's'} on ${sheets} sheet${sheets === 1 ? '' : 's'}`;
    }

    nupSelect.addEventListener('change', () => {
        const n = parseInt(nupSelect.value, 10);
        if (n === 2 || n === 6) {
            orientationSelect.value = 'landscape';
        }
        updateYieldBadge();
    });

    [nupSelect, orientationSelect, paperSizeSelect, drawBordersCheckbox].forEach(input => {
        input.addEventListener('change', () => {
            clearResult();
            updateSketch();
        });
    });
    updateSketch();

    async function handleFileSelect(file) {
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            showToast('error', 'Please choose a PDF file.');
            return;
        }

        clearResult();
        const version = inputVersion;
        try {
            const buf = await file.arrayBuffer();
            const doc = await PdfLoader.load(buf);
            const pages = doc.getPageCount();
            if (version !== inputVersion || !panel.isConnected) return;
            pageCount = pages;
        } catch (err) {
            if (version !== inputVersion || !panel.isConnected) return;
            console.error('N-Up error:', err);
            showToast('error', 'Could not open this PDF: ' + err.message);
            return;
        }

        currentFile = file;
        document.getElementById('pdfFileName').textContent = file.name;
        document.getElementById('pdfFileSummary').textContent = `${pageCount} page${pageCount === 1 ? '' : 's'}, ${FileHelpers.formatFileSize(file.size)}`;
        updateYieldBadge();
        fileInfo.style.display = 'flex';
        startBtn.disabled = false;
    }

    startBtn.addEventListener('click', async () => {
        if (!currentFile) return;

        startBtn.disabled = true;
        progressContainer.style.display = 'block';
        clearResult();
        const version = inputVersion;
        let lost = { annotations: 0, links: 0 };

        const nup = parseInt(nupSelect.value, 10);
        const orientation = orientationSelect.value;
        const paperSize = paperSizeSelect.value;
        const drawBorders = drawBordersCheckbox.checked;

        try {
            const bytes = await NupEngine.imposePdf(currentFile, {
                nup: nup,
                orientation: orientation,
                paperSize: paperSize,
                drawBorders: drawBorders,
                onLost: (counts) => { lost = counts; },
                onProgress: (current, total, statusText) => {
                    const pct = Math.round((current / total) * 100);
                    progressBar.style.width = pct + '%';
                    progressPercent.textContent = pct + '%';
                    progressStatus.textContent = statusText;
                }
            });

            if (!panel.isConnected) return;
            if (version !== inputVersion) {
                if (currentFile) showToast('info', 'File or settings changed. Create the sheets again.');
                return;
            }

            imposedPdfBytes = bytes;
            const sheets = Math.ceil(pageCount / nup);
            let summary = `${sheets} sheet${sheets === 1 ? '' : 's'} with up to ${nup} pages each.`;
            if (lost.annotations) summary += ` Comments or form fields that could not be drawn: ${lost.annotations}.`;
            if (lost.links) summary += ' Links are no longer clickable.';
            resultSummaryText.textContent = summary;
            resultPanel.style.display = 'block';
            if (typeof window.incrementFileCount === 'function') {
                window.incrementFileCount();
            }
        } catch (err) {
            if (!panel.isConnected) return;
            console.error('N-Up error:', err);
            showToast('error', 'Could not create the sheets: ' + err.message);
        } finally {
            startBtn.disabled = !currentFile;
            progressContainer.style.display = 'none';
        }
    });

    downloadBtn.addEventListener('click', () => {
        if (!imposedPdfBytes) return;
        const blob = new Blob([imposedPdfBytes], { type: 'application/pdf' });
        const originalName = currentFile ? currentFile.name.replace(/\.pdf$/i, '') : 'document';
        saveAs(blob, `${originalName}-${nupSelect.value}up.pdf`);
    });
}

if (typeof window !== 'undefined') {
    window.renderNupTool = renderNupTool;
}

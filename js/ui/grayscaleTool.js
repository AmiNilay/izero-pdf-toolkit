/**
 * iZeroPDF - Grayscale & Monochrome Tool UI Controller
 * Swiss Minimalist Design System
 */

function renderGrayscaleTool() {
    const container = document.getElementById('toolContent');
    const pageHome = document.getElementById('page-home') || document.getElementById('home');
    if (pageHome) pageHome.style.display = 'none';
    if (!container) return;
    container.style.display = 'block';
    container.style.visibility = 'visible';
    container.style.opacity = '1';

    let currentFile = null;
    let originalSize = 0;
    let convertedPdfBytes = null;

    container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="grayscaleDropzone">
                    <input type="file" id="grayscaleFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Turn color pages gray, or pure black and white to save toner.</p>
                </div>

                <div id="grayscaleFileInfo" class="file-info" style="display: none;">
                    <div class="file-text"><strong id="pdfFileName"></strong><span id="pdfFileSize"></span></div>
                    <button type="button" class="remove-file-btn" id="changeFileBtn" aria-label="Remove this file" title="Remove this file"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                </div>

                <div class="settings-group" id="grayscalePanel">
                    <div class="field">
                        <label for="grayscaleMode">Convert to</label>
                        <select id="grayscaleMode">
                            <option value="grayscale">Grayscale (Keeps photos clear)</option>
                            <option value="monochrome">Black and white (For text and forms)</option>
                        </select>
                    </div>
                    <div id="thresholdGroup" class="field" style="display: none;">
                        <div class="field-top"><label for="thresholdSlider">Threshold</label><span id="threshVal">128</span></div>
                        <input type="range" id="thresholdSlider" min="50" max="220" value="128">
                        <p class="hint-text">Higher makes light text darker. Lower clears a speckled background.</p>
                    </div>
                    <div class="field">
                        <label for="qualitySelect">Quality</label>
                        <select id="qualitySelect">
                            <option value="0.85">Balanced (85% quality)</option>
                            <option value="0.95">High (95% quality)</option>
                            <option value="0.65">Smallest file (65% quality)</option>
                        </select>
                    </div>
                </div>

                <button type="button" class="btn btn-primary" id="startConvertBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">tune</span> Convert PDF</button>

                <div class="progress-container" id="progressContainer" role="status">
                    <div class="progress-bar" id="progressBar"></div>
                    <div class="progress-text"><span id="progressStatus">Converting pages...</span> <span id="progressPercent">0%</span></div>
                </div>

                <div id="resultPanel" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your PDF is ready</strong>
                            <p id="sizeComparison"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadGrayscaleBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download PDF</button>
                    </div>
                </div>
            </div>
        `;

    // Elements
    const dropzone = document.getElementById('grayscaleDropzone');
    const fileInput = document.getElementById('grayscaleFileInput');
    const fileInfo = document.getElementById('grayscaleFileInfo');
    const changeFileBtn = document.getElementById('changeFileBtn');
    const modeSelect = document.getElementById('grayscaleMode');
    const thresholdGroup = document.getElementById('thresholdGroup');
    const thresholdSlider = document.getElementById('thresholdSlider');
    const threshVal = document.getElementById('threshVal');
    const qualitySelect = document.getElementById('qualitySelect');
    const startConvertBtn = document.getElementById('startConvertBtn');
    const progressContainer = document.getElementById('progressContainer');
    const progressBar = document.getElementById('progressBar');
    const progressStatus = document.getElementById('progressStatus');
    const progressPercent = document.getElementById('progressPercent');
    const resultPanel = document.getElementById('resultPanel');
    const sizeComparison = document.getElementById('sizeComparison');
    const downloadBtn = document.getElementById('downloadGrayscaleBtn');

    // Click and Drop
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
        convertedPdfBytes = null;
        fileInput.value = '';
        fileInfo.style.display = 'none';
        startConvertBtn.disabled = true;
        resultPanel.style.display = 'none';
    });

    modeSelect.addEventListener('change', () => {
        thresholdGroup.style.display = modeSelect.value === 'monochrome' ? 'grid' : 'none';
    });

    thresholdSlider.addEventListener('input', () => {
        threshVal.textContent = thresholdSlider.value;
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
        originalSize = file.size;

        document.getElementById('pdfFileName').textContent = file.name;
        document.getElementById('pdfFileSize').textContent = formatBytes(file.size);

        convertedPdfBytes = null;
        fileInfo.style.display = 'flex';
        startConvertBtn.disabled = false;
        resultPanel.style.display = 'none';
    }

    startConvertBtn.addEventListener('click', async () => {
        if (!currentFile) return;

        startConvertBtn.disabled = true;
        progressContainer.style.display = 'block';
        resultPanel.style.display = 'none';

        const mode = modeSelect.value;
        const threshold = parseInt(thresholdSlider.value, 10);
        const quality = parseFloat(qualitySelect.value);

        try {
            convertedPdfBytes = await GrayscaleEngine.convertPdfToGrayscale(currentFile, {
                mode: mode,
                threshold: threshold,
                quality: quality,
                scale: 2.0,
                onProgress: (current, total, statusText) => {
                    const pct = Math.round((current / total) * 100);
                    progressBar.style.width = pct + '%';
                    progressPercent.textContent = pct + '%';
                    progressStatus.textContent = statusText;
                }
            });

            // Show result
            const newSize = convertedPdfBytes.length;
            const diff = originalSize - newSize;
            const pctReduced = ((diff / originalSize) * 100).toFixed(1);

            let diffText = '';
            if (diff > 0) {
                diffText = `Reduced from ${formatBytes(originalSize)} to ${formatBytes(newSize)} (${pctReduced}% smaller)`;
            } else {
                diffText = `The new file is ${formatBytes(newSize)}`;
            }

            sizeComparison.textContent = diffText;
            resultPanel.style.display = 'block';
            if (typeof window.incrementFileCount === 'function') {
                window.incrementFileCount();
            }
        } catch (err) {
            console.error('Grayscale conversion error:', err);
            showToast('error', 'Error converting PDF: ' + err.message);
        } finally {
            startConvertBtn.disabled = false;
            progressContainer.style.display = 'none';
        }
    });

    downloadBtn.addEventListener('click', () => {
        if (!convertedPdfBytes) return;
        const blob = new Blob([convertedPdfBytes], { type: 'application/pdf' });
        const originalName = currentFile ? currentFile.name.replace(/\.pdf$/i, '') : 'document';
        const outName = `${originalName}-${modeSelect.value}.pdf`;
        saveAs(blob, outName);
    });
}

if (typeof window !== 'undefined') {
    window.renderGrayscaleTool = renderGrayscaleTool;
}

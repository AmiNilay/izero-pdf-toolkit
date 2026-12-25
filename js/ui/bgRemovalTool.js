/**
 * Background Removal Tool - UI Controller
 * Client-Side Transparency Extraction & Signature Cleaning
 * Swiss Minimalist Design System Compliant
 */

const BgRemovalToolController = (function() {
    'use strict';

    let currentFile = null;
    let originalImageEl = null;
    let processedBlob = null;
    let isProcessing = false;
    let needsRerun = false;

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;
        currentFile = null;
        originalImageEl = null;
        processedBlob = null;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="bgUploadArea">
                    <input type="file" id="bgFileInput" accept="image/png,image/jpeg,image/webp,image/bmp" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Works best with signatures, logos and pictures on one plain color.</p>
                </div>

                <div id="bgWorkspace" class="file-info" style="display: none;">
                    <span id="bgFileName"></span>
                </div>

                <div id="bgPreview" class="viewer checker" style="display: none;">
                    <img id="bgOutputPreviewImg" alt="Your image without its background">
                </div>

                <div class="settings-group">
                    <div class="field">
                        <label for="bgTargetPreset">Color to remove</label>
                        <select id="bgTargetPreset">
                            <option value="white" selected>White (Paper and light backgrounds)</option>
                            <option value="black">Black (Dark backgrounds)</option>
                            <option value="custom">Another color (Pick it yourself)</option>
                        </select>
                    </div>
                    <div id="bgCustomColorWrapper" class="field" style="display: none;">
                        <label for="bgCustomColorInput">Color</label>
                        <input type="color" id="bgCustomColorInput" value="#ffffff">
                    </div>
                    <div class="field">
                        <div class="field-top"><label for="bgToleranceSlider">Tolerance</label><span id="bgToleranceVal">35%</span></div>
                        <input type="range" id="bgToleranceSlider" min="5" max="85" value="35">
                    </div>
                    <p class="hint-text">Higher removes more shades close to that color.</p>
                </div>

                <button type="button" class="btn btn-primary" id="btnDownloadTransparentPng" disabled><span class="material-symbols-outlined" aria-hidden="true">download</span> Download PNG</button>
                <button type="button" class="btn btn-secondary" id="btnBgReset"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>
            </div>
        `;

        initEvents();
    }

    function initEvents() {
        const fileInput = document.getElementById('bgFileInput');
        const uploadArea = document.getElementById('bgUploadArea');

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
                    loadImage(e.dataTransfer.files[0]);
                }
            });
            fileInput.addEventListener('change', function() {
                if (this.files && this.files[0]) {
                    loadImage(this.files[0]);
                }
            });
        }

        const presetSelect = document.getElementById('bgTargetPreset');
        const customWrapper = document.getElementById('bgCustomColorWrapper');
        if (presetSelect && customWrapper) {
            presetSelect.onchange = () => {
                customWrapper.style.display = presetSelect.value === 'custom' ? 'grid' : 'none';
                applyBackgroundRemoval();
            };
        }

        const customColorInput = document.getElementById('bgCustomColorInput');
        if (customColorInput) customColorInput.oninput = applyBackgroundRemoval;

        const slider = document.getElementById('bgToleranceSlider');
        const sliderVal = document.getElementById('bgToleranceVal');
        if (slider && sliderVal) {
            slider.oninput = () => {
                sliderVal.textContent = slider.value + '%';
                applyBackgroundRemoval();
            };
        }

        const downloadBtn = document.getElementById('btnDownloadTransparentPng');
        if (downloadBtn) {
            downloadBtn.onclick = () => {
                if (!processedBlob || !currentFile) return;
                const outName = currentFile.name.replace(/\.[^/.]+$/, '') + '-transparent.png';
                saveAs(processedBlob, outName);
                if (typeof incrementFileCount === 'function') incrementFileCount();
                if (typeof showToast === 'function') showToast('success', 'Transparent PNG downloaded!');
            };
        }

        const resetBtn = document.getElementById('btnBgReset');
        if (resetBtn) resetBtn.addEventListener('click', render);
    }

    function loadImage(file) {
        if (!file || !file.type.startsWith('image/')) {
            if (typeof showToast === 'function') showToast('error', 'Please upload a valid image file.');
            return;
        }

        currentFile = file;
        processedBlob = null;
        const workspace = document.getElementById('bgWorkspace');
        const fileNameEl = document.getElementById('bgFileName');

        if (workspace) workspace.style.display = 'flex';
        if (fileNameEl) {
            fileNameEl.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
        }

        originalImageEl = new Image();
        originalImageEl.onload = () => {
            document.getElementById('bgPreview').style.display = '';
            applyBackgroundRemoval();
        };
        originalImageEl.src = URL.createObjectURL(file);
    }

    async function applyBackgroundRemoval() {
        if (!originalImageEl) return;

        // One run at a time, then once more with the latest settings; otherwise a slow
        // earlier run could finish last and replace the result
        if (isProcessing) {
            needsRerun = true;
            return;
        }
        const downloadBtn = document.getElementById('btnDownloadTransparentPng');
        if (!downloadBtn) return;

        const preset = document.getElementById('bgTargetPreset').value;
        const tolerance = parseInt(document.getElementById('bgToleranceSlider').value) || 35;
        let targetColor = [255, 255, 255];

        if (preset === 'black') {
            targetColor = [0, 0, 0];
        } else if (preset === 'custom') {
            const hex = document.getElementById('bgCustomColorInput').value;
            const r = parseInt(hex.slice(1, 3), 16);
            const g = parseInt(hex.slice(3, 5), 16);
            const b = parseInt(hex.slice(5, 7), 16);
            targetColor = [r, g, b];
        }

        isProcessing = true;
        downloadBtn.disabled = true;
        try {
            processedBlob = await BgRemovalEngine.removeBackground(originalImageEl, {
                targetColor: targetColor,
                tolerance: tolerance,
                smooth: true
            });

            const previewImg = document.getElementById('bgOutputPreviewImg');
            if (previewImg) {
                if (previewImg.src) URL.revokeObjectURL(previewImg.src);
                previewImg.src = URL.createObjectURL(processedBlob);
            }
        } catch (err) {
            console.error('Background removal failed:', err);
        }

        isProcessing = false;
        downloadBtn.disabled = false;
        if (needsRerun) {
            needsRerun = false;
            applyBackgroundRemoval();
        }
    }

    return {
        render: render
    };
})();

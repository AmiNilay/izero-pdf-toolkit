/**
 * iZeroPDF - Batch Folder Processing Tool UI Controller
 * Swiss Minimalist Design System
 */

function renderBatchTool() {
    const container = document.getElementById('toolContent');
    const pageHome = document.getElementById('page-home') || document.getElementById('home');
    if (pageHome) pageHome.style.display = 'none';
    if (!container) return;
    container.style.display = 'block';
    container.style.visibility = 'visible';
    container.style.opacity = '1';

    let currentDirHandle = null;
    let scannedFiles = [];
    let batchResult = null;
    const isFsaSupported = BatchEngine.hasDirectoryPicker();

    container.innerHTML = `
            <div class="tool-page">
                <div class="upload-dropzone" id="batchDropzone" data-plain>
                    <svg class="ic zone-icon" aria-hidden="true"><use href="#i-batch-folder"/></svg>
                    <div class="drop-copy">
                        <p class="upload-text">Choose a folder</p>
                        <p class="upload-hint">
                            ${isFsaSupported ? 'Finished files are saved in a new subfolder inside it. Your originals stay as they are.' : 'Finished files are packed into one ZIP. Your originals stay as they are.'}
                        </p>
                    </div>
                    <button type="button" class="btn btn-primary" id="selectFolderBtn"><span class="material-symbols-outlined" aria-hidden="true">folder_open</span> Choose folder</button>
                    <input type="file" id="batchFallbackInput" webkitdirectory directory multiple aria-hidden="true" tabindex="-1">
                </div>

                <div id="batchPanel" class="preview-area" style="display: none;">
                    <div class="file-info folder">
                        <div class="file-text"><strong id="batchFolderTitle"></strong><span id="batchCountSummary"></span></div>
                        <button type="button" class="btn btn-secondary btn-sm" id="changeFolderBtn">Change folder</button>
                    </div>
                    <div class="table-wrap" tabindex="0" role="region" aria-label="Files in the folder">
                        <table>
                            <thead><tr><th scope="col">File</th><th scope="col">Size</th><th scope="col">Type</th></tr></thead>
                            <tbody id="batchFilesTable"></tbody>
                        </table>
                    </div>
                </div>

                <div class="settings-group">
                    <div class="field">
                        <label for="batchOperationSelect">Do this to every file</label>
                        <select id="batchOperationSelect">
                            <option value="scrub-metadata">Remove metadata (Hidden details in PDFs and photos)</option>
                            <option value="grayscale-pdf">Make PDFs gray (To save toner)</option>
                            <option value="flatten-pdf">Flatten PDFs (Fixes forms and notes in place)</option>
                            <option value="convert-to-webp">Images to WebP (For smaller images)</option>
                        </select>
                    </div>
                </div>

                <button type="button" class="btn btn-primary" id="startBatchBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">play_arrow</span> Process files</button>

                <div class="progress-container" id="batchProgressContainer" role="status">
                    <div class="progress-bar" id="batchProgressBar"></div>
                    <div class="progress-text"><span id="batchProgressStatus">Processing files...</span> <span id="batchProgressPercent">0%</span></div>
                </div>

                <div id="batchResultPanel" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong id="batchResultTitle">All files processed</strong>
                            <p id="batchResultDesc"></p>
                        </div>
                    </div>
                    <ul id="batchResultIssues" class="issue-list" style="display: none;"></ul>
                    <button type="button" class="btn btn-success" id="downloadZipBtn" style="display: none;"><span class="material-symbols-outlined" aria-hidden="true">folder_zip</span> Download ZIP</button>
                </div>
            </div>
        `;

    // Elements
    const dropzone = document.getElementById('batchDropzone');
    const selectFolderBtn = document.getElementById('selectFolderBtn');
    const fallbackInput = document.getElementById('batchFallbackInput');
    const panel = document.getElementById('batchPanel');
    const folderTitle = document.getElementById('batchFolderTitle');
    const countSummary = document.getElementById('batchCountSummary');
    const changeFolderBtn = document.getElementById('changeFolderBtn');
    const operationSelect = document.getElementById('batchOperationSelect');
    const filesTable = document.getElementById('batchFilesTable');
    const startBtn = document.getElementById('startBatchBtn');
    const progressContainer = document.getElementById('batchProgressContainer');
    const progressBar = document.getElementById('batchProgressBar');
    const progressStatus = document.getElementById('batchProgressStatus');
    const progressPercent = document.getElementById('batchProgressPercent');
    const resultPanel = document.getElementById('batchResultPanel');
    const resultTitle = document.getElementById('batchResultTitle');
    const resultIssues = document.getElementById('batchResultIssues');
    const resultDesc = document.getElementById('batchResultDesc');
    const downloadZipBtn = document.getElementById('downloadZipBtn');

    selectFolderBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (isFsaSupported) {
            try {
                currentDirHandle = await BatchEngine.pickDirectory();
                folderTitle.textContent = currentDirHandle.name;
                scannedFiles = await BatchEngine.scanDirectory(currentDirHandle);
                renderScannedFiles();
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.warn('FSA failed, falling back:', err);
                    fallbackInput.click();
                }
            }
        } else {
            fallbackInput.click();
        }
    });

    dropzone.addEventListener('click', () => {
        selectFolderBtn.click();
    });

    fallbackInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
            currentDirHandle = null;
            folderTitle.textContent = (e.target.files[0].webkitRelativePath || '').split('/')[0] || 'Your files';
            scannedFiles = Array.from(e.target.files).map(f => ({
                file: f,
                name: f.name,
                size: f.size,
                type: f.type
            }));
            renderScannedFiles();
        }
    });

    changeFolderBtn.addEventListener('click', () => {
        scannedFiles = [];
        currentDirHandle = null;
        panel.style.display = 'none';
        dropzone.style.display = '';
        fallbackInput.value = '';
        resultPanel.style.display = 'none';
        startBtn.disabled = true;
    });

    function formatBytes(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(2) + ' MB';
    }

    function renderScannedFiles() {
        const supportedCount = scannedFiles.filter(f => BatchEngine.isSupportedFile(f.name)).length;
        const unsupportedCount = scannedFiles.length - supportedCount;
        if (supportedCount === 0) {
            showToast('error', 'There are no PDFs or images this tool can open in there');
            return;
        }

        dropzone.style.display = 'none';
        panel.style.display = 'block';
        resultPanel.style.display = 'none';
        startBtn.disabled = false;
        countSummary.textContent = `${supportedCount} ${supportedCount === 1 ? 'file' : 'files'} ready` +
            (unsupportedCount > 0 ? `, ${unsupportedCount} will be skipped` : '');

        filesTable.innerHTML = scannedFiles.map(f => `
            <tr>
                <td>${FileHelpers.escapeHtml(f.name)}</td>
                <td>${formatBytes(f.size)}</td>
                <td>${FileHelpers.escapeHtml(f.name.split('.').pop().toUpperCase())}</td>
            </tr>
        `).join('');
    }

    function renderBatchResult(result) {
        const { succeeded, failed, skipped } = result;

        if (succeeded === 0) {
            resultTitle.textContent = 'No files processed';
        } else if (failed > 0) {
            resultTitle.textContent = 'Finished, with some errors';
        } else {
            resultTitle.textContent = 'All files processed';
        }
        resultTitle.closest('.result-card').classList.toggle('success', succeeded > 0 && failed === 0);

        let destination = 'Nothing was saved.';
        if (result.savedInPlace) {
            destination = 'The new files are in the "iZero_Optimized" subfolder.';
        } else if (result.zipBlob) {
            destination = 'The new files are in the ZIP.';
        }
        resultDesc.textContent = `${succeeded} succeeded, ${failed} failed, ${skipped} skipped. ${destination}`;
        downloadZipBtn.style.display = result.zipBlob ? 'flex' : 'none';

        // Failures first, then skipped files
        const issues = result.results.filter(r => r.status === 'error')
            .concat(result.results.filter(r => r.status === 'skipped'));
        resultIssues.replaceChildren(...issues.map(r => {
            const li = document.createElement('li');
            li.textContent = `${r.status === 'error' ? 'Failed' : 'Skipped'}: ${r.name} (${r.error})`;
            return li;
        }));
        resultIssues.style.display = issues.length > 0 ? 'block' : 'none';
        resultPanel.style.display = 'block';
    }

    startBtn.addEventListener('click', async () => {
        if (scannedFiles.length === 0) return;

        startBtn.disabled = true;
        progressContainer.style.display = 'block';
        resultPanel.style.display = 'none';

        const op = operationSelect.value;

        try {
            batchResult = await BatchEngine.processBatch(scannedFiles, op, {
                dirHandle: currentDirHandle
            }, (cur, tot, status) => {
                const pct = Math.round((cur / tot) * 100);
                progressBar.style.width = pct + '%';
                progressPercent.textContent = pct + '%';
                progressStatus.textContent = status;
            });

            renderBatchResult(batchResult);

            if (typeof window.incrementFileCount === 'function') {
                for (let i = 0; i < batchResult.succeeded; i++) {
                    window.incrementFileCount();
                }
            }
        } catch (err) {
            console.error('Batch error:', err);
            showToast('error', 'Error processing files: ' + err.message);
        } finally {
            startBtn.disabled = false;
            progressContainer.style.display = 'none';
        }
    });

    downloadZipBtn.addEventListener('click', () => {
        if (batchResult && batchResult.zipBlob) {
            saveAs(batchResult.zipBlob, 'iZero_Batch_Optimized.zip');
        }
    });
}

if (typeof window !== 'undefined') {
    window.renderBatchTool = renderBatchTool;
}

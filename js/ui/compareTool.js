/**
 * iZeroPDF - Visual PDF Diff & Contract Comparator Tool UI Controller
 * Swiss Minimalist Design System
 */

function renderCompareTool() {
    const container = document.getElementById('toolContent');
    const pageHome = document.getElementById('page-home') || document.getElementById('home');
    if (pageHome) pageHome.style.display = 'none';
    if (!container) return;
    container.style.display = 'block';
    container.style.visibility = 'visible';
    container.style.opacity = '1';

    let fileA = null;
    let fileB = null;
    let pdfDocA = null;
    let pdfDocB = null;
    let currentPage = 1;
    let maxPages = 1;
    let lastDiffCanvas = null;

    container.innerHTML = `
            <div class="tool-page">
                <div id="dualDropzoneContainer" class="zone-pair">
                    <div class="upload-dropzone" id="dropzoneA" data-plain>
                        <svg class="zone-page" viewBox="0 0 150 196" aria-hidden="true"><use href="#page"/></svg>
                        <div class="drop-copy">
                            <p class="upload-text">Original</p>
                            <p class="upload-hint" id="labelA">Drop the first version here</p>
                        </div>
                        <button type="button" class="btn btn-primary btn-sm" id="btnSelectA" aria-label="Choose the original PDF">Choose PDF</button>
                        <input type="file" id="inputA" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    </div>
                    <div class="upload-dropzone" id="dropzoneB" data-plain>
                        <svg class="zone-page" viewBox="0 0 150 196" aria-hidden="true"><use href="#page"/></svg>
                        <div class="drop-copy">
                            <p class="upload-text">Revised</p>
                            <p class="upload-hint" id="labelB">Drop the new version here</p>
                        </div>
                        <button type="button" class="btn btn-primary btn-sm" id="btnSelectB" aria-label="Choose the revised PDF">Choose PDF</button>
                        <input type="file" id="inputB" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    </div>
                </div>

                <div id="compareWorkspace" class="preview-area" style="display: none;">
                    <div class="panel-head">
                        <div class="pager">
                            <button type="button" class="btn btn-secondary btn-sm" id="prevPageBtn" aria-label="Previous page"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span></button>
                            <span aria-live="polite">Page <span id="curPageNum">1</span> of <span id="totalPageNum">1</span></span>
                            <button type="button" class="btn btn-secondary btn-sm" id="nextPageBtn" aria-label="Next page"><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button>
                        </div>
                        <div class="legend">
                            <span><i class="was"></i>Only in the original</span>
                            <span><i class="now"></i>Only in the revised</span>
                            <span id="diffSummaryBadge" class="tag" role="status">0% changed</span>
                        </div>
                        <div class="pill-row">
                            <button type="button" class="btn btn-primary btn-sm" id="downloadDiffImgBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Save this comparison</button>
                            <button type="button" class="btn btn-secondary btn-sm" id="resetFilesBtn">Compare other files</button>
                        </div>
                    </div>
                    <div class="compare-grid">
                        <figure>
                            <figcaption>Original</figcaption>
                            <div id="containerA" class="viewer"></div>
                        </figure>
                        <figure>
                            <figcaption>Differences</figcaption>
                            <div id="containerDiff" class="viewer"></div>
                        </figure>
                        <figure>
                            <figcaption>Revised</figcaption>
                            <div id="containerB" class="viewer"></div>
                        </figure>
                    </div>
                </div>
            </div>
        `;

    // Elements
    const dropzoneA = document.getElementById('dropzoneA');
    const dropzoneB = document.getElementById('dropzoneB');
    const inputA = document.getElementById('inputA');
    const inputB = document.getElementById('inputB');
    const labelA = document.getElementById('labelA');
    const labelB = document.getElementById('labelB');
    const dualContainer = document.getElementById('dualDropzoneContainer');
    const workspace = document.getElementById('compareWorkspace');
    const prevPageBtn = document.getElementById('prevPageBtn');
    const nextPageBtn = document.getElementById('nextPageBtn');
    const curPageNum = document.getElementById('curPageNum');
    const totalPageNum = document.getElementById('totalPageNum');
    const diffSummaryBadge = document.getElementById('diffSummaryBadge');
    const containerA = document.getElementById('containerA');
    const containerDiff = document.getElementById('containerDiff');
    const containerB = document.getElementById('containerB');
    const resetBtn = document.getElementById('resetFilesBtn');
    const downloadDiffImgBtn = document.getElementById('downloadDiffImgBtn');

    const btnSelectA = document.getElementById('btnSelectA');
    const btnSelectB = document.getElementById('btnSelectB');

    if (btnSelectA) btnSelectA.addEventListener('click', (e) => { e.stopPropagation(); inputA.click(); });
    if (btnSelectB) btnSelectB.addEventListener('click', (e) => { e.stopPropagation(); inputB.click(); });
    dropzoneA.addEventListener('click', () => inputA.click());
    dropzoneB.addEventListener('click', () => inputB.click());

    inputA.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            fileA = e.target.files[0];
            labelA.textContent = fileA.name;
            checkBothFilesReady();
        }
    });

    inputB.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            fileB = e.target.files[0];
            labelB.textContent = fileB.name;
            checkBothFilesReady();
        }
    });

    // Drag-drop A
    dropzoneA.addEventListener('dragover', (e) => { e.preventDefault(); dropzoneA.classList.add('dragover'); });
    dropzoneA.addEventListener('dragleave', () => { dropzoneA.classList.remove('dragover'); });
    dropzoneA.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzoneA.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            fileA = e.dataTransfer.files[0];
            labelA.textContent = fileA.name;
            checkBothFilesReady();
        }
    });

    // Drag-drop B
    dropzoneB.addEventListener('dragover', (e) => { e.preventDefault(); dropzoneB.classList.add('dragover'); });
    dropzoneB.addEventListener('dragleave', () => { dropzoneB.classList.remove('dragover'); });
    dropzoneB.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzoneB.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            fileB = e.dataTransfer.files[0];
            labelB.textContent = fileB.name;
            checkBothFilesReady();
        }
    });

    resetBtn.addEventListener('click', () => {
        fileA = null; fileB = null;
        pdfDocA = null; pdfDocB = null;
        inputA.value = ''; inputB.value = '';
        labelA.textContent = 'Drop the first version here';
        labelB.textContent = 'Drop the new version here';
        dualContainer.style.display = 'grid';
        workspace.style.display = 'none';
        containerA.innerHTML = '';
        containerDiff.innerHTML = '';
        containerB.innerHTML = '';
    });

    async function checkBothFilesReady() {
        if (fileA && fileB) {
            dualContainer.style.display = 'none';
            workspace.style.display = 'block';
            diffSummaryBadge.textContent = 'Comparing...';

            try {
                pdfDocA = await CompareEngine.loadPdfDocument(fileA);
                pdfDocB = await CompareEngine.loadPdfDocument(fileB);
                maxPages = Math.max(pdfDocA.numPages, pdfDocB.numPages);
                currentPage = 1;
                totalPageNum.textContent = maxPages;
                await renderCurrentComparison();
            } catch (err) {
                console.error('Diff error:', err);
                showToast('error', 'Error opening the PDFs: ' + err.message);
            }
        }
    }

    async function renderCurrentComparison() {
        curPageNum.textContent = currentPage;
        prevPageBtn.disabled = currentPage <= 1;
        nextPageBtn.disabled = currentPage >= maxPages;

        containerA.innerHTML = '<p class="viewer-note">Opening...</p>';
        containerDiff.innerHTML = '<p class="viewer-note">Comparing...</p>';
        containerB.innerHTML = '<p class="viewer-note">Opening...</p>';

        const canvasA = currentPage <= pdfDocA.numPages 
            ? await CompareEngine.renderPageToCanvas(pdfDocA, currentPage, 1.2)
            : createEmptyCanvas();

        const canvasB = currentPage <= pdfDocB.numPages
            ? await CompareEngine.renderPageToCanvas(pdfDocB, currentPage, 1.2)
            : createEmptyCanvas();

        // Perform visual diff
        const result = CompareEngine.diffCanvases(canvasA, canvasB, 25);
        lastDiffCanvas = result.diffCanvas;

        // Apply responsive styling
        [canvasA, result.diffCanvas, canvasB].forEach(c => {
            c.style.maxWidth = '100%';
            c.style.height = 'auto';
        });

        containerA.innerHTML = '';
        containerA.appendChild(canvasA);

        containerDiff.innerHTML = '';
        containerDiff.appendChild(result.diffCanvas);

        containerB.innerHTML = '';
        containerB.appendChild(canvasB);

        diffSummaryBadge.textContent = `${result.diffPercentage}% changed`;

        if (typeof window.incrementFileCount === 'function') {
            window.incrementFileCount();
        }
    }

    function createEmptyCanvas() {
        const c = document.createElement('canvas');
        c.width = 400; c.height = 550;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#f3f3f3';
        ctx.fillRect(0, 0, 400, 550);
        ctx.fillStyle = '#888';
        ctx.font = '14px sans-serif';
        ctx.fillText('(Page not in document)', 120, 275);
        return c;
    }

    prevPageBtn.addEventListener('click', async () => {
        if (currentPage > 1) {
            currentPage--;
            await renderCurrentComparison();
        }
    });

    nextPageBtn.addEventListener('click', async () => {
        if (currentPage < maxPages) {
            currentPage++;
            await renderCurrentComparison();
        }
    });

    downloadDiffImgBtn.addEventListener('click', () => {
        if (!lastDiffCanvas) return;
        lastDiffCanvas.toBlob((blob) => {
            saveAs(blob, `diff-page-${currentPage}.png`);
        });
    });
}

if (typeof window !== 'undefined') {
    window.renderCompareTool = renderCompareTool;
}

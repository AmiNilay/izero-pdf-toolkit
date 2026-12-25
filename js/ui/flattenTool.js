/**
 * iZeroPDF - Form & Annotation Flattening Tool UI Controller
 */

function renderFlattenTool() {
    const container = document.getElementById('toolContent');
    const pageHome = document.getElementById('page-home') || document.getElementById('home');
    if (pageHome) pageHome.style.display = 'none';
    if (!container) return;
    container.style.display = 'block';
    container.style.visibility = 'visible';
    container.style.opacity = '1';

    const MAX_ROWS = 500;
    let currentFile = null;
    let flattenedPdfBytes = null;
    let fileVersion = 0; // Goes up with every file, so late results of an earlier one are ignored

    container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="flattenDropzone">
                    <input type="file" id="flattenFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">For filled-in forms, stamps, comments and drawn marks.</p>
                </div>

                <div id="flattenFileInfo" class="file-info" style="display: none;">
                    <div class="file-text"><strong id="pdfFileName"></strong><span id="formAuditSummary"></span></div>
                    <button type="button" class="remove-file-btn" id="changeFileBtn" aria-label="Remove this file" title="Remove this file"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                </div>

                <div id="flattenPanel" class="desk-part" style="display: none;">
                    <div id="fieldsContainer">
                        <h3>What will be flattened</h3>
                        <div id="fieldsTableWrapper" class="table-wrap" tabindex="0" role="region" aria-label="Form fields and annotations">
                            <table>
                                <thead>
                                    <tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Value</th></tr>
                                </thead>
                                <tbody id="fieldsTableBody"></tbody>
                            </table>
                        </div>
                    </div>
                    <ul id="flattenNotes" class="issue-list" style="display: none;"></ul>
                </div>

                <div class="settings-group">
                    <ul class="ticks">
                        <li><span class="material-symbols-outlined" aria-hidden="true">check</span><span>Text, ticks, signatures and marks become part of the page</span></li>
                        <li><span class="material-symbols-outlined" aria-hidden="true">check</span><span>Nobody can edit or clear them afterwards</span></li>
                        <li><span class="material-symbols-outlined" aria-hidden="true">check</span><span>Links keep working</span></li>
                    </ul>
                </div>

                <button type="button" class="btn btn-primary" id="executeFlattenBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">lock</span> Flatten PDF</button>

                <div id="flattenResultPanel" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your flattened PDF is ready</strong>
                            <p id="flattenResultInfo"></p>
                            <ul id="flattenResultNotes" class="issue-list" style="display: none;"></ul>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadFlattenedBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download flattened PDF</button>
                    </div>
                </div>
            </div>
        `;

    // Elements
    const dropzone = document.getElementById('flattenDropzone');
    const fileInput = document.getElementById('flattenFileInput');
    const fileInfo = document.getElementById('flattenFileInfo');
    const panel = document.getElementById('flattenPanel');
    const changeFileBtn = document.getElementById('changeFileBtn');
    const auditSummary = document.getElementById('formAuditSummary');
    const fieldsTableBody = document.getElementById('fieldsTableBody');
    const notesList = document.getElementById('flattenNotes');
    const executeBtn = document.getElementById('executeFlattenBtn');
    const resultPanel = document.getElementById('flattenResultPanel');
    const resultInfo = document.getElementById('flattenResultInfo');
    const resultNotes = document.getElementById('flattenResultNotes');
    const downloadBtn = document.getElementById('downloadFlattenedBtn');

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

    changeFileBtn.addEventListener('click', resetFile);

    function clearResult() {
        flattenedPdfBytes = null;
        resultPanel.style.display = 'none';
    }

    function resetFile() {
        fileVersion++;
        currentFile = null;
        clearResult();
        panel.style.display = 'none';
        fileInfo.style.display = 'none';
        executeBtn.disabled = true;
    }

    function showNotes(list, notes) {
        list.innerHTML = notes.map(note => `<li>${FileHelpers.escapeHtml(note)}</li>`).join('');
        list.style.display = notes.length ? 'block' : 'none';
    }

    function setBusy(isBusy) {
        executeBtn.disabled = isBusy;
        executeBtn.innerHTML = isBusy
            ? '<span class="material-symbols-outlined" aria-hidden="true">hourglass_empty</span> Flattening...'
            : '<span class="material-symbols-outlined" aria-hidden="true">lock</span> Flatten PDF';
    }

    function countItems(fieldCount, annotationCount) {
        const fields = `${fieldCount} form field${fieldCount === 1 ? '' : 's'}`;
        const annotations = `${annotationCount} annotation${annotationCount === 1 ? '' : 's'}`;
        if (!annotationCount) return fields;
        return fieldCount ? `${fields} and ${annotations}` : annotations;
    }

    async function handleFileSelect(file) {
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            showToast('error', 'Please choose a PDF file.');
            return;
        }

        const version = ++fileVersion;
        currentFile = file;
        clearResult();
        setBusy(false);
        executeBtn.disabled = true; // Until the file has been read
        document.getElementById('pdfFileName').textContent = file.name;
        fileInfo.style.display = 'flex';
        panel.style.display = 'block';
        auditSummary.textContent = 'Looking for form fields...';
        fieldsTableBody.innerHTML = '';
        showNotes(notesList, []);

        try {
            const audit = await FlattenEngine.inspectPdfForms(file);
            if (version !== fileVersion || !panel.isConnected) return;
            showAudit(audit);
            executeBtn.disabled = false;
        } catch (e) {
            if (version !== fileVersion || !panel.isConnected) return;
            console.error('Audit failed:', e);
            resetFile();
            showToast('error', 'Could not open this PDF: ' + e.message);
        }
    }

    function showAudit(audit) {
        const rows = audit.fields.concat(audit.annotations.map(a => ({
            name: `Page ${a.page}`,
            type: a.type,
            value: a.value
        })));

        auditSummary.textContent = rows.length
            ? `Found ${countItems(audit.fieldCount, audit.annotations.length)} on ${audit.pageCount} page${audit.pageCount === 1 ? '' : 's'}.`
            : `${audit.pageCount} page${audit.pageCount === 1 ? '' : 's'}. No form fields or annotations found.`;

        fieldsTableBody.innerHTML = rows.slice(0, MAX_ROWS).map(f => `
            <tr>
                <td>${FileHelpers.escapeHtml(f.name)}</td>
                <td>${FileHelpers.escapeHtml(f.type)}</td>
                <td>${FileHelpers.escapeHtml(f.value || '—')}</td>
            </tr>
        `).join('');
        if (rows.length === 0 || rows.length > MAX_ROWS) {
            fieldsTableBody.innerHTML += `
                <tr>
                    <td colspan="3" class="empty-row">${rows.length ? `And ${rows.length - MAX_ROWS} more.` : 'Nothing to flatten in this document.'}</td>
                </tr>
            `;
        }

        const notes = [];
        if (audit.signed) {
            notes.push('This PDF is digitally signed. Flattening keeps the picture of the signature, but the signature will no longer be valid.');
        }
        if (audit.popupTexts) {
            notes.push('Comments with pop-up text: ' + audit.popupTexts + '. Their marks stay on the page, but the pop-up text is not printed on it and will be removed.');
        }
        showNotes(notesList, notes);
    }

    executeBtn.addEventListener('click', async () => {
        if (!currentFile) return;

        const version = fileVersion;
        clearResult();
        setBusy(true);

        try {
            const { bytes, report } = await FlattenEngine.flattenWithReport(currentFile);
            if (version !== fileVersion || !panel.isConnected) return;
            flattenedPdfBytes = bytes;
            resultInfo.textContent = report.fieldCount || report.annotationCount
                ? `Drawn into the page: ${countItems(report.fieldCount, report.annotationCount)}.`
                : 'No visible form fields or annotations had to be drawn into the page.';
            showNotes(resultNotes, FlattenEngine.describeWarnings(report));
            resultPanel.style.display = 'block';
            if (typeof window.incrementFileCount === 'function') {
                window.incrementFileCount();
            }
        } catch (err) {
            if (version !== fileVersion || !panel.isConnected) return;
            console.error('Flatten error:', err);
            showToast('error', 'Could not flatten this PDF: ' + err.message);
        } finally {
            if (version === fileVersion) setBusy(false);
        }
    });

    downloadBtn.addEventListener('click', () => {
        if (!flattenedPdfBytes) return;
        const blob = new Blob([flattenedPdfBytes], { type: 'application/pdf' });
        const originalName = currentFile ? currentFile.name.replace(/\.pdf$/i, '') : 'document';
        saveAs(blob, `${originalName}-flattened.pdf`);
    });
}

if (typeof window !== 'undefined') {
    window.renderFlattenTool = renderFlattenTool;
}

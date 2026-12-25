/**
 * iZeroPDF - Form & Annotation Flattening Tool UI Controller
 * Swiss Minimalist Design System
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
        <div class="tool-workspace">
            <div class="tool-header">
                <button class="btn btn-secondary btn-sm" id="backToHomeBtn">
                    <span class="material-symbols-outlined">arrow_back</span> Back
                </button>
                <div class="tool-title-group">
                    <span class="tool-index">05 / LEGAL & COMPLIANCE</span>
                    <h2>Flatten PDF Forms & Annotations</h2>
                    <p>Lock interactive form fields, checkboxes, and notes into permanent static vectors for visa, tax, and court submissions.</p>
                </div>
            </div>

            <div class="tool-main-grid" style="display: grid; grid-template-columns: 1fr; gap: 24px; max-width: 960px; margin: 0 auto;">
                <!-- Upload Dropzone -->
                <div class="upload-dropzone" id="flattenDropzone" style="border: 2px dashed var(--dp-color-ink); padding: 48px 24px; text-align: center; cursor: pointer; background: var(--dp-color-surface);">
                    <span class="material-symbols-outlined" style="font-size: 48px; margin-bottom: 12px; display: block;">assignment_turned_in</span>
                    <h3 style="font-size: 18px; font-weight: 700; margin-bottom: 8px;">Select PDF with Interactive Forms or Annotations</h3>
                    <p style="font-size: 14px; opacity: 0.7; margin-bottom: 16px;">100% private. Form values are locked in local browser memory without uploading.</p>
                    <div class="upload-text" style="font-size: 16px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 8px;">Drop your PDF here or click to browse</div>
                    <input type="file" id="flattenFileInput" accept=".pdf,application/pdf" style="display: none;">
                </div>

                <!-- Inspection & Action Panel -->
                <div id="flattenPanel" style="display: none; border: 2px solid var(--dp-color-ink); padding: 24px; background: var(--dp-color-ground);">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--dp-color-ink); padding-bottom: 16px; margin-bottom: 20px;">
                        <div>
                            <strong id="pdfFileName" style="font-size: 16px; display: block;">document.pdf</strong>
                            <span id="formAuditSummary" style="font-size: 13px; font-weight: 700; color: #15803d;">Inspecting document structure...</span>
                        </div>
                        <button class="btn btn-secondary btn-sm" id="changeFileBtn">Change File</button>
                    </div>

                    <!-- Fields Matrix -->
                    <div id="fieldsContainer" style="margin-bottom: 24px;">
                        <h4 style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 12px;">Detected Fields & Annotations</h4>
                        <div id="fieldsTableWrapper" style="max-height: 280px; overflow-y: auto; border: 1px solid var(--dp-color-ink);">
                            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                                <thead>
                                    <tr style="background: var(--dp-color-surface); border-bottom: 1px solid var(--dp-color-ink); text-align: left;">
                                        <th style="padding: 8px 12px; font-weight: 700;">Name</th>
                                        <th style="padding: 8px 12px; font-weight: 700;">Type</th>
                                        <th style="padding: 8px 12px; font-weight: 700;">Current Value</th>
                                    </tr>
                                </thead>
                                <tbody id="fieldsTableBody"></tbody>
                            </table>
                        </div>
                    </div>

                    <ul id="flattenNotes" style="display: none; margin: 0 0 20px; padding-left: 20px; font-size: 13px; overflow-wrap: anywhere;"></ul>

                    <!-- Action Bar -->
                    <div style="display: flex; justify-content: space-between; align-items: center; border-top: 2px solid var(--dp-color-ink); padding-top: 20px;">
                        <p style="font-size: 13px; opacity: 0.8; max-width: 500px; margin: 0;">
                            Flattening permanently draws all entered text, ticks, signatures, and annotations into the page. They cannot be edited or cleared afterwards. Links keep working.
                        </p>
                        <button class="btn btn-primary" id="executeFlattenBtn" style="min-width: 200px;">
                            <span class="material-symbols-outlined">lock</span> Flatten & Lock PDF
                        </button>
                    </div>

                    <!-- Result Panel -->
                    <div id="flattenResultPanel" style="display: none; margin-top: 24px; padding: 16px; background: var(--dp-color-surface); border: 1px solid var(--dp-color-ink); justify-content: space-between; align-items: center; gap: 16px;">
                        <div>
                            <span style="font-size: 12px; text-transform: uppercase; font-weight: 700; color: #15803d; display: block;">✔ PDF Flattened</span>
                            <span id="flattenResultInfo" style="font-size: 13px; opacity: 0.85;"></span>
                            <ul id="flattenResultNotes" style="display: none; margin: 8px 0 0; padding-left: 20px; font-size: 13px; overflow-wrap: anywhere;"></ul>
                        </div>
                        <button class="btn btn-primary" id="downloadFlattenedBtn">
                            <span class="material-symbols-outlined">download</span> Download Flattened PDF
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Elements
    const backBtn = document.getElementById('backToHomeBtn');
    const dropzone = document.getElementById('flattenDropzone');
    const fileInput = document.getElementById('flattenFileInput');
    const browseBtn = document.getElementById('browseBtn');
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

    // Navigation
    backBtn.addEventListener('click', () => {
        if (typeof Router !== 'undefined') Router.navigate('home');
    });

    if (browseBtn) browseBtn.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('click', () => fileInput.click());

    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.style.background = '#e5e5e5';
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.style.background = 'var(--dp-color-surface)';
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.style.background = 'var(--dp-color-surface)';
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
        dropzone.style.display = 'block';
    }

    function showNotes(list, notes) {
        list.innerHTML = notes.map(note => `<li>${FileHelpers.escapeHtml(note)}</li>`).join('');
        list.style.display = notes.length ? 'block' : 'none';
    }

    function setBusy(isBusy) {
        executeBtn.disabled = isBusy;
        executeBtn.innerHTML = isBusy
            ? '<span class="material-symbols-outlined">hourglass_empty</span> Flattening...'
            : '<span class="material-symbols-outlined">lock</span> Flatten & Lock PDF';
    }

    function countItems(fieldCount, annotationCount) {
        const fields = `${fieldCount} form field${fieldCount === 1 ? '' : 's'}`;
        const annotations = `${annotationCount} annotation${annotationCount === 1 ? '' : 's'}`;
        if (!annotationCount) return fields;
        return fieldCount ? `${fields} and ${annotations}` : annotations;
    }

    async function handleFileSelect(file) {
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            alert('Please select a valid PDF document.');
            return;
        }

        const version = ++fileVersion;
        currentFile = file;
        clearResult();
        setBusy(false);
        executeBtn.disabled = true; // Until the file has been read
        document.getElementById('pdfFileName').textContent = file.name;
        dropzone.style.display = 'none';
        panel.style.display = 'block';
        auditSummary.textContent = 'Inspecting document structure...';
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
            alert('Could not open this PDF: ' + e.message);
        }
    }

    function showAudit(audit) {
        const rows = audit.fields.concat(audit.annotations.map(a => ({
            name: `Page ${a.page}`,
            type: a.type,
            value: a.value
        })));

        auditSummary.textContent = rows.length
            ? `Found ${countItems(audit.fieldCount, audit.annotations.length)} across ${audit.pageCount} page(s).`
            : `Document has ${audit.pageCount} page(s). No form fields or annotations found.`;

        fieldsTableBody.innerHTML = rows.slice(0, MAX_ROWS).map(f => `
            <tr style="border-bottom: 1px solid #e0e0e0;">
                <td style="padding: 8px 12px; font-weight: 700;">${FileHelpers.escapeHtml(f.name)}</td>
                <td style="padding: 8px 12px; opacity: 0.8;">${FileHelpers.escapeHtml(f.type)}</td>
                <td style="padding: 8px 12px; font-family: monospace;">${FileHelpers.escapeHtml(f.value || '—')}</td>
            </tr>
        `).join('');
        if (rows.length === 0 || rows.length > MAX_ROWS) {
            fieldsTableBody.innerHTML += `
                <tr>
                    <td colspan="3" style="padding: 16px; text-align: center; opacity: 0.7;">${rows.length ? `And ${rows.length - MAX_ROWS} more.` : 'Nothing to flatten in this document.'}</td>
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
            resultPanel.style.display = 'flex';
            if (typeof window.incrementFileCount === 'function') {
                window.incrementFileCount();
            }
        } catch (err) {
            if (version !== fileVersion || !panel.isConnected) return;
            console.error('Flatten error:', err);
            alert('Error flattening document: ' + err.message);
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

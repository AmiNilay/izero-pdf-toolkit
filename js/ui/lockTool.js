/**
 * Lock PDF - UI Controller with Live Preview
 */

const LockToolController = (function() {
    'use strict';

    let currentFile = null;
    let pdfDocument = null;
    let totalPages = 0;
    let processedPdfBytes = null;
    let inputVersion = 0; // Goes up when the file or settings change

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        currentFile = null;
        pdfDocument = null;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="lockUploadArea">
                    <input type="file" id="lockFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">The password is added on your device and is never sent anywhere.</p>
                </div>

                <div id="lockFileInfo" class="file-info" style="display: none;">
                    <span id="lockFileDetails"></span>
                </div>

                <div id="previewContainer" style="display: none;">
                    <h3>First pages</h3>
                    <div id="pageGrid" class="lock-page-grid"></div>
                </div>

                <div class="settings-group">
                    <div class="field">
                        <label for="passwordInput">Password to open</label>
                        <input id="passwordInput" type="password" placeholder="At least 4 characters" autocomplete="new-password">
                    </div>
                    <div class="field">
                        <label for="confirmPasswordInput">Repeat password</label>
                        <input id="confirmPasswordInput" type="password" autocomplete="new-password">
                    </div>
                    <label><input type="checkbox" id="showPassword"> Show password</label>
                    <div class="field">
                        <label for="encryptionLevel">Encryption</label>
                        <select id="encryptionLevel">
                            <option value="128">128-bit AES (Faster)</option>
                            <option value="256" selected>256-bit AES (Stronger)</option>
                        </select>
                    </div>
                    <p class="hint-text">Keep the password safe. If you forget it, nobody can recover it for you.</p>
                    <div class="field" role="group" aria-labelledby="lockAllowLabel">
                        <span class="setting-label" id="lockAllowLabel">Allow in the locked PDF</span>
                        <label><input type="checkbox" id="allowPrinting" checked> Printing</label>
                        <label><input type="checkbox" id="allowCopying"> Copying text</label>
                        <label><input type="checkbox" id="allowEditing"> Editing pages</label>
                        <label><input type="checkbox" id="allowComments"> Comments and filling in forms</label>
                        <p class="hint-text">This is a request that PDF apps follow. Only the password to open really protects the content.</p>
                    </div>
                    <div class="field">
                        <label for="ownerPasswordInput">Password to change permissions</label>
                        <input id="ownerPasswordInput" type="password" placeholder="Optional" autocomplete="new-password" aria-describedby="ownerPasswordHint">
                        <p class="hint-text" id="ownerPasswordHint">If you leave this empty, the permissions cannot be lifted later. You would have to lock the original file again, so keep it.</p>
                    </div>
                </div>

                <button type="button" class="btn btn-primary" id="lockPdfBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">lock</span> Lock PDF</button>

                <div class="progress-container" role="status">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="lockResult" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your PDF is locked</strong>
                            <p>Password to open: <b id="displayPassword"></b></p>
                            <p id="displayOwnerRow">Password to change permissions: <b id="displayOwnerPassword"></b></p>
                            <p>Encryption: <span id="displayEncryption"></span></p>
                            <p>Allowed: <span id="displayAllowed"></span></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadLockedBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download locked PDF</button>
                        <button type="button" class="btn btn-secondary" id="lockAgainBtn"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Lock another PDF</button>
                    </div>
                </div>
            </div>
        `;

        clearResult();
        attachEvents();
    }

    // A result only matches the file and settings it was made from
    function clearResult() {
        inputVersion++;
        processedPdfBytes = null;
        document.getElementById('lockResult').style.display = 'none';
    }

    function attachEvents() {
        var fileInput = document.getElementById('lockFileInput');
        var uploadArea = document.getElementById('lockUploadArea');
        var lockBtn = document.getElementById('lockPdfBtn');
        var downloadBtn = document.getElementById('downloadLockedBtn');
        var lockAgainBtn = document.getElementById('lockAgainBtn');
        var showPassword = document.getElementById('showPassword');

        if (showPassword) {
            showPassword.addEventListener('change', function() {
                var type = this.checked ? 'text' : 'password';
                document.getElementById('passwordInput').type = type;
                document.getElementById('confirmPasswordInput').type = type;
                document.getElementById('ownerPasswordInput').type = type;
            });
        }

        document.querySelectorAll('#passwordInput, #confirmPasswordInput, #ownerPasswordInput, #encryptionLevel, ' +
            PERMISSIONS.map(function(p) { return '#' + p.id; }).join(', ')).forEach(function(control) {
            control.addEventListener('input', clearResult);
            control.addEventListener('change', clearResult);
        });

        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                var file = this.files[0];
                if (file && Validators.isPDF(file)) {
                    handleFile(file);
                } else {
                    showToast('error', 'Please upload a valid PDF');
                }
            });
        }

        if (uploadArea) {
            uploadArea.addEventListener('dragover', function(e) {
                e.preventDefault();
                this.classList.add('dragover');
            });
            uploadArea.addEventListener('dragleave', function(e) {
                e.preventDefault();
                this.classList.remove('dragover');
            });
            uploadArea.addEventListener('drop', function(e) {
                e.preventDefault();
                this.classList.remove('dragover');
                var file = e.dataTransfer.files[0];
                if (file && Validators.isPDF(file)) {
                    handleFile(file);
                }
            });
        }

        if (lockBtn) lockBtn.addEventListener('click', lockPDF);
        if (downloadBtn) downloadBtn.addEventListener('click', downloadLocked);
        if (lockAgainBtn) {
            lockAgainBtn.addEventListener('click', function() {
                clearResult();
                document.getElementById('previewContainer').style.display = 'none';
                document.getElementById('pageGrid').innerHTML = '';
                document.getElementById('passwordInput').value = '';
                document.getElementById('confirmPasswordInput').value = '';
                document.getElementById('ownerPasswordInput').value = '';
                pdfDocument = null;
                currentFile = null;
            });
        }
    }

    async function handleFile(file) {
        clearResult();
        currentFile = file;
        
        try {
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            var opened = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
            if (file !== currentFile) return; // Another file was chosen, or the tool was left
            pdfDocument = opened;
            totalPages = pdfDocument.numPages;
            
            var infoDiv = document.getElementById('lockFileInfo');
            var details = document.getElementById('lockFileDetails');
            if (infoDiv && details) {
                infoDiv.style.display = 'block';
                details.textContent = file.name + ' (' + totalPages + ' pages, ' + FileHelpers.formatFileSize(file.size) + ')';
            }

            document.getElementById('lockPdfBtn').disabled = false;
            document.getElementById('previewContainer').style.display = 'block';
            
            await renderPreview();
            showToast('success', 'PDF loaded');
        } catch (error) {
            console.error('Error reading PDF:', error);
            showToast('error', 'Failed to read PDF: ' + error.message);
        }
    }

    async function renderPreview() {
        if (!pdfDocument) return;
        var grid = document.getElementById('pageGrid');
        if (!grid) return;

        var html = '';
        var maxPreview = Math.min(totalPages, 3);
        for (var i = 1; i <= maxPreview; i++) {
            html += `
                <div class="lock-page-card">
                    <div class="page-thumbnail-wrapper">
                        <canvas id="lock-canvas-${i}" class="page-canvas"></canvas>
                    </div>
                    <div class="page-number-badge">Page ${i}</div>
                </div>
            `;
        }
        if (totalPages > 3) {
            html += `<div class="lock-page-card more-pages">+${totalPages - 3} more pages</div>`;
        }
        grid.innerHTML = html;

        for (var i = 1; i <= maxPreview; i++) {
            await renderThumbnail(i);
        }
    }

    async function renderThumbnail(pageNum) {
        try {
            var page = await pdfDocument.getPage(pageNum);
            var canvas = document.getElementById('lock-canvas-' + pageNum);
            if (!canvas) return;
            
            var ctx = canvas.getContext('2d');
            var viewport = page.getViewport({ scale: 0.4 });
            
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            
            await page.render({
                canvasContext: ctx,
                viewport: viewport
            }).promise;
            
            page.cleanup();
        } catch (e) {
            console.error('Error rendering thumbnail for page ' + pageNum, e);
        }
    }

    // Both ciphers need a PDF 1.7 file. pdf-lib-with-encrypt has no cipher option:
    // it derives the cipher from the header version, and only the "1.7ext3" version
    // string (Adobe extension level 3) selects AES-256.
    const CIPHERS = {
        128: { label: 'AES 128-bit', minor: 7, V: 4, R: 4, CFM: '/AESV2', keyBytes: 16,
            maxLength: 32, allowed: /^[\x20-\x7e\u00a1-\u00ff]*$/ },
        256: { label: 'AES 256-bit', minor: '7ext3', V: 5, R: 5, CFM: '/AESV3', keyBytes: 32,
            maxLength: 127, allowed: /^[\x20-\x7e]*$/ }
    };

    // The switches: what each one sets in pdf-lib-with-encrypt, and the bits that must then be in /P
    const PERMISSIONS = [
        { id: 'allowPrinting', label: 'printing', bits: 0x804, options: { printing: 'highResolution' } },
        { id: 'allowCopying', label: 'copying text', bits: 0x10, options: { copying: true } },
        { id: 'allowEditing', label: 'editing pages', bits: 0x408, options: { modifying: true, documentAssembly: true } },
        { id: 'allowComments', label: 'comments and filling in forms', bits: 0x120, options: { annotating: true, fillingForms: true } }
    ];
    // Reserved bits, and reading by screen readers, which must always be allowed
    const PERMISSION_BASE = 0xfffff2c0 | 0; // /P is a signed number

    // Readers silently ignore anything past maxLength, and disagree on how to encode
    // characters outside `allowed`, so refuse both rather than save a file that is
    // weaker than it looks or that the user cannot open again.
    function getPasswordProblem(password, level, name) {
        var cipher = CIPHERS[level];
        if (password.length < 4) {
            return name + ' must be at least 4 characters';
        }
        if (!cipher.allowed.test(password)) {
            return name + ' would not work in some PDF readers with ' + cipher.label +
                '. Use only unaccented English letters, numbers and symbols.';
        }
        if (password.length > cipher.maxLength) {
            return name + ' can have at most ' + cipher.maxLength + ' characters with ' + cipher.label;
        }
        return null;
    }

    // 128 random bits as 32 characters, the most that AES 128-bit takes
    function randomPassword() {
        return Array.from(crypto.getRandomValues(new Uint8Array(16)), function(byte) {
            return byte.toString(16).padStart(2, '0');
        }).join('');
    }

    async function encryptPdf(pdf, password, ownerPassword, level, allowed) {
        var { PDFDict, PDFHeader, PDFName } = window.PDFLib;
        var context = pdf.context;

        context.header = PDFHeader.forVersion(1, CIPHERS[level].minor);
        await pdf.encrypt({
            userPassword: password,
            ownerPassword: ownerPassword,
            permissions: Object.assign.apply(null, [{ contentAccessibility: true }].concat(
                allowed.map(function(p) { return p.options; })))
        });

        // "1.7ext3" is not a valid file header; declare the extension in the catalog
        context.header = PDFHeader.forVersion(1, 7);
        pdf.catalog.delete(PDFName.of('Version'));
        if (level === 256) {
            var extensions = pdf.catalog.lookup(PDFName.of('Extensions'));
            if (!(extensions instanceof PDFDict)) {
                extensions = context.obj({});
                pdf.catalog.set(PDFName.of('Extensions'), extensions);
            }
            extensions.set(PDFName.of('ADBE'), context.obj({ BaseVersion: '1.7', ExtensionLevel: 3 }));
        }

        return pdf.save();
    }

    // Throws unless the saved file uses the chosen cipher and permissions, and needs one of the passwords
    async function verifyLocked(bytes, password, ownerPassword, level, allowed) {
        var { PDFDocument, PDFName } = window.PDFLib;
        var expected = CIPHERS[level];
        var saved = await PDFDocument.load(bytes, { ignoreEncryption: true });
        var dict = saved.context.lookup(saved.context.trailerInfo.Encrypt);
        var read = function(source, key) {
            return source ? saved.context.lookup(source.get(PDFName.of(key))) : undefined;
        };
        var filter = read(read(dict, 'CF'), 'StdCF');

        var matches = String(read(dict, 'V')) === String(expected.V) &&
            String(read(dict, 'R')) === String(expected.R) &&
            String(read(dict, 'StmF')) === '/StdCF' &&
            String(read(dict, 'StrF')) === '/StdCF' &&
            String(read(filter, 'CFM')) === expected.CFM &&
            String(read(filter, 'Length')) === String(expected.keyBytes);
        if (!matches) {
            throw new Error('the saved file does not use ' + expected.label + ', so it was discarded');
        }

        var flags = allowed.reduce(function(sum, p) { return sum | p.bits; }, PERMISSION_BASE);
        if (String(read(dict, 'P')) !== String(flags)) {
            throw new Error('the saved file does not have the chosen permissions, so it was discarded');
        }

        // PDF.js takes ownership of the buffer it is given, so pass copies
        var opensWithout = await pdfjsLib.getDocument({ data: bytes.slice() }).promise.then(function(doc) {
            doc.destroy();
            return true;
        }, function() {
            return false;
        });
        if (opensWithout) {
            throw new Error('the saved file opens without a password, so it was discarded');
        }
        for (var accepted of [password, ownerPassword]) {
            var opened = await pdfjsLib.getDocument({ data: bytes.slice(), password: accepted }).promise;
            opened.destroy();
        }
    }

    async function lockPDF() {
        if (!currentFile) {
            showToast('warning', 'Please upload a PDF first');
            return;
        }

        var password = document.getElementById('passwordInput').value;
        var confirm = document.getElementById('confirmPasswordInput').value;

        if (!password) {
            showToast('warning', 'Please enter a password');
            return;
        }

        if (password !== confirm) {
            showToast('error', 'Passwords do not match');
            return;
        }

        var encryptionLevel = parseInt(document.getElementById('encryptionLevel').value);
        var chosenOwner = document.getElementById('ownerPasswordInput').value;
        var passwordProblem = getPasswordProblem(password, encryptionLevel, 'The password to open');
        if (!passwordProblem && chosenOwner) {
            passwordProblem = chosenOwner === password
                ? 'The password to change permissions must differ from the password to open'
                : getPasswordProblem(chosenOwner, encryptionLevel, 'The password to change permissions');
        }
        if (passwordProblem) {
            showToast('error', passwordProblem);
            return;
        }

        // Never leave an earlier result downloadable if this run fails
        clearResult();
        var version = inputVersion;
        var result = document.getElementById('lockResult');
        var allowed = PERMISSIONS.filter(function(p) { return document.getElementById(p.id).checked; });
        // Without a password of its own, anyone who can open the file could also lift the permissions
        var ownerPassword = chosenOwner || randomPassword();

        var lockBtn = document.getElementById('lockPdfBtn');
        lockBtn.disabled = true;
        lockBtn.textContent = 'Encrypting...';

        try {
            // This now uses the forked pdf-lib-with-encrypt library
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(currentFile);
            var pdf = await PdfLoader.load(arrayBuffer);
            
            var lockedBytes = await encryptPdf(pdf, password, ownerPassword, encryptionLevel, allowed);
            await verifyLocked(lockedBytes, password, ownerPassword, encryptionLevel, allowed);
            if (!result.isConnected) return;
            if (version !== inputVersion) {
                showToast('warning', 'The file or options changed. Please lock the PDF again.');
                return;
            }
            processedPdfBytes = lockedBytes;

            result.style.display = 'block';
            document.getElementById('displayPassword').textContent = password;
            document.getElementById('displayOwnerRow').style.display = chosenOwner ? '' : 'none';
            document.getElementById('displayOwnerPassword').textContent = chosenOwner;
            document.getElementById('displayEncryption').textContent = CIPHERS[encryptionLevel].label;
            document.getElementById('displayAllowed').textContent =
                allowed.map(function(p) { return p.label; }).join(', ') || 'only reading';

            showToast('success', 'PDF locked successfully!');

        } catch (error) {
            console.error('Lock error:', error);
            showToast('error', 'Encryption failed: ' + error.message);
        } finally {
            lockBtn.disabled = false;
            lockBtn.textContent = 'Lock PDF';
        }
    }

    function downloadLocked() {
        if (!processedPdfBytes) {
            showToast('warning', 'Please lock a PDF first');
            return;
        }

        var blob = new Blob([processedPdfBytes], { type: 'application/pdf' });
        var filename = FileHelpers.getFileNameWithoutExtension(currentFile.name) + '_locked.pdf';
        DownloadHelpers.downloadBlob(blob, filename);
        showToast('success', 'Locked PDF downloaded');
    }

    return { render: render };
})();

window.LockToolController = LockToolController;
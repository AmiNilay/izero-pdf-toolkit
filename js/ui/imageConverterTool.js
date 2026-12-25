/**
 * Image Converter - UI Controller
 */

const ImageConverterToolController = (function() {
    'use strict';

    let currentFiles = [];
    let convertedResults = [];
    let loadId = 0;

    const FORMAT_HINTS = {
        jpg: 'JPG has no transparency: transparent areas become white.',
        bmp: 'BMP is saved without transparency: transparent areas become white.',
        ico: 'ICO holds square icons from 16 px up to the image size, 256 px at most.'
    };

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="tool-header">
                    <h2>🔄 Convert Images</h2>
                    <p>Convert images between formats (JPG, PNG, WebP, BMP and ICO)</p>
                </div>

                <div class="upload-area" id="converterUploadArea">
                    <input type="file" style="display: none;" id="converterFileInput" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/svg+xml,image/avif,image/x-icon,.ico" multiple>
                    <div class="upload-icon material-symbols-outlined">upload_file</div>
                    <div class="upload-text">Drop your images here or click to browse</div>
                    <div class="upload-hint">Opens JPG, PNG, WebP, GIF (first frame), BMP, SVG, AVIF and ICO</div>
                </div>

                <div id="converterFileList" class="file-list" style="display: none;"></div>

                <div class="settings-group">
                    <label>
                        <span class="material-symbols-outlined">image</span>
                        Convert to:
                        <select id="targetFormat">
                            <option value="jpg">JPG (JPEG)</option>
                            <option value="png">PNG</option>
                            <option value="webp">WebP</option>
                            <option value="bmp">BMP</option>
                            <option value="ico">ICO</option>
                        </select>
                    </label>
                    <label>
                        <span class="material-symbols-outlined">high_quality</span>
                        Quality:
                        <input type="range" id="converterQuality" min="10" max="100" value="92">
                        <span id="converterQualityLabel">92%</span>
                        <span class="hint-text">(JPG and WebP only)</span>
                    </label>
                </div>

                <div class="settings-group">
                    <label>
                        <span class="material-symbols-outlined">fit_screen</span>
                        Max Width:
                        <input type="number" id="converterMaxWidth" value="0" min="0" max="10000" style="width:80px;">
                        <span class="hint-text">(0 = keep original)</span>
                    </label>
                    <label>
                        <span class="material-symbols-outlined">fit_screen</span>
                        Max Height:
                        <input type="number" id="converterMaxHeight" value="0" min="0" max="10000" style="width:80px;">
                        <span class="hint-text">(0 = keep original)</span>
                    </label>
                </div>

                <p class="hint-text" id="converterFormatHint"></p>

                <button class="btn btn-primary" id="converterConvertBtn" disabled>
                    <span class="material-symbols-outlined">swap_horiz</span> Convert Images
                </button>

                <div class="progress-container">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="converterResult" class="result-section" style="display: none;">
                    <div class="result-card success">
                        <span class="material-symbols-outlined">check_circle</span>
                        <div>
                            <strong>Conversion Complete!</strong>
                            <p id="converterInfo"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button class="btn btn-success" id="converterDownloadAll">
                            <span class="material-symbols-outlined">download</span> Download All
                        </button>
                        <button class="btn btn-secondary" id="converterDownloadZip">
                            <span class="material-symbols-outlined">folder_zip</span> Download as ZIP
                        </button>
                    </div>
                </div>

                <div id="converterPreview" class="preview-area" style="display: none;"></div>
            </div>
        `;

        attachEvents();
    }

    function attachEvents() {
        var fileInput = document.getElementById('converterFileInput');
        var uploadArea = document.getElementById('converterUploadArea');
        var convertBtn = document.getElementById('converterConvertBtn');
        var qualityRange = document.getElementById('converterQuality');
        var qualityLabel = document.getElementById('converterQualityLabel');

        if (qualityRange && qualityLabel) {
            qualityRange.addEventListener('input', function() {
                qualityLabel.textContent = this.value + '%';
            });
        }

        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                var files = Array.from(this.files);
                this.value = '';
                if (files.length > 0) {
                    handleFiles(files);
                }
            });
        }

        var targetSelect = document.getElementById('targetFormat');
        if (targetSelect) {
            var updateHint = function() {
                document.getElementById('converterFormatHint').textContent = FORMAT_HINTS[targetSelect.value] || '';
            };
            targetSelect.addEventListener('change', updateHint);
            updateHint();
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
                var files = Array.from(e.dataTransfer.files);
                if (files.length > 0) {
                    handleFiles(files);
                }
            });
        }

        if (convertBtn) {
            convertBtn.addEventListener('click', convertFiles);
        }

        var downloadAllBtn = document.getElementById('converterDownloadAll');
        var downloadZipBtn = document.getElementById('converterDownloadZip');

        if (downloadAllBtn) {
            downloadAllBtn.addEventListener('click', downloadAll);
        }

        if (downloadZipBtn) {
            downloadZipBtn.addEventListener('click', downloadZip);
        }
    }

    async function handleFiles(files) {
        // Check if ImageConverter exists
        if (typeof ImageConverter === 'undefined') {
            showToast('error', 'Image Converter engine not loaded');
            return;
        }

        // What opens differs per browser (HEIC and TIFF only do in Safari), so try each file
        var id = ++loadId;
        var images = [];
        var rejected = [];
        for (var i = 0; i < files.length; i++) {
            try {
                await ImageConverter.openImage(files[i]);
                images.push(files[i]);
            } catch (error) {
                rejected.push(files[i].name);
            }
        }
        if (id !== loadId || !document.getElementById('converterFileList')) return;

        if (rejected.length > 0) {
            showToast('error', 'This browser cannot open: ' + rejected.join(', ') +
                '. Use JPG, PNG, WebP, GIF, BMP, SVG, AVIF or ICO images.');
        }
        if (images.length === 0) return;

        clearResults();
        currentFiles = images;
        updateFileList();

        var convertBtn = document.getElementById('converterConvertBtn');
        if (convertBtn) convertBtn.disabled = false;

        showToast('success', 'Loaded ' + images.length + ' images');
    }

    function clearResults() {
        convertedResults = [];
        document.getElementById('converterResult').style.display = 'none';
        document.getElementById('converterPreview').style.display = 'none';
    }

    function updateFileList() {
        var list = document.getElementById('converterFileList');
        if (!list) return;

        if (currentFiles.length === 0) {
            list.style.display = 'none';
            list.innerHTML = '';
            return;
        }

        list.style.display = 'block';
        var html = '';
        
        for (var i = 0; i < currentFiles.length; i++) {
            var file = currentFiles[i];
            var format = file.type || 'unknown';
            var formatLabel = FileHelpers.escapeHtml(FileHelpers.getFileExtension(file.name).toUpperCase());
            
            if (typeof ImageConverter !== 'undefined' && ImageConverter.SUPPORTED_FORMATS) {
                var supported = ImageConverter.SUPPORTED_FORMATS[format];
                if (supported) {
                    formatLabel = supported.label || format;
                }
            }
            
            html += `
                <div class="file-item">
                    <span class="material-symbols-outlined">image</span>
                    <span class="file-name">${FileHelpers.escapeHtml(file.name)}</span>
                    <span class="file-size">${FileHelpers.formatFileSize(file.size)}</span>
                    <span class="file-format">${formatLabel}</span>
                    <button class="remove-file-btn" data-index="${i}">
                        <span class="material-symbols-outlined">close</span>
                    </button>
                </div>
            `;
        }
        
        list.innerHTML = html;

        list.querySelectorAll('.remove-file-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var index = parseInt(this.dataset.index);
                currentFiles.splice(index, 1);
                updateFileList();
                if (currentFiles.length === 0) {
                    document.getElementById('converterConvertBtn').disabled = true;
                    document.getElementById('converterResult').style.display = 'none';
                }
            });
        });
    }

    async function convertFiles() {
        if (currentFiles.length === 0) {
            showToast('warning', 'Please add images first');
            return;
        }

        if (typeof ImageConverter === 'undefined') {
            showToast('error', 'Image Converter engine not loaded');
            return;
        }

        var convertBtn = document.getElementById('converterConvertBtn');
        convertBtn.disabled = true;
        convertBtn.textContent = 'Converting...';
        clearResults();

        try {
            var targetFormat = document.getElementById('targetFormat').value;
            var quality = parseInt(document.getElementById('converterQuality').value) / 100;
            var maxWidth = parseInt(document.getElementById('converterMaxWidth').value) || null;
            var maxHeight = parseInt(document.getElementById('converterMaxHeight').value) || null;

            convertedResults = await ImageConverter.batchConvert(currentFiles, targetFormat, {
                quality: quality,
                maxWidth: maxWidth,
                maxHeight: maxHeight
            });

            var converted = convertedResults.filter(function(r) { return r.blob; });
            var skipped = convertedResults.filter(function(r) { return r.sameFormat; });
            var failed = convertedResults.filter(function(r) { return r.error; });
            var failedText = failed.map(function(r) { return r.name + ': ' + r.error; }).join('; ');

            if (converted.length === 0) {
                if (failed.length > 0) {
                    showToast('error', 'Conversion failed: ' + failedText);
                } else {
                    showToast('info', 'All files are already in ' + targetFormat.toUpperCase() + ' format');
                }
                return;
            }

            var resultDiv = document.getElementById('converterResult');
            if (resultDiv) {
                resultDiv.style.display = 'block';
            }

            var infoSpan = document.getElementById('converterInfo');
            if (infoSpan) {
                var msg = converted.length + ' files converted';
                if (skipped.length > 0) {
                    msg += ', ' + skipped.length + ' files skipped (already in target format)';
                }
                if (failed.length > 0) {
                    msg += ', ' + failed.length + ' files failed';
                }
                infoSpan.textContent = msg;
            }

            showPreview(converted);
            if (failed.length > 0) {
                showToast('warning', failedText);
            } else {
                showToast('success', 'Conversion complete!');
            }

        } catch (error) {
            console.error('Conversion error:', error);
            showToast('error', 'Conversion failed: ' + error.message);
        } finally {
            convertBtn.disabled = currentFiles.length === 0;
            convertBtn.innerHTML = '<span class="material-symbols-outlined">swap_horiz</span> Convert Images';
        }
    }

    function showPreview(results) {
        var preview = document.getElementById('converterPreview');
        if (!preview) return;

        var html = '<div class="preview-grid">';
        var count = 0;
        
        for (var i = 0; i < results.length; i++) {
            var result = results[i];
            if (count >= 12) break;
            
            var dataURL = result.canvas.toDataURL('image/png');
            html += `
                <div class="preview-item">
                    <img src="${dataURL}" alt="Converted ${i + 1}">
                    <span class="page-number">${result.format.toUpperCase()}</span>
                </div>
            `;
            count++;
        }
        
        if (results.length > 12) {
            html += '<div class="preview-item more-item">+' + (results.length - 12) + ' more</div>';
        }
        
        html += '</div>';
        preview.innerHTML = html;
        preview.style.display = 'block';
    }

    function getDownloads() {
        return convertedResults.filter(function(r) { return r.blob; });
    }

    async function downloadAll() {
        var downloads = getDownloads();
        if (downloads.length === 0) {
            showToast('warning', 'No files to download');
            return;
        }

        // Spaced out, because browsers drop downloads that start all at once
        await DownloadHelpers.downloadMultiple(downloads.map(function(r) {
            return { blob: r.blob, filename: r.file.name };
        }), 200);

        showToast('success', 'Downloaded ' + downloads.length + ' files');
    }

    async function downloadZip() {
        var files = getDownloads().map(function(r) {
            return { filename: r.file.name, data: r.blob };
        });
        if (files.length === 0) {
            showToast('warning', 'No files to download');
            return;
        }

        try {
            showToast('info', 'Creating ZIP...');

            var zip = await ZipHelpers.createZip(files);
            DownloadHelpers.downloadBlob(zip, 'converted_images.zip');
            
            showToast('success', 'ZIP file downloaded');
        } catch (error) {
            console.error('ZIP creation error:', error);
            showToast('error', 'Failed to create ZIP: ' + error.message);
        }
    }

    return {
        render: render
    };

})();

window.ImageConverterToolController = ImageConverterToolController;
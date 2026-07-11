document.addEventListener("DOMContentLoaded", () => {
    const streamList = document.getElementById("stream-list");
    const downloadList = document.getElementById("download-list");
    const globalError = document.getElementById("global-error");
    const settingsBtn = document.getElementById("settings-btn");
    const settingsPanel = document.getElementById("settings-panel");
    const toggleEnabled = document.getElementById("toggle-enabled");
    const toggleClearOnNav = document.getElementById("toggle-clear-on-nav");

    // Tabs
    const tabStreams = document.getElementById("tab-streams");
    const tabDownloads = document.getElementById("tab-downloads");
    const viewStreams = document.getElementById("streams-view");
    const viewDownloads = document.getElementById("downloads-view");
    const badgeStreams = document.getElementById("badge-streams");
    const badgeDownloads = document.getElementById("badge-downloads");
    
    let tabId = null;
    let tabTitle = "Video";
    const streamNodes = new Map(); // Absolute URL -> Container Element
    const cleanStreamNodes = new Map(); // Clean URL -> Container Element

    function showGlobalError(message) {
        globalError.textContent = message;
        globalError.style.display = "block";
    }

    function formatTime(seconds) {
        if (!seconds || isNaN(seconds)) return "";
        seconds = Math.round(seconds);
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;
        if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        return `${m}:${s.toString().padStart(2, '0')}`;
    }

    function parseISODuration(pt) {
        const match = pt.match(/P(?:([0-9.]+)Y)?(?:([0-9.]+)M)?(?:([0-9.]+)D)?(?:T(?:([0-9.]+)H)?(?:([0-9.]+)M)?(?:([0-9.]+)S)?)?/i);
        if (!match) return 0;
        const y = parseFloat(match[1] || 0);
        const m = parseFloat(match[2] || 0);
        const d = parseFloat(match[3] || 0);
        const h = parseFloat(match[4] || 0);
        const min = parseFloat(match[5] || 0);
        const s = parseFloat(match[6] || 0);
        return y * 31536000 + m * 2592000 + d * 86400 + h * 3600 + min * 60 + s;
    }

    function triggerAction(actionName, stream, btnElement, originalText) {
        btnElement.disabled = true;
        btnElement.textContent = "Launching...";
        
        const payloadStream = { ...stream, title: tabTitle };
        chrome.runtime.sendMessage({ action: actionName, stream: payloadStream, tabId: tabId }, (res) => {
            if (!res.success) {
                showGlobalError("Failed to launch: " + res.error + "\nDid you run install.bat and update your Extension ID?");
            }
            btnElement.disabled = false;
            btnElement.textContent = originalText;
        });
    }

    function switchTab(tabName) {
        if (tabName === "streams") {
            tabStreams.classList.add("active");
            tabDownloads.classList.remove("active");
            viewStreams.style.display = "block";
            viewDownloads.style.display = "none";
        } else {
            tabDownloads.classList.add("active");
            tabStreams.classList.remove("active");
            viewDownloads.style.display = "block";
            viewStreams.style.display = "none";
        }
    }

    tabStreams.addEventListener("click", () => switchTab("streams"));
    tabDownloads.addEventListener("click", () => switchTab("downloads"));

    function playInMpv(stream, btnElement, originalText = "Play") {
        triggerAction("playInMpv", stream, btnElement, originalText);
    }

    function downloadStream(stream, btnElement, originalText = "DL") {
        triggerAction("downloadStream", stream, btnElement, originalText);
        // Auto switch to downloads tab
        setTimeout(() => { switchTab("downloads"); }, 300);
    }

    function saveMetadata(url, metadata) {
        chrome.runtime.sendMessage({ action: "updateMetadata", tabId: tabId, url: url, metadata: metadata });
    }

    function renderStreamMetadata(stream, ui) {
        const { playBtn, dlBtn, metadataRow, variantsContainer, container } = ui;
        const meta = stream.metadata;

        metadataRow.innerHTML = "";
        variantsContainer.innerHTML = "";

        if (meta.error) {
            const errTag = document.createElement("span");
            errTag.className = "error-text";
            errTag.textContent = meta.error;
            metadataRow.appendChild(errTag);
            return;
        }

        if (meta.isMaster) {
            playBtn.textContent = "Play Master (Auto)";
            playBtn.className = "btn-play-master";
            playBtn.onclick = () => playInMpv(stream, playBtn, "Play Master (Auto)");
            
            dlBtn.textContent = "DL Master";
            dlBtn.className = "btn-download-master";
            dlBtn.onclick = () => downloadStream(stream, dlBtn, "DL Master");

            if (meta.resolutions && meta.resolutions.length > 0) {
                const qTag = document.createElement("span");
                qTag.className = "meta-tag resolution";
                qTag.textContent = meta.resolutions.join(", ");
                metadataRow.appendChild(qTag);
            }

            if (meta.isLive) {
                const durTag = document.createElement("span");
                durTag.className = "meta-tag duration";
                durTag.textContent = "🔴 LIVE";
                metadataRow.prepend(durTag);
            } else if (meta.duration > 0) {
                const durTag = document.createElement("span");
                durTag.className = "meta-tag duration";
                durTag.textContent = "⏱ " + formatTime(meta.duration);
                metadataRow.prepend(durTag);
            }

            if (meta.variants && meta.variants.length > 0) {
                variantsContainer.style.display = "block";
                meta.variants.forEach((v, idx) => {
                    if (streamNodes.has(v.absoluteUrl) && streamNodes.get(v.absoluteUrl) !== container) {
                        streamNodes.get(v.absoluteUrl).style.display = 'none';
                    } else if (cleanStreamNodes.has(v.cleanAbsUrl) && cleanStreamNodes.get(v.cleanAbsUrl) !== container) {
                        cleanStreamNodes.get(v.cleanAbsUrl).style.display = 'none';
                    }

                    const vDiv = document.createElement("div");
                    vDiv.className = "variant-item";
                    
                    const vInfo = document.createElement("div");
                    vInfo.className = "variant-info";
                    
                    if (v.resolution) {
                        const resSpan = document.createElement("span");
                        resSpan.className = "meta-tag resolution";
                        resSpan.textContent = v.resolution;
                        vInfo.appendChild(resSpan);
                    }
                    
                    const txtSpan = document.createElement("span");
                    let txt = [];
                    if (v.fps) txt.push(`${v.fps}fps`);
                    if (v.bandwidth) txt.push(`${v.bandwidth}bps`);
                    if (txt.length === 0) txt.push(`Variant ${idx + 1}`);
                    txtSpan.textContent = txt.join(" • ");
                    vInfo.appendChild(txtSpan);
                    
                    const vPlayBtn = document.createElement("button");
                    vPlayBtn.textContent = "Play";
                    vPlayBtn.className = "variant-btn";
                    vPlayBtn.onclick = () => {
                        const variantStream = { ...stream, url: v.absoluteUrl };
                        playInMpv(variantStream, vPlayBtn);
                    };
                    
                    const vDlBtn = document.createElement("button");
                    vDlBtn.textContent = "DL";
                    vDlBtn.className = "variant-btn btn-download";
                    vDlBtn.onclick = () => {
                        const variantStream = { ...stream, url: v.absoluteUrl };
                        downloadStream(variantStream, vDlBtn, "DL");
                    };
                    
                    const vActions = document.createElement("div");
                    vActions.style.display = "flex";
                    vActions.style.gap = "4px";
                    vActions.appendChild(vPlayBtn);
                    vActions.appendChild(vDlBtn);
                    
                    vDiv.appendChild(vInfo);
                    vDiv.appendChild(vActions);
                    variantsContainer.appendChild(vDiv);
                });
            }
        } else {
            if (meta.isLive) {
                const durTag = document.createElement("span");
                durTag.className = "meta-tag duration";
                durTag.textContent = "🔴 LIVE";
                metadataRow.prepend(durTag);
            } else if (meta.duration > 0) {
                const durTag = document.createElement("span");
                durTag.className = "meta-tag duration";
                durTag.textContent = "⏱ " + formatTime(meta.duration);
                metadataRow.prepend(durTag);
            }

            if (meta.resolutions && meta.resolutions.length > 0) {
                const qTag = document.createElement("span");
                qTag.className = "meta-tag resolution";
                qTag.textContent = meta.resolutions.join(", ");
                metadataRow.appendChild(qTag);
            }

            if (meta.resolution) {
                const qTag = document.createElement("span");
                qTag.className = "meta-tag resolution";
                if (meta.resolution === "Probing...") qTag.style.opacity = "0.5";
                qTag.textContent = meta.resolution;
                metadataRow.appendChild(qTag);
            }
        }
    }

    function analyzeManifest(stream, ui) {
        const { statusText } = ui;
        statusText.style.display = "inline";
        statusText.innerHTML = "<span>↻ Analyzing manifest...</span>";
        
        chrome.runtime.sendMessage({ action: "fetchManifest", stream: stream }, (res) => {
            if (!res.success) {
                statusText.className = "error-text";
                statusText.textContent = "❌ Failed to fetch manifest";
                stream.metadata = { parsed: true, error: "❌ Failed to fetch manifest" };
                saveMetadata(stream.url, stream.metadata);
                return;
            }
            
            statusText.style.display = "none";
            stream.metadata = { parsed: true };
            
            if (stream.type === "m3u8") {
                parseM3U8(res.text, stream, ui);
            } else if (stream.type === "mpd") {
                parseMPD(res.text, stream, ui);
            }
        });
    }

    function loadStreams() {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (!tabs.length) return;
            tabId = tabs[0].id;
            tabTitle = tabs[0].title || "Video";
            
            chrome.runtime.sendMessage({ action: "getStreams", tabId: tabId }, (response) => {
                const streams = response.streams;
                badgeStreams.textContent = streams ? streams.length : 0;
                
                streamList.innerHTML = "";
                globalError.style.display = "none";
                streamNodes.clear();
                cleanStreamNodes.clear();
                
                const subs = response.subs || [];
                if (subs.length > 0) {
                    badgeStreams.textContent += ` (+${subs.length} subs)`;
                }

                if (!streams || streams.length === 0) {
                    streamList.innerHTML = "<p style='color:#777; font-size:13px; text-align:center;'>No streams detected on this page.</p>";
                    return;
                }

                streams.forEach((stream) => {
                    const container = document.createElement("div");
                    container.className = "stream";
                    
                    // Register for deduplication
                    streamNodes.set(stream.url, container);
                    cleanStreamNodes.set(stream.url.split('?')[0], container);

                    // Header
                    const header = document.createElement("div");
                    header.className = "stream-header";
                    
                    const badge = document.createElement("span");
                    badge.className = `badge ${stream.type}`;
                    badge.textContent = stream.type;

                    const playBtn = document.createElement("button");
                    playBtn.textContent = "Play";
                    playBtn.onclick = () => playInMpv(stream, playBtn);

                    const dlBtn = document.createElement("button");
                    dlBtn.textContent = "DL";
                    dlBtn.className = "btn-download";
                    dlBtn.title = "Download with yt-dlp";
                    dlBtn.onclick = () => downloadStream(stream, dlBtn, "DL");

                    const copyBtn = document.createElement("button");
                    copyBtn.textContent = "📋 JSON";
                    copyBtn.className = "btn-copy";
                    copyBtn.title = "Copy Request JSON";
                    copyBtn.onclick = () => {
                        navigator.clipboard.writeText(JSON.stringify(stream, null, 2)).then(() => {
                            copyBtn.textContent = "Copied!";
                            setTimeout(() => { copyBtn.textContent = "📋 JSON"; }, 1500);
                        });
                    };

                    const actionGroup = document.createElement("div");
                    actionGroup.appendChild(playBtn);
                    actionGroup.appendChild(dlBtn);
                    actionGroup.appendChild(copyBtn);

                    header.appendChild(badge);
                    header.appendChild(actionGroup);

                    // URL
                    const urlDiv = document.createElement("div");
                    urlDiv.className = "url";
                    urlDiv.textContent = stream.url;
                    urlDiv.title = stream.url;

                    // Status & Metadata Area
                    const statusRow = document.createElement("div");
                    statusRow.className = "status-bar";
                    
                    const statusText = document.createElement("span");
                    statusText.className = "analyzing";
                    
                    const metadataRow = document.createElement("div");
                    metadataRow.className = "metadata-row";
                    
                    const variantsContainer = document.createElement("div");
                    variantsContainer.className = "variant-list";
                    variantsContainer.style.display = "none";

                    statusRow.appendChild(statusText);
                    statusRow.appendChild(metadataRow);

                    container.appendChild(header);
                    container.appendChild(urlDiv);
                    container.appendChild(statusRow);
                    container.appendChild(variantsContainer);
                    streamList.appendChild(container);

                    // Fetch Manifest Logic
                    const uiElements = { statusText, playBtn, dlBtn, metadataRow, variantsContainer, container };
                    if (stream.type === "m3u8" || stream.type === "mpd") {
                        if (stream.metadata && stream.metadata.parsed) {
                            statusText.style.display = "none";
                            renderStreamMetadata(stream, uiElements);
                        } else {
                            analyzeManifest(stream, uiElements);
                        }
                    } else {
                        statusText.style.display = "none";
                    }
                });
            });
        });
    }

    function renderDownloads(downloads) {
        // Count only active downloads for the badge
        const activeCount = downloads.filter(d => ['starting', 'downloading', 'merging'].includes(d.status)).length;
        badgeDownloads.textContent = activeCount;
        
        if (!downloads || downloads.length === 0) {
            downloadList.innerHTML = "<p style='color:#777; font-size:13px; text-align:center;'>No downloads yet.</p>";
            return;
        }

        const currentIds = downloads.map(d => d.id);
        Array.from(downloadList.children).forEach(child => {
            if (child.dataset && child.dataset.id && !currentIds.includes(child.dataset.id)) {
                child.remove();
            }
        });
        
        if (downloadList.innerHTML.includes('No downloads yet')) {
            downloadList.innerHTML = "";
        }

        downloads.forEach(dl => {
            let container = document.querySelector(`.dl-item[data-id="${dl.id}"]`);
            if (!container) {
                container = document.createElement("div");
                container.className = "dl-item";
                container.dataset.id = dl.id;
                
                const title = document.createElement("div");
                title.className = "dl-title";
                
                const pBarContainer = document.createElement("div");
                pBarContainer.className = "dl-progress-bar";
                const pFill = document.createElement("div");
                pFill.className = "dl-progress-fill";
                pBarContainer.appendChild(pFill);
                
                const infoRow = document.createElement("div");
                infoRow.className = "dl-info";
                
                const statusTxt = document.createElement("span");
                statusTxt.className = "dl-status";
                
                const actionBtn = document.createElement("button");
                actionBtn.className = "dl-btn dl-btn-danger";
                actionBtn.textContent = "Cancel";
                actionBtn.onclick = () => chrome.runtime.sendMessage({ action: "cancelDownload", downloadId: dl.id });
                
                const restartBtn = document.createElement("button");
                restartBtn.className = "dl-btn dl-btn-secondary";
                restartBtn.textContent = "Restart";
                restartBtn.style.display = "none";
                restartBtn.onclick = () => chrome.runtime.sendMessage({ action: "retryDownload", downloadId: dl.id, forceRestart: true });
                
                const safeBtn = document.createElement("button");
                safeBtn.className = "dl-btn dl-btn-warning";
                safeBtn.textContent = "Safe DL";
                safeBtn.title = "Downloads slowly sequentially to bypass fragment errors";
                safeBtn.style.display = "none";
                safeBtn.onclick = () => chrome.runtime.sendMessage({ action: "retryDownload", downloadId: dl.id, forceRestart: true, safeMode: true });
                
                const btnGroup = document.createElement("div");
                btnGroup.appendChild(actionBtn);
                btnGroup.appendChild(restartBtn);
                btnGroup.appendChild(safeBtn);
                
                infoRow.appendChild(statusTxt);
                infoRow.appendChild(btnGroup);
                
                container.appendChild(title);
                container.appendChild(pBarContainer);
                container.appendChild(infoRow);
            }

            // Efficiently update existing elements instead of recreating them to preserve click events!
            container.className = "dl-item " + (dl.status === "error" ? "error" : "");
            
            const title = container.querySelector(".dl-title");
            title.textContent = dl.title || "Video";
            title.title = dl.url;

            const pFill = container.querySelector(".dl-progress-fill");
            const statusTxt = container.querySelector(".dl-status");
            const actionBtn = container.querySelectorAll(".dl-btn")[0];
            const restartBtn = container.querySelectorAll(".dl-btn")[1];
            const safeBtn = container.querySelectorAll(".dl-btn")[2];

            if (dl.status === "completed") {
                pFill.style.width = "100%";
                pFill.style.background = "#107C10";
            } else if (dl.status === "downloading") {
                pFill.style.width = `${dl.percent}%`;
                pFill.style.background = "#107C10";
            } else if (dl.status === "error") {
                pFill.style.width = "100%";
                pFill.style.background = "#d8000c";
            }

            if (dl.status === "starting") {
                statusTxt.textContent = "⏳ Starting...";
                actionBtn.textContent = "Cancel";
                actionBtn.className = "dl-btn dl-btn-danger";
                actionBtn.onclick = () => chrome.runtime.sendMessage({ action: "cancelDownload", downloadId: dl.id });
                actionBtn.style.display = "inline-block";
                restartBtn.style.display = "none";
                safeBtn.style.display = "none";
            } else if (dl.status === "downloading") {
                statusTxt.textContent = `⬇️ ${dl.percent}% • ${dl.speed} • ETA: ${dl.eta}`;
                actionBtn.textContent = "Cancel";
                actionBtn.className = "dl-btn dl-btn-danger";
                actionBtn.onclick = () => chrome.runtime.sendMessage({ action: "cancelDownload", downloadId: dl.id });
                actionBtn.style.display = "inline-block";
                restartBtn.style.display = "none";
                safeBtn.style.display = "none";
            } else if (dl.status === "merging") {
                statusTxt.textContent = "🔄 Merging Audio/Video...";
                pFill.style.width = "100%";
                pFill.style.background = "#0078D7";
                actionBtn.style.display = "none";
                restartBtn.style.display = "none";
                safeBtn.style.display = "none";
            } else if (dl.status === "completed") {
                statusTxt.textContent = `✅ Completed • ${dl.size || ''}`;
                actionBtn.style.display = "none";
                restartBtn.style.display = "none";
                safeBtn.style.display = "none";
            } else if (dl.status === "cancelled") {
                statusTxt.textContent = `🛑 Cancelled`;
                pFill.style.background = "#888";
                actionBtn.textContent = "Resume";
                actionBtn.className = "dl-btn dl-btn-primary";
                actionBtn.onclick = () => chrome.runtime.sendMessage({ action: "retryDownload", downloadId: dl.id, forceRestart: false });
                actionBtn.style.display = "inline-block";
                restartBtn.style.display = "inline-block";
                safeBtn.style.display = "none";
            } else if (dl.status === "error") {
                statusTxt.textContent = `❌ ${dl.error || 'Failed'}`;
                statusTxt.title = dl.error || 'Failed';
                actionBtn.textContent = "Resume";
                actionBtn.className = "dl-btn dl-btn-primary";
                actionBtn.onclick = () => chrome.runtime.sendMessage({ action: "retryDownload", downloadId: dl.id, forceRestart: false });
                actionBtn.style.display = "inline-block";
                restartBtn.style.display = "inline-block";
                safeBtn.style.display = "inline-block";
            }
            
            // Appending an existing DOM node moves it to the end. 
            // By doing this in array order (newest first), the DOM perfectly matches the array (newest on top).
            downloadList.appendChild(container);
        });
    }

    function loadDownloads() {
        chrome.runtime.sendMessage({ action: "getDownloads" }, (res) => {
            if (res && res.downloads) {
                renderDownloads(res.downloads);
            }
        });
    }

    chrome.runtime.onMessage.addListener((msg) => {
        if (msg.action === "downloadsUpdated") {
            renderDownloads(msg.downloads);
        }
    });

    function parseM3U8(text, stream, ui) {
        const lines = text.split('\n');
        let isMaster = false;
        let duration = 0;
        let hasEndList = false;
        const variants = [];
        const meta = stream.metadata;
        
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith('#EXT-X-STREAM-INF:')) {
                isMaster = true;
                const resMatch = line.match(/RESOLUTION=(\d+x\d+)/);
                const bwMatch = line.match(/BANDWIDTH=(\d+)/);
                const fpsMatch = line.match(/FRAME-RATE=([\d.]+)/);
                const nameMatch = line.match(/NAME="([^"]+)"/);
                
                let j = i + 1;
                while (j < lines.length && (lines[j].trim() === '' || lines[j].startsWith('#'))) { j++; }
                
                if (j < lines.length && lines[j].trim() !== '') {
                    const uri = lines[j].trim();
                    let resolution = resMatch ? resMatch[1] : null;
                    if (!resolution) {
                        const fallbackMatch = uri.match(/\b(\d{3,4}p(?:50|60)?)\b/i) || uri.match(/\b(\d{3,4}x\d{3,4})\b/i);
                        if (fallbackMatch) {
                            resolution = fallbackMatch[1];
                        } else if (nameMatch) {
                            resolution = nameMatch[1];
                        }
                    }
                    variants.push({
                        resolution: resolution,
                        bandwidth: bwMatch ? Math.round(parseInt(bwMatch[1]) / 1000) + 'k' : null,
                        fps: fpsMatch ? fpsMatch[1] : null,
                        uri: uri
                    });
                }
            } else if (line.startsWith('#EXTINF:')) {
                const match = line.match(/#EXTINF:([\d.]+)/);
                if (match) duration += parseFloat(match[1]);
            } else if (line.startsWith('#EXT-X-ENDLIST')) {
                hasEndList = true;
            }
        }
        
        meta.isMaster = isMaster;
        
        if (isMaster) {
            meta.variants = variants.map(v => {
                const absoluteUrl = new URL(v.uri, stream.url).href;
                return { ...v, absoluteUrl, cleanAbsUrl: absoluteUrl.split('?')[0] };
            });

            const qualities = new Set();
            meta.variants.forEach(v => {
                if (v.resolution) {
                    const parts = v.resolution.split('x');
                    const h = parts.length > 1 ? parts[1] : v.resolution;
                    const match = h.match(/(\d+)/);
                    if (match) qualities.add(match[1] + "p");
                    else qualities.add(h);
                }
            });
            meta.resolutions = Array.from(qualities).sort((a, b) => parseInt(b) - parseInt(a));
            
            renderStreamMetadata(stream, ui);
            saveMetadata(stream.url, meta);

            if (meta.variants.length > 0) {
                chrome.runtime.sendMessage({ action: "fetchManifest", stream: { ...stream, url: meta.variants[0].absoluteUrl } }, (res) => {
                    if (res.success) {
                        let varDuration = 0;
                        let varHasEndList = res.text.includes('#EXT-X-ENDLIST');
                        const varLines = res.text.split('\n');
                        for (const vLine of varLines) {
                            if (vLine.startsWith('#EXTINF:')) {
                                const match = vLine.match(/#EXTINF:([\d.]+)/);
                                if (match) varDuration += parseFloat(match[1]);
                            }
                        }
                        meta.isLive = !varHasEndList && varDuration > 0;
                        meta.duration = varDuration;
                        saveMetadata(stream.url, meta);
                        renderStreamMetadata(stream, ui);
                    }
                });
            }
        } else {
            meta.isLive = !hasEndList && duration > 0;
            meta.duration = duration;

            const urlMatch = stream.url.match(/\b(\d{3,4}x\d{3,4})\b/i) || stream.url.match(/\b(\d{3,4}p(?:50|60)?)\b/i);
            if (urlMatch) {
                meta.resolution = urlMatch[1];
                renderStreamMetadata(stream, ui);
                saveMetadata(stream.url, meta);
            } else {
                meta.resolution = "Probing...";
                renderStreamMetadata(stream, ui);
                
                chrome.runtime.sendMessage({ action: "probeStream", stream: stream }, (res) => {
                    if (res && res.success && res.resolution) {
                        const parts = res.resolution.split('x');
                        meta.resolution = parts.length > 1 ? parts[1] + "p" : res.resolution;
                    } else {
                        meta.resolution = null; // Clear if probing fails
                    }
                    saveMetadata(stream.url, meta);
                    renderStreamMetadata(stream, ui);
                });
            }
        }
    }

    function parseMPD(text, stream, ui) {
        const meta = stream.metadata;
        const parser = new DOMParser();
        const xml = parser.parseFromString(text, "text/xml");
        
        if (xml.getElementsByTagName("parsererror").length > 0) {
            meta.error = "❌ Invalid XML";
            renderStreamMetadata(stream, ui);
            saveMetadata(stream.url, meta);
            return;
        }
        
        const mpd = xml.getElementsByTagName("MPD")[0];
        if (!mpd) {
            renderStreamMetadata(stream, ui);
            saveMetadata(stream.url, meta);
            return;
        }
        
        meta.isLive = mpd.getAttribute("type") === "dynamic";
        const durationAttr = mpd.getAttribute("mediaPresentationDuration");
        if (durationAttr) {
            meta.duration = parseISODuration(durationAttr);
        }
        
        const reps = xml.getElementsByTagName("Representation");
        const qualities = new Set();
        for (let i = 0; i < reps.length; i++) {
            let h = reps[i].getAttribute("height");
            if (!h) {
                const parent = reps[i].parentNode;
                if (parent && parent.tagName === "AdaptationSet") {
                    h = parent.getAttribute("height");
                }
            }
            if (h) qualities.add(h + "p");
        }
        
        if (qualities.size > 0) {
            meta.resolutions = Array.from(qualities).sort((a, b) => parseInt(b) - parseInt(a));
        }

        renderStreamMetadata(stream, ui);
        saveMetadata(stream.url, meta);
    }

    document.getElementById("clear-streams-btn").addEventListener("click", () => {
        if (!tabId) return;
        chrome.runtime.sendMessage({ action: "clearStreams", tabId: tabId }, () => {
            loadStreams();
        });
    });
    
    document.getElementById("clear-dl-btn").addEventListener("click", () => {
        chrome.runtime.sendMessage({ action: "clearDownloads" }, () => {
            loadDownloads();
        });
    });
    
    document.getElementById("open-folder-btn").addEventListener("click", () => {
        chrome.runtime.sendMessage({ action: "openFolder" });
    });

    document.getElementById("nuke-btn").addEventListener("click", () => {
        if (confirm("This will forcefully kill ALL background yt-dlp processes and stuck Python hosts. Use this if downloads are completely frozen. Continue?")) {
            chrome.runtime.sendMessage({ action: "nuke" });
        }
    });

    // Settings UI Logic
    settingsBtn.addEventListener("click", () => {
        settingsPanel.style.display = settingsPanel.style.display === "block" ? "none" : "block";
    });

    toggleEnabled.addEventListener("change", (e) => {
        chrome.storage.local.set({ extensionEnabled: e.target.checked });
    });

    toggleClearOnNav.addEventListener("change", (e) => {
        chrome.storage.local.set({ clearOnNavigation: e.target.checked });
    });

    // Initialize Settings and Load Streams
    chrome.storage.local.get(['extensionEnabled', 'clearOnNavigation'], (res) => {
        toggleEnabled.checked = res.extensionEnabled !== false; // Default true
        toggleClearOnNav.checked = res.clearOnNavigation !== false; // Default true
        
        loadStreams();
        loadDownloads();
    });
});

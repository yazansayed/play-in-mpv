let tabStreams = {};
let tabSubs = {};
let extensionEnabled = true;
let clearOnNavigation = true;
let downloads = [];
let nativePort = null;

// Manifest V3 Service Workers go to sleep after ~30s of inactivity.
// We must load and save our state to storage so it survives restarts.
const initStorage = chrome.storage.local.get(['tabStreams', 'tabSubs', 'extensionEnabled', 'clearOnNavigation', 'downloads']).then(res => {
    tabStreams = res.tabStreams || {};
    tabSubs = res.tabSubs || {};
    downloads = res.downloads || [];
    if (res.extensionEnabled !== undefined) extensionEnabled = res.extensionEnabled;
    if (res.clearOnNavigation !== undefined) clearOnNavigation = res.clearOnNavigation;

    if (!extensionEnabled) {
        chrome.action.setBadgeText({ text: "OFF" });
        chrome.action.setBadgeBackgroundColor({ color: "#888888" });
    } else {
        chrome.action.setBadgeText({ text: "" });
    }
});

function saveState() {
    chrome.storage.local.set({ tabStreams, tabSubs, downloads });
}

// Keep settings in sync if changed from popup
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local') {
        if (changes.extensionEnabled !== undefined) {
            extensionEnabled = changes.extensionEnabled.newValue;
            
            if (!extensionEnabled) {
                chrome.action.setBadgeText({ text: "OFF" });
                chrome.action.setBadgeBackgroundColor({ color: "#888888" });
                
                Object.keys(tabStreams).forEach(tabId => {
                    chrome.action.setBadgeText({ text: "", tabId: parseInt(tabId) });
                });
                tabStreams = {};
                tabSubs = {};
                saveState();
            } else {
                chrome.action.setBadgeText({ text: "" });
            }
        }
        if (changes.clearOnNavigation !== undefined) {
            clearOnNavigation = changes.clearOnNavigation.newValue;
        }
    }
});

// --- NATIVE HOST CONNECTION ---
function connectNative() {
    if (nativePort) return;
    
    nativePort = chrome.runtime.connectNative("com.play_in_mpv");
    
    nativePort.onMessage.addListener((msg) => {
        if (msg.action === "download_status") {
            let dl = downloads.find(d => d.id === msg.downloadId);
            if (dl) {
                if (dl.status === "cancelled") return; // Don't allow "error" to overwrite a cancellation
                dl.status = msg.status;
                if (msg.error) dl.error = msg.error;
                saveState();
                chrome.runtime.sendMessage({ action: "downloadsUpdated", downloads }).catch(()=> {}); // ignore if popup closed
            }
        } else if (msg.action === "download_progress") {
            let dl = downloads.find(d => d.id === msg.downloadId);
            if (dl) {
                if (dl.status === "cancelled") return;
                dl.status = "downloading";
                dl.percent = msg.percent;
                dl.size = msg.size;
                dl.speed = msg.speed;
                dl.eta = msg.eta;
                saveState();
                chrome.runtime.sendMessage({ action: "downloadsUpdated", downloads }).catch(()=> {});
            }
        } else if (msg.status === "success" && msg.text) { // fetch manifest response
             chrome.runtime.sendMessage({ action: "fetchResponse", text: msg.text }).catch(()=> {});
        } else if (msg.status === "success" && msg.resolution) { // probe response
             chrome.runtime.sendMessage({ action: "probeResponse", resolution: msg.resolution }).catch(()=> {});
        }
    });
    
    nativePort.onDisconnect.addListener(() => {
        console.log("Native host disconnected:", chrome.runtime.lastError?.message);
        nativePort = null;
        // Mark all active downloads as failed/disconnected
        downloads.forEach(dl => {
            if (dl.status === "starting" || dl.status === "downloading" || dl.status === "merging") {
                dl.status = "error";
                dl.error = "Native host disconnected unexpectedly.";
            }
        });
        saveState();
        chrome.runtime.sendMessage({ action: "downloadsUpdated", downloads }).catch(()=> {});
    });
}

connectNative();

// Listen for outgoing network requests to detect streams
chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
        if (!extensionEnabled) return;
        
        const url = details.url;
        const cleanUrl = url.split('?')[0].replace(/\/$/, '');
        
        const isStream = cleanUrl.match(/\.(m3u8|mpd|mp4)$/i);
        const isSub = cleanUrl.match(/\.(vtt|srt|ass|ttml)$/i);
        
        if (!isStream && !isSub) return;

        let userAgent = '', referer = '', cookie = '';
        for (let header of details.requestHeaders) {
            const name = header.name.toLowerCase();
            if (name === 'user-agent') userAgent = header.value;
            if (name === 'referer') referer = header.value;
            if (name === 'cookie') cookie = header.value;
        }

        const tabId = details.tabId;
        if (tabId < 0) return;

        initStorage.then(() => {
            let changed = false;

            if (isStream) {
                if (!tabStreams[tabId]) tabStreams[tabId] = [];
                if (!tabStreams[tabId].find(s => s.url === url)) {
                    tabStreams[tabId].push({
                        url: url,
                        type: cleanUrl.split('.').pop().toLowerCase(),
                        userAgent,
                        referer,
                        cookie
                    });
                    
                    chrome.action.setBadgeText({ text: tabStreams[tabId].length.toString(), tabId: tabId });
                    chrome.action.setBadgeBackgroundColor({ color: '#E50914', tabId: tabId });
                    changed = true;
                }
            } else if (isSub) {
                if (!tabSubs[tabId]) tabSubs[tabId] = [];
                if (!tabSubs[tabId].includes(url)) {
                    tabSubs[tabId].push(url);
                    changed = true;
                }
            }

            if (changed) saveState();
        });
    },
    { urls: ["<all_urls>"] },
    ["requestHeaders", "extraHeaders"]
);

// Clear state when a tab navigates to a new page (main frame only)
chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) {
        initStorage.then(() => {
            if (!extensionEnabled) return;
            
            if (clearOnNavigation) {
                tabStreams[details.tabId] = [];
                tabSubs[details.tabId] = [];
                chrome.action.setBadgeText({ text: "", tabId: details.tabId });
                saveState();
            } else {
                const count = tabStreams[details.tabId] ? tabStreams[details.tabId].length : 0;
                if (count > 0) {
                    chrome.action.setBadgeText({ text: count.toString(), tabId: details.tabId });
                    chrome.action.setBadgeBackgroundColor({ color: '#E50914', tabId: details.tabId });
                }
            }
        });
    }
});

// Clean up memory when tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
    initStorage.then(() => {
        delete tabStreams[tabId];
        delete tabSubs[tabId];
        saveState();
    });
});

// Handle messages from the popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "getStreams") {
        initStorage.then(() => {
            sendResponse({ streams: tabStreams[msg.tabId] || [], subs: tabSubs[msg.tabId] || [] });
        });
        return true;
    } else if (msg.action === "clearStreams") {
        initStorage.then(() => {
            tabStreams[msg.tabId] = [];
            tabSubs[msg.tabId] = [];
            chrome.action.setBadgeText({ text: "", tabId: msg.tabId });
            saveState();
            sendResponse({ success: true });
        });
        return true;
    } else if (msg.action === "playInMpv") {
        initStorage.then(() => {
            const payload = {
                ...msg.stream,
                subs: tabSubs[msg.tabId] || []
            };
            connectNative();
            nativePort.postMessage(payload);
            sendResponse({ success: true });
        });
        return true;
    } else if (msg.action === "downloadStream") {
        initStorage.then(() => {
            const downloadId = crypto.randomUUID();
            const payload = {
                ...msg.stream,
                action: "download",
                downloadId: downloadId
            };
            
            downloads.unshift({
                id: downloadId,
                url: msg.stream.url,
                title: msg.stream.title || "Video",
                userAgent: msg.stream.userAgent,
                referer: msg.stream.referer,
                cookie: msg.stream.cookie,
                status: "starting",
                percent: 0,
                size: "?",
                speed: "?",
                eta: "?",
                timestamp: Date.now()
            });
            saveState();
            
            connectNative();
            nativePort.postMessage(payload);
            sendResponse({ success: true });
        });
        return true;
    } else if (msg.action === "fetchManifest") {
        const payload = {
            action: "fetch",
            url: msg.stream.url,
            userAgent: msg.stream.userAgent,
            referer: msg.stream.referer,
            cookie: msg.stream.cookie
        };
        // Because port communication is asynchronous and untagged for general messages, 
        // we'll temporarily use the sendNativeMessage for these blocking operations 
        // to not break the popup's parsing flow. 
        chrome.runtime.sendNativeMessage("com.play_in_mpv", payload, (response) => {
            if (chrome.runtime.lastError) {
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else if (response && response.status === "success") {
                sendResponse({ success: true, text: response.text });
            } else {
                sendResponse({ success: false, error: response?.message || "Native host fetch error" });
            }
        });
        return true;
    } else if (msg.action === "probeStream") {
        const payload = {
            action: "probe",
            url: msg.stream.url,
            userAgent: msg.stream.userAgent,
            referer: msg.stream.referer,
            cookie: msg.stream.cookie
        };
        chrome.runtime.sendNativeMessage("com.play_in_mpv", payload, (response) => {
            if (chrome.runtime.lastError) {
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else if (response && response.status === "success" && response.resolution) {
                sendResponse({ success: true, resolution: response.resolution });
            } else {
                sendResponse({ success: false });
            }
        });
        return true;
    } else if (msg.action === "updateMetadata") {
        initStorage.then(() => {
            const streams = tabStreams[msg.tabId];
            if (streams) {
                const stream = streams.find(s => s.url === msg.url);
                if (stream) {
                    stream.metadata = msg.metadata;
                    saveState();
                }
            }
            sendResponse({ success: true });
        });
        return true;
    } else if (msg.action === "getDownloads") {
        initStorage.then(() => {
            sendResponse({ downloads: downloads });
        });
        return true;
    } else if (msg.action === "cancelDownload") {
        connectNative();
        nativePort.postMessage({ action: "cancel_download", downloadId: msg.downloadId });
        sendResponse({ success: true });
    } else if (msg.action === "retryDownload") {
        initStorage.then(() => {
            let dl = downloads.find(d => d.id === msg.downloadId);
            if (dl) {
                dl.status = "starting";
                dl.percent = 0;
                dl.error = null;
                saveState();
                chrome.runtime.sendMessage({ action: "downloadsUpdated", downloads }).catch(()=> {});
                
                connectNative();
                nativePort.postMessage({
                    action: "download",
                    downloadId: dl.id,
                    url: dl.url,
                    title: dl.title,
                    userAgent: dl.userAgent,
                    referer: dl.referer,
                    cookie: dl.cookie,
                    force_restart: msg.forceRestart || false,
                    safeMode: msg.safeMode || false
                });
            }
            sendResponse({ success: true });
        });
        return true;
    } else if (msg.action === "openFolder") {
        connectNative();
        nativePort.postMessage({ action: "open_folder" });
        sendResponse({ success: true });
    } else if (msg.action === "clearDownloads") {
        initStorage.then(() => {
            downloads = downloads.filter(d => d.status === "starting" || d.status === "downloading" || d.status === "merging");
            saveState();
            sendResponse({ success: true });
        });
        return true;
    } else if (msg.action === "nuke") {
        connectNative();
        nativePort.postMessage({ action: "nuke" });
        
        downloads.forEach(dl => {
            if (dl.status === "starting" || dl.status === "downloading" || dl.status === "merging") {
                dl.status = "error";
                dl.error = "Force killed by user.";
            }
        });
        saveState();
        chrome.runtime.sendMessage({ action: "downloadsUpdated", downloads }).catch(()=> {});
        sendResponse({ success: true });
    }
});

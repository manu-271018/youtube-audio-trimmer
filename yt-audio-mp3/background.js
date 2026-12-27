/**
 * YT Audio Extractor - Background Service Worker
 * Manages tab navigation, script injection, muting, and progress state.
 */

let activeJob = null;

function setJobState(patch) {
  activeJob = { ...(activeJob || {}), ...patch };
  chrome.storage.local.set({ extractJob: activeJob });
}

function extractVideoId(inputUrl) {
  try {
    const raw = (inputUrl || "").trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
    const url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    if (url.hostname.includes("youtu.be")) {
      const id = url.pathname.replace("/", "").trim();
      return id.length >= 11 ? id.slice(0, 11) : null;
    }
    if (url.searchParams.get("v")) {
      return url.searchParams.get("v").slice(0, 11);
    }
    const m = url.pathname.match(/^\/(shorts|live|embed)\/([^/?]+)/);
    return m ? m[2].slice(0, 11) : null;
  } catch (_) {
    return null;
  }
}

async function ensureContentScriptAndStart(tabId, startSec, endSec) {
  for (let i = 0; i < 25; i++) {
    const ok = await new Promise((resolve) => {
      chrome.tabs.sendMessage(
        tabId,
        { type: "YT_EXTRACT_START", startSec, endSec },
        (resp) => {
          if (chrome.runtime.lastError || !resp) {
            resolve(false);
          } else {
            resolve(true);
          }
        }
      );
    });
    if (ok) return true;

    // Try injecting content.js if the tab was already open before extension load
    if (i === 2 || i === 8) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["content.js"]
        });
      } catch (_) {}
    }

    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function startExtraction({ url, startSec, endSec, muteTab }) {
  const videoId = extractVideoId(url);
  if (!videoId) {
    setJobState({ status: "error", message: "Invalid YouTube link.", progress: 0 });
    return;
  }

  setJobState({
    status: "loading",
    message: "Opening YouTube video...",
    progress: 5,
    videoId,
    startSec,
    endSec,
    muteTab: !!muteTab,
    tabId: null
  });

  const tabs = await chrome.tabs.query({ url: ["https://www.youtube.com/*", "https://m.youtube.com/*", "https://music.youtube.com/*"] });
  let targetTab = tabs.find((t) => t.url && t.url.includes(videoId));

  if (!targetTab) {
    const targetUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${Math.floor(startSec)}s`;
    targetTab = await chrome.tabs.create({ url: targetUrl, active: true });
  } else {
    await chrome.tabs.update(targetTab.id, { active: true });
  }

  if (muteTab) {
    try {
      await chrome.tabs.update(targetTab.id, { muted: true });
    } catch (_) {}
  }

  setJobState({
    tabId: targetTab.id,
    status: "loading",
    message: "Waiting for YouTube player...",
    progress: 10
  });

  const delivered = await ensureContentScriptAndStart(targetTab.id, startSec, endSec);
  if (!delivered) {
    if (muteTab) {
      chrome.tabs.update(targetTab.id, { muted: false }).catch(() => {});
    }
    setJobState({
      status: "error",
      message: "Could not connect to YouTube player. Please refresh the YouTube tab and try again.",
      progress: 0
    });
  }
}

async function cancelExtraction() {
  if (activeJob && activeJob.tabId) {
    chrome.tabs.sendMessage(activeJob.tabId, { type: "YT_EXTRACT_CANCEL" }, () => {
      void chrome.runtime.lastError;
    });
    if (activeJob.muteTab) {
      try {
        await chrome.tabs.update(activeJob.tabId, { muted: false });
      } catch (_) {}
    }
  }
  setJobState({ status: "idle", message: "Cancelled.", progress: 0 });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "POPUP_START_EXTRACT") {
    startExtraction(msg);
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "POPUP_CANCEL_EXTRACT") {
    cancelExtraction();
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "YT_EXTRACT_PROGRESS") {
    setJobState({
      status: "recording",
      message: msg.message || "Extracting audio...",
      progress: msg.progress || 0
    });
    return false;
  }

  if (msg.type === "YT_EXTRACT_DONE") {
    (async () => {
      if (activeJob && activeJob.tabId && activeJob.muteTab) {
        try {
          await chrome.tabs.update(activeJob.tabId, { muted: false });
        } catch (_) {}
      }
      setJobState({
        status: "done",
        message: `Saved ${msg.filename || "audio.wav"}`,
        progress: 100
      });
    })();
    return false;
  }

  if (msg.type === "YT_EXTRACT_ERROR") {
    if (activeJob && activeJob.tabId && activeJob.muteTab) {
      chrome.tabs.update(activeJob.tabId, { muted: false }).catch(() => {});
    }
    setJobState({
      status: "error",
      message: msg.message || "Extraction failed.",
      progress: 0
    });
    return false;
  }

  return false;
});

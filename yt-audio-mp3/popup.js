/**
 * YT Audio Extractor - Popup Script
 */
(function () {
  "use strict";

  const urlInput = document.getElementById("yt-url");
  const startInput = document.getElementById("start-time");
  const endInput = document.getElementById("end-time");
  const muteCheckbox = document.getElementById("mute-tab");
  const btnCurrentTab = document.getElementById("btn-current-tab");
  const btnExtract = document.getElementById("btn-extract");
  const btnCancel = document.getElementById("btn-cancel");
  const statusBox = document.getElementById("status-box");
  const statusText = document.getElementById("status-text");
  const statusPct = document.getElementById("status-pct");
  const progressFill = document.getElementById("progress-fill");

  function parseTimeToSeconds(str) {
    const clean = (str || "").trim();
    if (!clean) return NaN;
    if (/^\d+(\.\d+)?$/.test(clean)) return parseFloat(clean);

    const parts = clean.split(":").map((p) => p.trim());
    if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return NaN;

    if (parts.length === 2) {
      return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
    }
    if (parts.length === 3) {
      return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
    }
    return NaN;
  }

  function renderJob(job) {
    if (!job || job.status === "idle") {
      statusBox.classList.add("hidden");
      btnExtract.disabled = false;
      btnCancel.classList.add("hidden");
      return;
    }

    statusBox.classList.remove("hidden");
    statusBox.classList.toggle("error", job.status === "error");

    const pct = Math.max(0, Math.min(100, Math.round(job.progress || 0)));
    statusText.textContent = job.message || "Working...";
    statusPct.textContent = `${pct}%`;
    progressFill.style.width = `${pct}%`;

    const isRunning = job.status === "loading" || job.status === "recording";
    btnExtract.disabled = isRunning;
    btnCancel.classList.toggle("hidden", !isRunning);
  }

  btnCurrentTab.addEventListener("click", () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (tab && tab.url && tab.url.includes("youtube.com")) {
        urlInput.value = tab.url;
      } else {
        renderJob({
          status: "error",
          message: "Active tab is not a YouTube page.",
          progress: 0
        });
      }
    });
  });

  btnExtract.addEventListener("click", () => {
    const url = urlInput.value.trim();
    const startSec = parseTimeToSeconds(startInput.value);
    const endSec = parseTimeToSeconds(endInput.value);

    if (!url) {
      renderJob({ status: "error", message: "Please enter a YouTube link.", progress: 0 });
      return;
    }
    if (!Number.isFinite(startSec) || startSec < 0) {
      renderJob({ status: "error", message: "Invalid start time (use e.g. 0:15 or 15).", progress: 0 });
      return;
    }
    if (!Number.isFinite(endSec) || endSec <= startSec) {
      renderJob({ status: "error", message: "End time must be greater than start time.", progress: 0 });
      return;
    }

    chrome.runtime.sendMessage({
      type: "POPUP_START_EXTRACT",
      url,
      startSec,
      endSec,
      muteTab: muteCheckbox.checked
    });
  });

  btnCancel.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "POPUP_CANCEL_EXTRACT" });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.extractJob) {
      renderJob(changes.extractJob.newValue);
    }
  });

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (tab && tab.url && (tab.url.includes("youtube.com/watch") || tab.url.includes("youtube.com/shorts"))) {
      urlInput.value = tab.url;
    }
  });

  chrome.storage.local.get({ extractJob: null }, (res) => {
    if (res.extractJob) renderJob(res.extractJob);
  });
})();

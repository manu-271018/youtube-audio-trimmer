/**
 * YT Audio Extractor - Content Script
 * Waits for video & ads, plays [startSec, endSec], captures audio via captureStream() + MediaRecorder,
 * decodes and encodes to WAV, and downloads directly without deprecation warnings.
 */
(function () {
  "use strict";

  if (window.__ytAudioExtractorLoaded) return;
  window.__ytAudioExtractorLoaded = true;

  let currentExtraction = null;

  function getVideoElement() {
    return document.querySelector("video.html5-main-video") || document.querySelector("video");
  }

  function sanitizeFilename(name) {
    return (name || "youtube-audio")
      .replace(/ - YouTube$/i, "")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
      .trim()
      .slice(0, 80) || "youtube-audio";
  }

  async function waitForVideoReady(job, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (job.cancelled) throw new Error("Cancelled.");
      const player = document.getElementById("movie_player");
      const isAd = player && player.classList.contains("ad-showing");
      const video = getVideoElement();

      if (!isAd && video && video.readyState >= 2 && Number.isFinite(video.duration) && video.duration > 0) {
        return video;
      }
      if (isAd) {
        chrome.runtime.sendMessage({
          type: "YT_EXTRACT_PROGRESS",
          progress: 12,
          message: "Waiting for YouTube ad to finish..."
        });
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error("Timed out waiting for YouTube video to load.");
  }

  function seekTo(video, seconds) {
    return new Promise((resolve) => {
      const clamped = Math.max(0, Math.min(seconds, Math.max(0, video.duration - 0.1)));
      if (Math.abs(video.currentTime - clamped) < 0.25) {
        resolve();
        return;
      }
      const onSeeked = () => {
        video.removeEventListener("seeked", onSeeked);
        resolve();
      };
      video.addEventListener("seeked", onSeeked);
      video.currentTime = clamped;
      setTimeout(() => {
        video.removeEventListener("seeked", onSeeked);
        resolve();
      }, 3000);
    });
  }

  async function waitForAudioTrack(video, job, timeoutMs = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (job.cancelled) throw new Error("Cancelled.");
      const rawStream = video.captureStream
        ? video.captureStream()
        : video.mozCaptureStream();
      const tracks = rawStream ? rawStream.getAudioTracks() : [];
      if (tracks.length > 0) {
        return tracks;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("No audio track exposed by YouTube player.");
  }

  function encodeAudioBufferToWav(audioBuffer) {
    const totalSamples = audioBuffer.length;
    if (totalSamples === 0) {
      throw new Error("Captured 0 audio samples. Make sure the video is playing.");
    }

    const sampleRate = audioBuffer.sampleRate;
    const inChannels = Math.min(2, audioBuffer.numberOfChannels);
    const left = audioBuffer.getChannelData(0);
    const right = inChannels > 1 ? audioBuffer.getChannelData(1) : left;

    const numChannels = 2;
    const bytesPerSample = 2;
    const dataSize = totalSamples * numChannels * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < totalSamples; i++) {
      const sl = Math.max(-1, Math.min(1, left[i]));
      const sr = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(offset, sl < 0 ? sl * 0x8000 : sl * 0x7fff, true);
      offset += 2;
      view.setInt16(offset, sr < 0 ? sr * 0x8000 : sr * 0x7fff, true);
      offset += 2;
    }

    return new Blob([buffer], { type: "audio/wav" });
  }

  function triggerDirectDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 5000);
  }

  function cleanupExtraction() {
    if (!currentExtraction) return;
    currentExtraction.cancelled = true;
    try {
      if (currentExtraction.timer) clearInterval(currentExtraction.timer);
      if (currentExtraction.recorder && currentExtraction.recorder.state !== "inactive") {
        currentExtraction.recorder.onstop = null;
        currentExtraction.recorder.stop();
      }
      if (currentExtraction.audioStream) {
        currentExtraction.audioStream.getTracks().forEach((t) => t.stop());
      }
    } catch (_) {}
    currentExtraction = null;
  }

  async function runExtraction(startSec, endSec) {
    cleanupExtraction();

    const job = {
      cancelled: false,
      timer: null,
      recorder: null,
      audioStream: null
    };
    currentExtraction = job;

    try {
      const video = await waitForVideoReady(job);
      if (job.cancelled) return;

      const actualEnd = Math.min(endSec, video.duration);
      const durationSec = actualEnd - startSec;
      if (durationSec <= 0) {
        throw new Error(`Start time (${startSec}s) is past video end (${Math.floor(video.duration)}s).`);
      }

      video.pause();
      video.muted = false;
      video.volume = 1;
      await seekTo(video, startSec);
      if (job.cancelled) return;

      await video.play();
      const audioTracks = await waitForAudioTrack(video, job);
      if (job.cancelled) return;

      await seekTo(video, startSec);
      if (job.cancelled) return;

      const audioStream = new MediaStream(audioTracks);
      const mimeType =
        ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) =>
          MediaRecorder.isTypeSupported(t)
        ) || "";

      const recorder = mimeType
        ? new MediaRecorder(audioStream, { mimeType })
        : new MediaRecorder(audioStream);

      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunks.push(e.data);
        }
      };

      job.audioStream = audioStream;
      job.recorder = recorder;

      const finishExtraction = () => {
        if (job.cancelled) return;
        job.cancelled = true;
        if (job.timer) clearInterval(job.timer);
        video.pause();

        chrome.runtime.sendMessage({
          type: "YT_EXTRACT_PROGRESS",
          progress: 96,
          message: "Encoding audio file..."
        });

        recorder.onstop = async () => {
          try {
            audioStream.getTracks().forEach((t) => t.stop());
            const recordedBlob = new Blob(chunks, {
              type: recorder.mimeType || "audio/webm"
            });
            if (recordedBlob.size === 0) {
              throw new Error("Captured 0 bytes of audio. Make sure the video is playing.");
            }

            const arrayBuffer = await recordedBlob.arrayBuffer();
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const decoded = await audioCtx.decodeAudioData(arrayBuffer);
            await audioCtx.close().catch(() => {});

            const wavBlob = encodeAudioBufferToWav(decoded);
            const baseName = sanitizeFilename(document.title);
            const filename = `${baseName}_${Math.floor(startSec)}s-${Math.floor(actualEnd)}s.wav`;

            triggerDirectDownload(wavBlob, filename);

            chrome.runtime.sendMessage({
              type: "YT_EXTRACT_DONE",
              filename
            });
          } catch (err) {
            chrome.runtime.sendMessage({
              type: "YT_EXTRACT_ERROR",
              message: err.message || "Failed to encode audio."
            });
          } finally {
            currentExtraction = null;
          }
        };

        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          recorder.onstop();
        }
      };

      recorder.start(250);

      job.timer = setInterval(() => {
        if (job.cancelled) return;
        const elapsed = Math.max(0, video.currentTime - startSec);
        const pct = Math.min(95, 15 + (elapsed / durationSec) * 80);
        chrome.runtime.sendMessage({
          type: "YT_EXTRACT_PROGRESS",
          progress: pct,
          message: `Extracting audio: ${elapsed.toFixed(1)}s / ${durationSec.toFixed(1)}s`
        });

        if (video.currentTime >= actualEnd || video.ended) {
          finishExtraction();
        }
      }, 250);
    } catch (err) {
      cleanupExtraction();
      chrome.runtime.sendMessage({
        type: "YT_EXTRACT_ERROR",
        message: err.message || "Extraction failed."
      });
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;
    if (msg.type === "YT_EXTRACT_START") {
      runExtraction(msg.startSec, msg.endSec);
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === "YT_EXTRACT_CANCEL") {
      const video = getVideoElement();
      if (video) video.pause();
      cleanupExtraction();
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();

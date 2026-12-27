# 🎵 Audio Trimmer

**Audio Trimmer** is a Chrome extension that allows users to extract and save specific portions of audio from YouTube videos in WAV format.

Users can enter a YouTube video link, select custom start and end times, and download only the required audio segment.

## ✨ Features

- **YouTube URL Support:** Enter a video URL or use the current YouTube tab.
- **Custom Audio Trimming:** Select start and end times.
- **Flexible Time Formats:** Supports seconds and HH:MM:SS formats.
- **WAV Audio Export:** Save extracted audio as a WAV file.
- **Mute Option:** Optionally mute the YouTube tab during extraction.
- **Progress Tracking:** Monitor extraction progress.
- **Cancel Option:** Cancel an ongoing extraction.
- **Automatic File Naming:** Generates filenames using the video title and selected time range.

## 🛠️ Technologies Used

- HTML
- CSS
- JavaScript
- Chrome Extension Manifest V3
- Chrome Extension APIs
- MediaRecorder API
- Web Audio API

## ⚙️ How It Works

1. Enter a YouTube video URL or select the current tab.
2. Specify the start and end times.
3. Choose whether to mute the YouTube tab.
4. Click **Extract Audio**.
5. The extension captures the selected audio segment.
6. The captured audio is converted into WAV format.
7. The trimmed audio file is downloaded automatically.

## 📂 Project Structure

```text
Audio-Trimmer/
├── manifest.json
├── background.js
├── content.js
├── popup.html
├── popup.css
├── popup.js
└── icons/
```

## 🚀 Installation

1. Clone or download this repository.
2. Open Google Chrome.
3. Visit `chrome://extensions/`.
4. Enable Developer Mode.
5. Click **Load unpacked**.
6. Select the Audio Trimmer folder.
7. Start using the extension from the Chrome toolbar.

## 🎯 Project Objective

To provide a simple browser-based solution for extracting selected audio segments from YouTube videos without requiring separate audio-editing software.

## 🔮 Future Enhancements

- Support for additional audio formats.
- Audio quality selection.
- Audio preview before downloading.
- Improved trimming controls.

## 👩‍💻 Author

**Manogna Kusuma**

---

*Developed using JavaScript and Chrome Extension APIs.*

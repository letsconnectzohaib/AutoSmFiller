const $ = (sel) => document.querySelector(sel);
const get = async (key) => (await chrome.storage.local.get(key))[key];

document.addEventListener("DOMContentLoaded", async () => {
  const settings = (await get("settings")) || {};
  $("#apiUrl").value = settings.apiUrl || "";
  await renderStatus();

  chrome.storage.onChanged.addListener(() => renderStatus());

  $("#startBtn").addEventListener("click", async () => {
    const apiUrl = $("#apiUrl").value.trim();
    await chrome.storage.local.set({
      settings: { apiUrl, pollEnabled: true }
    });
    chrome.runtime.sendMessage({ type: "SETTINGS_UPDATED" });
    window.close();
  });

  $("#stopBtn").addEventListener("click", async () => {
    await chrome.storage.local.set({
      settings: { apiUrl: $("#apiUrl").value.trim(), pollEnabled: false }
    });
    chrome.runtime.sendMessage({ type: "SETTINGS_UPDATED" });
    await renderStatus();
  });
});

async function renderStatus() {
  const el = $("#status");
  const settings = (await get("settings")) || {};
  const lastEvent = await get("lastEvent");
  const pendingJob = await get("pendingJob");

  if (!settings.apiUrl) {
    el.textContent = "Set your API URL to begin.";
    return;
  }

  let line = settings.pollEnabled ? "Polling: ON" : "Polling: OFF";
  if (pendingJob) line += " | Job in progress: row " + pendingJob.rowIdx;
  if (lastEvent) {
    const time = new Date(lastEvent.at).toLocaleTimeString();
    switch (lastEvent.kind) {
      case "no_pending":
        line += " | No pending leads (" + time + ")";
        break;
      case "job_started":
        line += " | Processing row " + lastEvent.jobId;
        break;
      case "submitted":
        line += " | Submitted at " + time;
        break;
      case "failed":
        line += " | FAILED at " + time + " (" + lastEvent.error + ")";
        break;
      case "post_error":
        line += " | Mark-processed POST failed (" + lastEvent.error + ")";
        break;
      case "open_error":
        line += " | Could not open form tab, retrying";
        break;
      case "poll_error":
        line += " | API unreachable at " + time;
        break;
    }
  }
  el.textContent = line;
}

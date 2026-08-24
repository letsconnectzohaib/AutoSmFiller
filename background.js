const FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSfbjJcp7iaYw8CIi1vDevGm1GkHmbGQiNFK6LLrSdb9JXtC7w/viewform";
const DEFAULT_API_URL =
  "https://script.google.com/macros/s/AKfycbzwCc54mPhxzFRvlMbwebWILP9TwCrgqIMnFv205rxG2SHPqOrUEC6pGuhfvNjOGwA3pw/exec";
const POLL_ALARM = "poll";
const RETRY_OPEN_ALARM = "retry-open";

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get("settings");
  if (!settings) {
    await chrome.storage.local.set({
      settings: { apiUrl: DEFAULT_API_URL, pollEnabled: false }
    });
  }
  refreshAlarm();
});

chrome.runtime.onStartup.addListener(() => refreshAlarm());

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === POLL_ALARM) pollServer();
  if (alarm.name === RETRY_OPEN_ALARM && hasPendingJob()) openFormTab();
});

function hasPendingJob() {
  return chrome.storage.local
    .get("pendingJob")
    .then(({ pendingJob }) => Boolean(pendingJob));
}

chrome.runtime.onMessage.addListener((msg) => {
  switch (msg.type) {
    case "SETTINGS_UPDATED":
      refreshAlarm();
      break;
    case "POLL_NOW":
      pollServer();
      break;
    case "OPEN_FORM_FOR_JOB":
      openFormTab();
      break;
    case "JOB_DONE":
      reportResult(msg.jobId, true);
      break;
    case "JOB_FAILED":
      reportResult(msg.jobId, false, msg.error);
      break;
  }
});

async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return settings || {};
}

async function refreshAlarm() {
  const settings = await getSettings();
  if (settings.pollEnabled) {
    chrome.alarms.create(POLL_ALARM, { periodInMinutes: 0.5 });
    pollServer();
  } else {
    chrome.alarms.clear(POLL_ALARM);
  }
}

async function pollServer() {
  const settings = await getSettings();
  if (!settings.pollEnabled || !settings.apiUrl) return;

  const { pendingJob } = await chrome.storage.local.get("pendingJob");
  if (pendingJob) return;

  let data;
  try {
    const res = await fetch(settings.apiUrl, {
      method: "GET",
      redirect: "follow"
    });
    data = await res.json();
  } catch (err) {
    await chrome.storage.local.set({
      lastEvent: {
        kind: "poll_error",
        error: String(err.message || err),
        at: Date.now()
      }
    });
    return;
  }

  if (!data || data.found !== true) {
    await chrome.storage.local.set({
      lastEvent: { kind: "no_pending", message: "No pending leads", at: Date.now() }
    });
    return;
  }

  const job = {
    id: String(data.rowIdx),
    team: data.team,
    rowIdx: data.rowIdx,
    phone: data.phone,
    name: data.name,
    zip: data.zip,
    age: data.age
  };

  await chrome.storage.local.set({
    pendingJob: job,
    lastEvent: { kind: "job_started", jobId: job.id, at: Date.now() }
  });
  await openFormTab();
}

async function openFormTab() {
  try {
    const tabs = await chrome.tabs.query({
      url: "https://docs.google.com/forms/*"
    });
    if (tabs.length > 0) {
      await updateFormTab(tabs[0].id);
    } else {
      await chrome.tabs.create({ url: FORM_URL });
    }
    await chrome.alarms.clear(RETRY_OPEN_ALARM);
  } catch (err) {
    await chrome.storage.local.set({
      lastEvent: {
        kind: "open_error",
        error: String(err.message || err),
        at: Date.now()
      }
    });
    chrome.alarms.create(RETRY_OPEN_ALARM, { delayInMinutes: 0.5 });
  }
}

async function updateFormTab(tabId) {
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await chrome.tabs.update(tabId, { url: FORM_URL, active: true });
      return;
    } catch (err) {
      lastErr = err;
      await sleep(400);
    }
  }
  throw lastErr;
}

async function reportResult(jobId, success, error) {
  const { pendingJob } = await chrome.storage.local.get("pendingJob");

  await chrome.storage.local.remove("pendingJob");
  await chrome.storage.local.set({
    lastEvent: {
      kind: success ? "submitted" : "failed",
      jobId,
      error: error || null,
      at: Date.now()
    }
  });

  if (!pendingJob || pendingJob.id !== jobId) return;
  if (!success) return;

  await markProcessed(pendingJob);
  await sleep(1500);
  pollServer();
}

async function markProcessed(job) {
  const settings = await getSettings();
  if (!settings.apiUrl) return;

  await sleep(1000);
  try {
    await fetch(settings.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: job.team, rowIdx: job.rowIdx }),
      redirect: "follow"
    });
  } catch (err) {
    await chrome.storage.local.set({
      lastEvent: {
        kind: "post_error",
        error: String(err.message || err),
        at: Date.now()
      }
    });
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const FIELDS = ["phone", "name", "zip", "age"];
const OFFICE_DEFAULT = "Axxon";
const FILL_DELAY_MS = 500;
const SUBMIT_TIMEOUT_MS = 6000;
const LOAD_TIMEOUT_MS = 15000;

init();

async function init() {
  if (location.pathname.includes("/formResponse")) {
    const { pendingJob } = await chrome.storage.local.get("pendingJob");
    if (pendingJob) {
      chrome.runtime.sendMessage({ type: "JOB_DONE", jobId: pendingJob.id });
    }
    return;
  }

  if (!location.pathname.endsWith("/viewform")) return;

  const { pendingJob } = await chrome.storage.local.get("pendingJob");
  if (!pendingJob) return;

  runJob(pendingJob);
}

async function runJob(job) {
  try {
    await waitForInputs();
    await selectOffice(job.office || OFFICE_DEFAULT);
    fillFields(job);
    await sleep(FILL_DELAY_MS);
    const btn = findSubmitButton();
    if (!btn) throw new Error("Submit button not found");
    btn.click();
    scheduleFailureCheck(job);
  } catch (err) {
    chrome.runtime.sendMessage({
      type: "JOB_FAILED",
      jobId: job.id,
      error: String(err.message || err)
    });
  }
}

function waitForInputs() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (getInputs().length >= FIELDS.length && hasOfficeRadios()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > LOAD_TIMEOUT_MS) {
        clearInterval(timer);
        reject(new Error("Form fields did not load"));
      }
    }, 200);
  });
}

function hasOfficeRadios() {
  return document.querySelectorAll('div[role="radio"]').length > 0;
}

async function selectOffice(value) {
  const radios = [...document.querySelectorAll('div[role="radio"]')];
  const target = radios.find(
    (r) =>
      r.getAttribute("aria-label") === value ||
      r.getAttribute("data-value") === value
  );
  if (!target) throw new Error("Office option not found: " + value);

  if (target.getAttribute("aria-checked") === "true") return;

  target.click();
  await sleep(300);

  if (target.getAttribute("aria-checked") !== "true") {
    throw new Error("Failed to select office: " + value);
  }
}

function getInputs() {
  return [
    ...document.querySelectorAll('input[type="text"], input[type="tel"]')
  ].filter((el) => el.offsetParent !== null);
}

function fillFields(job) {
  const inputs = getInputs().slice(0, FIELDS.length);
  if (inputs.length < FIELDS.length) {
    throw new Error("Expected " + FIELDS.length + " inputs, found " + inputs.length);
  }
  inputs.forEach((input, i) => {
    const key = FIELDS[i];
    const value = job[key];
    if (value === undefined || value === null || value === "") {
      throw new Error("Missing value for " + key);
    }
    setNativeValue(input, String(value));
  });
}

function setNativeValue(element, value) {
  const protoDesc = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(element),
    "value"
  );
  const ownDesc = Object.getOwnPropertyDescriptor(element, "value");

  if (protoDesc && protoDesc.set) {
    protoDesc.set.call(element, value);
  } else if (ownDesc && ownDesc.set) {
    ownDesc.set.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  element.dispatchEvent(new Event("blur", { bubbles: true }));
}

function findSubmitButton() {
  let el = document.querySelector(
    'div[role="button"][aria-label*="Submit"], span[class*="N2B6Fc"]'
  );
  if (!el) {
    for (const b of document.querySelectorAll('div[role="button"]')) {
      if (b.innerText.trim().toLowerCase() === "submit") {
        return b;
      }
    }
    return null;
  }
  const roleButton = el.closest('div[role="button"]');
  return roleButton || el;
}

function scheduleFailureCheck(job) {
  setTimeout(() => {
    if (location.pathname.includes("/formResponse")) return;
    let errorText = "Submission did not complete within timeout";
    for (const el of document.querySelectorAll('div[jsname="XbIQze"]')) {
      if (el.offsetParent !== null && el.innerText.trim()) {
        errorText = el.innerText.trim();
        break;
      }
    }
    chrome.runtime.sendMessage({
      type: "JOB_FAILED",
      jobId: job.id,
      error: errorText
    });
  }, SUBMIT_TIMEOUT_MS);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

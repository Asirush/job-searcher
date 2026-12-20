const extApi = typeof browser !== "undefined" ? browser : chrome;

const DEFAULT_API_URL = "http://localhost:8000";
const DEFAULT_WEB_URL = "http://localhost:3000";

let extractedMeta = {
  source: "manual",
  external_id: null,
};

const el = (id) => document.getElementById(id);

function showStatus(type, htmlContent) {
  const box = el("statusBox");
  box.className = `status ${type}`;
  box.innerHTML = htmlContent;
}

async function loadSavedEndpoints() {
  try {
    const stored = await extApi.storage.local.get(["apiUrl", "webUrl"]);
    el("apiUrl").value = stored.apiUrl || DEFAULT_API_URL;
    el("webUrl").value = stored.webUrl || DEFAULT_WEB_URL;
  } catch {
    el("apiUrl").value = DEFAULT_API_URL;
    el("webUrl").value = DEFAULT_WEB_URL;
  }
}

async function extractFromActiveTab() {
  const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs && tabs[0];
  if (!activeTab || !activeTab.id) {
    showStatus("warn", "No active tab detected. Fill fields manually.");
    return;
  }

  try {
    const results = await extApi.scripting.executeScript({
      target: { tabId: activeTab.id },
      files: ["content/extractor.js"],
    });
    const data = results && results[0] && results[0].result;
    if (!data) {
      el("url").value = activeTab.url || "";
      el("title").value = activeTab.title || "";
      return;
    }

    extractedMeta.source = data.source || "manual";
    extractedMeta.external_id = data.external_id || null;
    el("sourceBadge").textContent = extractedMeta.source;

    el("title").value = data.title || "";
    el("company").value = data.company || "";
    el("location").value = data.location || "";
    el("work_format").value = data.work_format || "";
    el("salary_min").value = data.salary_min ?? "";
    el("salary_max").value = data.salary_max ?? "";
    el("currency").value = data.currency || "";
    el("url").value = data.url || activeTab.url || "";
    el("raw_description").value = data.raw_description || "";
  } catch (err) {
    el("url").value = activeTab.url || "";
    el("title").value = activeTab.title || "";
    showStatus(
      "warn",
      `Could not auto-extract from this page (${err.message || "restricted page"}). You can still paste details manually.`
    );
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  const submitBtn = el("submitBtn");
  submitBtn.disabled = true;
  submitBtn.textContent = "Saving...";

  const apiUrl = (el("apiUrl").value || DEFAULT_API_URL).replace(/\/+$/, "");
  const webUrl = (el("webUrl").value || DEFAULT_WEB_URL).replace(/\/+$/, "");
  try {
    await extApi.storage.local.set({ apiUrl, webUrl });
  } catch {
    // Ignore storage failures
  }

  const salaryMinRaw = el("salary_min").value.trim();
  const salaryMaxRaw = el("salary_max").value.trim();

  const payload = {
    source: extractedMeta.source,
    external_id: extractedMeta.external_id,
    url: el("url").value.trim() || null,
    company: el("company").value.trim(),
    title: el("title").value.trim(),
    location: el("location").value.trim() || null,
    work_format: el("work_format").value || null,
    salary_min: salaryMinRaw ? parseInt(salaryMinRaw, 10) : null,
    salary_max: salaryMaxRaw ? parseInt(salaryMaxRaw, 10) : null,
    currency: el("currency").value.trim() || null,
    raw_description: el("raw_description").value.trim(),
  };

  try {
    const resp = await fetch(`${apiUrl}/api/v1/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`HTTP ${resp.status}: ${errText}`);
    }

    const result = await resp.json();
    const vacancyId = result.vacancy && result.vacancy.id;
    const targetUrl = vacancyId ? `${webUrl}/vacancies/${vacancyId}` : webUrl;

    if (result.created) {
      showStatus(
        "ok",
        `Saved to JobVault! <a href="${targetUrl}" target="_blank" rel="noopener">Open workspace →</a>`
      );
    } else {
      showStatus(
        "warn",
        `Already tracked in JobVault (deduplicated). <a href="${targetUrl}" target="_blank" rel="noopener">Open workspace →</a>`
      );
    }
  } catch (err) {
    showStatus(
      "err",
      `Failed to reach JobVault at ${apiUrl}. Is Docker Compose running? (${err.message})`
    );
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Clip to JobVault";
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  await loadSavedEndpoints();
  await extractFromActiveTab();
  el("clipForm").addEventListener("submit", handleSubmit);
});

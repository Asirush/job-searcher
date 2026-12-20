// JobVault Clipper content extractor (Chrome & Firefox Manifest V3)
// Evaluates on the active tab via chrome.scripting.executeScript and returns a structured vacancy payload.

(() => {
  const textOf = (selectors, root = document) => {
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el && el.innerText && el.innerText.trim()) {
        return el.innerText.trim();
      }
    }
    return "";
  };

  const cleanText = (str) =>
    (str || "")
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const detectWorkFormat = (text) => {
    const lower = (text || "").toLowerCase();
    if (/(remote|удален|удалён|remote-first|work from home)/.test(lower)) return "remote";
    if (/(hybrid|гибрид)/.test(lower)) return "hybrid";
    if (/(on-site|onsite|в офисе|офис)/.test(lower)) return "onsite";
    return null;
  };

  const parseSalary = (raw) => {
    if (!raw) return { salary_min: null, salary_max: null, currency: null };
    const normalized = raw.replace(/\u00a0|\u202f/g, " ");
    let currency = null;
    if (/₽|RUB|руб/i.test(normalized)) currency = "RUB";
    else if (/₸|KZT|тг|тенге/i.test(normalized)) currency = "KZT";
    else if (/€|EUR/i.test(normalized)) currency = "EUR";
    else if (/£|GBP/i.test(normalized)) currency = "GBP";
    else if (/\$|USD/i.test(normalized)) currency = "USD";

    const matches = [...normalized.matchAll(/(\d[\d\s,.]{2,})\s*(k|к)?/gi)];
    const nums = matches
      .map((m) => {
        const digits = m[1].replace(/[^\d]/g, "");
        if (!digits) return null;
        let val = parseInt(digits, 10);
        if (m[2]) val *= 1000;
        return Number.isFinite(val) ? val : null;
      })
      .filter((n) => n !== null && n > 100);

    if (nums.length === 0) return { salary_min: null, salary_max: null, currency };
    if (nums.length === 1) return { salary_min: nums[0], salary_max: null, currency };
    return {
      salary_min: Math.min(nums[0], nums[1]),
      salary_max: Math.max(nums[0], nums[1]),
      currency,
    };
  };

  const parseJsonLdJobPosting = () => {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const s of scripts) {
      try {
        const parsed = JSON.parse(s.textContent || "");
        const items = Array.isArray(parsed) ? parsed : parsed["@graph"] || [parsed];
        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          const type = item["@type"];
          const isJob = type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"));
          if (isJob) return item;
        }
      } catch {
        // Ignore malformed JSON-LD blocks
      }
    }
    return null;
  };

  const extractLinkedIn = (url) => {
    const idMatch =
      url.match(/linkedin\.com\/jobs\/view\/(\d+)/i) ||
      url.match(/[?&]currentJobId=(\d+)/i);
    const title = textOf([
      ".job-details-jobs-unified-top-card__job-title h1",
      ".job-details-jobs-unified-top-card__job-title",
      ".jobs-unified-top-card__job-title",
      "h1.t-24",
      "h1",
    ]);
    const company = textOf([
      ".job-details-jobs-unified-top-card__company-name a",
      ".job-details-jobs-unified-top-card__company-name",
      ".jobs-unified-top-card__company-name a",
      ".jobs-unified-top-card__company-name",
    ]);
    const metaText = textOf([
      ".job-details-jobs-unified-top-card__primary-description-container",
      ".job-details-jobs-unified-top-card__tertiary-description-container",
      ".jobs-unified-top-card__bullet",
    ]);
    const salaryText = textOf([
      ".job-details-jobs-unified-top-card__job-insight--highlight",
      ".salary-main-rail__current-range",
      ".job-details-preferences-and-skills",
    ]);
    const rawDescription = cleanText(
      textOf([
        "#job-details",
        ".jobs-description-content__text",
        ".jobs-description__content",
        ".jobs-box__html-content",
      ])
    );

    const salary = parseSalary(salaryText || metaText);
    const locationPart = metaText ? metaText.split("·")[0].trim() : "";

    return {
      source: "linkedin",
      external_id: idMatch ? idMatch[1] : null,
      url,
      company: company || "",
      title: title || document.title,
      location: locationPart || null,
      work_format: detectWorkFormat(`${metaText} ${salaryText} ${rawDescription.slice(0, 600)}`),
      ...salary,
      raw_description: rawDescription,
    };
  };

  const extractHeadHunter = (url) => {
    const idMatch = url.match(/hh\.(?:ru|kz)\/vacancy\/(\d+)/i);
    const title = textOf([
      '[data-qa="vacancy-title"]',
      "h1.bloko-header-section-1",
      "h1",
    ]);
    const company = textOf([
      '[data-qa="vacancy-company-name"]',
      ".vacancy-company-name",
    ]);
    const salaryText = textOf([
      '[data-qa="vacancy-salary"]',
      '[data-qa="vacancy-salary-compensation-type-net"]',
      '[data-qa="vacancy-salary-compensation-type-gross"]',
    ]);
    const location = textOf([
      '[data-qa="vacancy-view-location"]',
      '[data-qa="vacancy-view-raw-address"]',
    ]);
    const workMode = textOf([
      '[data-qa="work-formats-text"]',
      '[data-qa="vacancy-view-employment-mode"]',
    ]);
    const rawDescription = cleanText(
      textOf([
        '[data-qa="vacancy-description"]',
        ".vacancy-description",
      ])
    );

    const skills = [...document.querySelectorAll('[data-qa="bloko-tag__text"], [data-qa="skills-element"]')]
      .map((el) => el.innerText.trim())
      .filter(Boolean);
    const descWithSkills = skills.length
      ? `${rawDescription}\n\nKey skills: ${[...new Set(skills)].join(", ")}`
      : rawDescription;

    return {
      source: "hh",
      external_id: idMatch ? idMatch[1] : null,
      url,
      company: company || "",
      title: title || document.title,
      location: location || null,
      work_format: detectWorkFormat(`${workMode} ${rawDescription.slice(0, 400)}`),
      ...parseSalary(salaryText),
      raw_description: descWithSkills,
    };
  };

  const extractGeneric = (url) => {
    const ld = parseJsonLdJobPosting();
    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute("content") || "";
    const ogSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") || "";

    const title =
      (ld && ld.title) ||
      textOf(["h1"]) ||
      ogTitle ||
      document.title;
    const company =
      (ld && ld.hiringOrganization && ld.hiringOrganization.name) ||
      ogSite ||
      window.location.hostname.replace(/^www\./, "");

    let rawDescription = "";
    if (ld && typeof ld.description === "string") {
      const tmp = document.createElement("div");
      tmp.innerHTML = ld.description;
      rawDescription = cleanText(tmp.innerText || tmp.textContent || "");
    }
    if (!rawDescription) {
      rawDescription = cleanText(
        textOf(["main", "article", '[role="main"]', "body"]).slice(0, 15000)
      );
    }

    const baseSalary = ld?.baseSalary?.value || {};
    const salaryMin = Number.isFinite(Number(baseSalary.minValue)) ? Number(baseSalary.minValue) : null;
    const salaryMax = Number.isFinite(Number(baseSalary.maxValue)) ? Number(baseSalary.maxValue) : null;
    const currency = ld?.baseSalary?.currency || null;

    const location =
      ld?.jobLocation?.address?.addressLocality ||
      ld?.jobLocation?.address?.addressCountry ||
      null;

    return {
      source: "manual",
      external_id: null,
      url,
      company: company || "",
      title: title || "",
      location,
      work_format: detectWorkFormat(`${ld?.jobLocationType || ""} ${rawDescription.slice(0, 600)}`),
      salary_min: salaryMin,
      salary_max: salaryMax,
      currency,
      raw_description: rawDescription,
    };
  };

  const href = window.location.href;
  const host = window.location.hostname.toLowerCase();

  if (host.includes("linkedin.com")) {
    return extractLinkedIn(href);
  }
  if (/(^|\.)hh\.(ru|kz)$/.test(host)) {
    return extractHeadHunter(href);
  }
  return extractGeneric(href);
})();

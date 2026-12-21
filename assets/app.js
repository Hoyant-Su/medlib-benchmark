(function () {
  let exclusionData = {
    excluded_entities: new Set(),
    excluded_nct_hashes: new Set(),
    entity_count: 0,
    nct_count: 0,
  };

  async function sha256Prefix12(str) {
    const buf = new TextEncoder().encode(str);
    const digest = await crypto.subtle.digest("SHA-256", buf);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return hex.slice(0, 12);
  }

  async function loadExclusions() {
    try {
      const resp = await fetch("data/ood_exclusions.json");
      const data = await resp.json();
      exclusionData.excluded_entities = new Set(data.excluded_entities || []);
      exclusionData.excluded_nct_hashes = new Set(data.excluded_nct_sha256_12 || []);
      exclusionData.entity_count = data.entity_count || 0;
      exclusionData.nct_count = data.nct_count || 0;
      const statsEl = document.getElementById("registry-stats");
      if (statsEl) {
        statsEl.textContent = `${exclusionData.entity_count} In-Domain entities & ${exclusionData.nct_count.toLocaleString()} indexed NCT protocols`;
      }
    } catch (e) {
      const statsEl = document.getElementById("registry-stats");
      if (statsEl) statsEl.textContent = "In-Domain exclusion registry";
    }
  }

  async function checkOverlap(rawText) {
    const tokens = rawText
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const hits = [];
    const nctMatches = rawText.toUpperCase().match(/\bNCT\d{8}\b/g) || [];
    const checkedNcts = new Set();

    for (const nct of nctMatches) {
      if (checkedNcts.has(nct)) continue;
      checkedNcts.add(nct);
      const h12 = await sha256Prefix12(nct);
      if (exclusionData.excluded_nct_hashes.has(h12)) {
        hits.push(`${nct} (already in In-Domain trial registry)`);
      }
    }

    for (const tok of tokens) {
      const norm = tok.toLowerCase().replace(/[^a-z0-9_ -]/g, "").trim();
      if (!norm || /^nct\d{8}$/.test(norm)) continue;
      const snake = norm.replace(/[\s-]+/g, "_");
      if (exclusionData.excluded_entities.has(norm) || exclusionData.excluded_entities.has(snake)) {
        hits.push(`${tok} (already in In-Domain entity/drug registry)`);
      }
    }
    return { tokensCount: tokens.length + checkedNcts.size, hits };
  }

  function renderCheckResult(el, res) {
    if (!el) return;
    if (res.tokensCount === 0) {
      el.className = "check-result";
      el.innerHTML = "";
      return;
    }
    if (res.hits.length > 0) {
      el.className = "check-result check-warn";
      el.innerHTML =
        "<strong>In-Domain Overlap Detected:</strong> " +
        res.hits.map((x) => `<code>${escapeHtml(x)}</code>`).join(", ") +
        ". Please use an unseen drug, guideline rule, or clinical trial protocol so the case remains strictly OOD.";
    } else {
      el.className = "check-result check-ok";
      el.innerHTML =
        "<strong>Clear:</strong> No overlap detected against the In-Domain entity and NCT registries.";
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function buildPayload() {
    const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
    return {
      submission_id: `MEDLIB-SUB-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${rand}`,
      submitted_at_utc: new Date().toISOString(),
      schema_version: "medlib-open-call-v1",
      contributor: {
        name: document.getElementById("f-name").value.trim(),
        affiliation: document.getElementById("f-affiliation").value.trim(),
        email: document.getElementById("f-email").value.trim(),
        profile: document.getElementById("f-profile").value.trim(),
      },
      case: {
        domain: document.getElementById("f-domain").value.trim(),
        category: document.getElementById("f-category").value.trim(),
        entities_and_ncts: document.getElementById("f-entities").value.trim(),
        vignette: document.getElementById("f-vignette").value.trim(),
        authoritative_sources: document.getElementById("f-sources").value.trim(),
        question_and_ground_truth: document.getElementById("f-answer").value.trim(),
        complete_verifier: document.getElementById("f-verifier").value.trim(),
        verification_rationale: document.getElementById("f-rationale").value.trim(),
        frontier_model_failure: document.getElementById("f-failure").value.trim(),
      },
      attestations: {
        zero_real_patient_phi: document.getElementById("c-nophi").checked,
        confidentiality_and_weekly_pruning: document.getElementById("c-private").checked,
      },
    };
  }

  function validatePayload(p) {
    const errs = [];
    if (!p.contributor.name) errs.push("Full name is required.");
    if (!p.contributor.affiliation) errs.push("Affiliation is required.");
    if (!p.contributor.email || !p.contributor.email.includes("@")) errs.push("Valid email is required.");
    if (!p.case.domain) errs.push("Domain / specialty is required.");
    if (!p.case.category) errs.push("Primary focus is required.");
    if (!p.case.entities_and_ncts) errs.push("Key drugs / entities / NCT IDs are required for OOD verification.");
    if (p.case.vignette.length < 40) errs.push("Case vignette is too short (please include full clinical/biomedical details).");
    if (p.case.authoritative_sources.length < 15) errs.push("Please provide explicit authoritative public source(s).");
    if (p.case.question_and_ground_truth.length < 20) errs.push("Please provide both the question and unambiguous ground truth answer.");
    if (p.case.complete_verifier.length < 30) errs.push("A complete verifier specifying how to check correctness is required.");
    if (p.case.verification_rationale.length < 20) errs.push("Please provide the verification rationale.");
    if (!p.attestations.zero_real_patient_phi) errs.push("You must confirm zero real patient PHI.");
    if (!p.attestations.confidentiality_and_weekly_pruning) errs.push("You must acknowledge confidentiality and weekly quality screening.");
    return errs;
  }

  function downloadJson(payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${payload.submission_id.toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadExclusions();

    const quickInput = document.getElementById("quick-check-input");
    const quickBtn = document.getElementById("quick-check-btn");
    const quickRes = document.getElementById("quick-check-result");

    const runQuick = async () => {
      const res = await checkOverlap(quickInput.value);
      renderCheckResult(quickRes, res);
    };
    quickBtn.addEventListener("click", runQuick);
    quickInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); runQuick(); }
    });

    const entitiesInput = document.getElementById("f-entities");
    const formOodStatus = document.getElementById("form-ood-status");
    let timer = null;
    entitiesInput.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const res = await checkOverlap(entitiesInput.value);
        renderCheckResult(formOodStatus, res);
      }, 250);
    });

    const feedback = document.getElementById("submit-feedback");
    const form = document.getElementById("submission-form");
    const dlBtn = document.getElementById("download-json-btn");

    dlBtn.addEventListener("click", () => {
      const payload = buildPayload();
      const errs = validatePayload(payload);
      if (errs.length) {
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML = "<strong>Please fix before downloading:</strong><br>" + errs.map(escapeHtml).join("<br>");
        return;
      }
      downloadJson(payload);
      feedback.className = "submit-feedback check-ok";
      feedback.innerHTML = `Downloaded <code>${escapeHtml(payload.submission_id.toLowerCase())}.json</code>.`;
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (document.getElementById("hp-website").value) return;

      const payload = buildPayload();
      const errs = validatePayload(payload);
      if (errs.length) {
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML = "<strong>Validation Error:</strong><br>" + errs.map(escapeHtml).join("<br>");
        return;
      }

      const ood = await checkOverlap(payload.case.entities_and_ncts + "\n" + payload.case.authoritative_sources);
      renderCheckResult(formOodStatus, ood);
      if (ood.hits.length > 0) {
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML =
          "<strong>Blocked by OOD Overlap Guard:</strong> One or more entities or NCT IDs already exist in our In-Domain registry. Please replace them with unseen targets before submitting.";
        return;
      }

      const cfg = window.MEDLIB_CONFIG || {};
      const btn = document.getElementById("submit-btn");
      btn.disabled = true;
      btn.textContent = "Submitting...";

      try {
        if (cfg.SUBMISSION_ENDPOINT) {
          const resp = await fetch(cfg.SUBMISSION_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const data = await resp.json().catch(() => ({}));
          const receipt = data.submission_id || payload.submission_id;
          feedback.className = "submit-feedback check-ok";
          feedback.innerHTML =
            `<strong>Private Submission Received!</strong> Receipt ID: <code>${escapeHtml(receipt)}</code>. ` +
            `Your case has been stored in our private evaluation vault and queued for weekly screening.`;
          form.reset();
        } else {
          downloadJson(payload);
          const mailto = `mailto:${encodeURIComponent(cfg.PRIVATE_INTAKE_EMAIL || "hysu24@m.fudan.edu.cn")}?subject=${encodeURIComponent(`[MedLib Private Submission] ${payload.submission_id}`)}&body=${encodeURIComponent(`Hi MedLib Team,\n\nAttached is my validated private benchmark submission JSON (${payload.submission_id.toLowerCase()}.json).\n\nContributor: ${payload.contributor.name} (${payload.contributor.affiliation})\nDomain: ${payload.case.domain}\nCategory: ${payload.case.category}\n`)}`;
          const extraBtn = cfg.PRIVATE_FORM_FALLBACK_URL
            ? ` or upload directly via our <a href="${escapeHtml(cfg.PRIVATE_FORM_FALLBACK_URL)}" target="_blank" rel="noopener">Private Upload Form</a>`
            : "";
          feedback.className = "submit-feedback check-ok";
          feedback.innerHTML =
            `<strong>Validated &amp; Packaged (<code>${escapeHtml(payload.submission_id)}</code>)!</strong><br>` +
            `Your JSON package has been downloaded automatically. To keep all cases 100% off GitHub, please attach ` +
            `<code>${escapeHtml(payload.submission_id.toLowerCase())}.json</code> via <a href="${mailto}">Private Intake Email (${escapeHtml(cfg.PRIVATE_INTAKE_EMAIL)})</a>${extraBtn}.`;
        }
      } catch (err) {
        downloadJson(payload);
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML =
          `<strong>Direct relay unavailable (${escapeHtml(err.message)}).</strong> Your validated package <code>${escapeHtml(payload.submission_id.toLowerCase())}.json</code> was downloaded locally—please email it privately to <code>${escapeHtml(cfg.PRIVATE_INTAKE_EMAIL || "hysu24@m.fudan.edu.cn")}</code>.`;
      } finally {
        btn.disabled = false;
        btn.textContent = "Validate & Submit Privately";
      }
    });
  });
})();

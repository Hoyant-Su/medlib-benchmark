(function () {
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
        provenance_type: document.getElementById("f-origin").value.trim(),
        provenance_detail: document.getElementById("f-origin-detail").value.trim(),
        original_open_source_item: document.getElementById("f-original-item").value.trim(),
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
    if (!p.case.category) errs.push("Clinical area is required.");
    if (!p.case.entities_and_ncts) errs.push("Key drugs, entities, or protocol IDs are required.");
    if (!p.case.provenance_type) errs.push("Case provenance / origin is required.");
    if (!p.case.provenance_detail) errs.push("Please specify the origin details (private or source dataset).");
    if (p.case.provenance_type === "secondary_open_source" && p.case.original_open_source_item.length < 15) {
      errs.push("For secondary reconstructions from an open source dataset, please attach the source dataset and original item.");
    }
    if (p.case.vignette.length < 40) errs.push("Case vignette is too short.");
    if (p.case.authoritative_sources.length < 15) errs.push("Please provide explicit public sources.");
    if (p.case.question_and_ground_truth.length < 20) errs.push("Please provide both the question and verifiable answer.");
    if (p.case.complete_verifier.length < 30) errs.push("A complete verifier specifying how to check correctness is required.");
    if (p.case.verification_rationale.length < 20) errs.push("Please provide the verification rationale.");
    if (!p.attestations.zero_real_patient_phi) errs.push("Please confirm the submission contains no patient privacy data.");
    if (!p.attestations.confidentiality_and_weekly_pruning) errs.push("Please acknowledge confidentiality and weekly quality screening.");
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
    const feedback = document.getElementById("submit-feedback");
    const form = document.getElementById("submission-form");
    const dlBtn = document.getElementById("download-json-btn");

    dlBtn.addEventListener("click", () => {
      const payload = buildPayload();
      const errs = validatePayload(payload);
      if (errs.length) {
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML = "<strong>Please complete required fields:</strong><br>" + errs.map(escapeHtml).join("<br>");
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
            `<strong>Private Submission Received.</strong> Receipt ID: <code>${escapeHtml(receipt)}</code>. ` +
            `Your case has been stored in our private evaluation vault and queued for weekly screening.`;
          form.reset();
        } else {
          downloadJson(payload);
          const mailto = `mailto:${encodeURIComponent(cfg.PRIVATE_INTAKE_EMAIL || "hysu24@m.fudan.edu.cn")}?subject=${encodeURIComponent(`[MedLib Private Submission] ${payload.submission_id}`)}&body=${encodeURIComponent(`Hi MedLib Team,\n\nAttached is my validated private benchmark submission JSON (${payload.submission_id.toLowerCase()}.json).\n\nContributor: ${payload.contributor.name} (${payload.contributor.affiliation})\nDomain: ${payload.case.domain}\nArea: ${payload.case.category}\n`)}`;
          const extraBtn = cfg.PRIVATE_FORM_FALLBACK_URL
            ? ` or upload directly via our <a href="${escapeHtml(cfg.PRIVATE_FORM_FALLBACK_URL)}" target="_blank" rel="noopener">Private Upload Form</a>`
            : "";
          feedback.className = "submit-feedback check-ok";
          feedback.innerHTML =
            `<strong>Validated and Packaged (<code>${escapeHtml(payload.submission_id)}</code>).</strong><br>` +
            `Your JSON package has been downloaded automatically. Please attach ` +
            `<code>${escapeHtml(payload.submission_id.toLowerCase())}.json</code> via <a href="${mailto}">Private Intake Email (${escapeHtml(cfg.PRIVATE_INTAKE_EMAIL)})</a>${extraBtn}.`;
        }
      } catch (err) {
        downloadJson(payload);
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML =
          `<strong>Direct relay unavailable (${escapeHtml(err.message)}).</strong> Your validated package <code>${escapeHtml(payload.submission_id.toLowerCase())}.json</code> was downloaded locally. Please send it privately to <code>${escapeHtml(cfg.PRIVATE_INTAKE_EMAIL || "hysu24@m.fudan.edu.cn")}</code>.`;
      } finally {
        btn.disabled = false;
        btn.textContent = "Validate and Submit Privately";
      }
    });
  });
})();

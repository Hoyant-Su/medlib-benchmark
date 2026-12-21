(function () {
  const MAX_ZIP_BYTES = 25 * 1024 * 1024;
  let currentZipState = null;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function toHex(buf) {
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function parseZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 22 || view.getUint32(0, true) !== 0x04034b50) {
      throw new Error("Invalid ZIP header. Please upload a standard .zip archive.");
    }

    // Locate End of Central Directory signature (0x06054b50)
    const minOff = Math.max(0, bytes.length - 65557);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) {
      throw new Error("Corrupted ZIP archive: central directory record missing.");
    }

    const totalEntries = view.getUint16(eocd + 10, true);
    const cdSize = view.getUint32(eocd + 12, true);
    const cdOffset = view.getUint32(eocd + 16, true);
    if (cdOffset + cdSize > bytes.length) {
      throw new Error("Corrupted ZIP archive: central directory bounds exceeded.");
    }

    const decoder = new TextDecoder("utf-8", { fatal: false });
    const entries = [];
    let pos = cdOffset;
    for (let i = 0; i < totalEntries && pos + 46 <= bytes.length; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const rawName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      const cleanName = rawName.replace(/\\/g, "/").replace(/^\.\//, "");
      if (cleanName && !cleanName.startsWith("__MACOSX/") && !cleanName.endsWith("/.DS_Store")) {
        entries.push(cleanName);
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  function evaluateArchive(entries, provenanceType) {
    const lower = entries.map((e) => e.toLowerCase());
    const hasFile = (suffix) => lower.some((e) => e === suffix || e.endsWith(`/${suffix}`));
    const hasDir = (dirName) => lower.some((e) => e.startsWith(`${dirName}/`) || e.includes(`/${dirName}/`));

    const checks = [
      { label: "metadata.json", ok: hasFile("metadata.json"), required: true },
      { label: "prompt.md", ok: hasFile("prompt.md"), required: true },
      { label: "ground_truth.json", ok: hasFile("ground_truth.json"), required: true },
      { label: "verifier/verify.py", ok: hasFile("verifier/verify.py"), required: true },
      { label: "sources/", ok: hasDir("sources"), required: true },
    ];

    if (provenanceType === "secondary_open_source") {
      checks.push({
        label: "provenance/original_item.json",
        ok: hasFile("provenance/original_item.json"),
        required: true,
      });
    }

    return checks;
  }

  async function inspectZipFile(file) {
    if (!file) return null;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      throw new Error("Please select a .zip archive file.");
    }
    if (file.size === 0) {
      throw new Error("The selected .zip file is empty.");
    }
    if (file.size > MAX_ZIP_BYTES) {
      throw new Error(`Archive exceeds the 25 MB limit (${formatBytes(file.size)}).`);
    }

    const buf = await file.arrayBuffer();
    const entries = parseZipEntries(buf);
    let sha256 = "unavailable";
    if (window.crypto && window.crypto.subtle) {
      const digest = await window.crypto.subtle.digest("SHA-256", buf);
      sha256 = toHex(digest);
    }

    return {
      file,
      filename: file.name,
      size_bytes: file.size,
      sha256,
      entries,
    };
  }

  function renderZipInspection() {
    const box = document.getElementById("zip-inspect");
    if (!currentZipState) {
      box.className = "zip-inspect";
      box.innerHTML = "";
      return;
    }

    if (currentZipState.error) {
      box.className = "zip-inspect check-warn";
      box.innerHTML = `<strong>Archive Error:</strong> ${escapeHtml(currentZipState.error)}`;
      return;
    }

    const provenanceType = document.getElementById("f-origin").value.trim();
    const checks = evaluateArchive(currentZipState.entries, provenanceType);
    const missing = checks.filter((c) => c.required && !c.ok);
    const tags = checks
      .map((c) => `<span class="${c.ok ? "zip-tag-ok" : "zip-tag-miss"}">${c.ok ? "OK" : "MISSING"}: ${escapeHtml(c.label)}</span>`)
      .join("");

    box.className = missing.length ? "zip-inspect check-warn" : "zip-inspect check-ok";
    box.innerHTML =
      `<div class="zip-file-meta">` +
      `<span><strong>${escapeHtml(currentZipState.filename)}</strong> · ${escapeHtml(formatBytes(currentZipState.size_bytes))} · ${currentZipState.entries.length} entries</span>` +
      `<span>SHA-256: <code>${escapeHtml(currentZipState.sha256.slice(0, 16))}...</code></span>` +
      `</div>` +
      `<div class="zip-checklist">${tags}</div>`;
  }

  function buildManifest() {
    const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
    return {
      submission_id: `MEDLIB-SUB-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${rand}`,
      submitted_at_utc: new Date().toISOString(),
      schema_version: "medlib-open-call-zip-v2",
      contributor: {
        name: document.getElementById("f-name").value.trim(),
        affiliation: document.getElementById("f-affiliation").value.trim(),
        email: document.getElementById("f-email").value.trim(),
        profile: document.getElementById("f-profile").value.trim(),
      },
      case_metadata: {
        domain: document.getElementById("f-domain").value.trim(),
        category: document.getElementById("f-category").value.trim(),
        entities_and_ncts: document.getElementById("f-entities").value.trim(),
        provenance_type: document.getElementById("f-origin").value.trim(),
        provenance_detail: document.getElementById("f-origin-detail").value.trim(),
      },
      archive: currentZipState && !currentZipState.error ? {
        filename: currentZipState.filename,
        size_bytes: currentZipState.size_bytes,
        sha256: currentZipState.sha256,
        entry_count: currentZipState.entries.length,
        entries: currentZipState.entries.slice(0, 200),
      } : null,
      attestations: {
        zero_real_patient_phi: document.getElementById("c-nophi").checked,
        confidentiality_and_weekly_pruning: document.getElementById("c-private").checked,
      },
    };
  }

  function validateManifest(m) {
    const errs = [];
    if (!m.contributor.name) errs.push("Full name is required.");
    if (!m.contributor.affiliation) errs.push("Affiliation is required.");
    if (!m.contributor.email || !m.contributor.email.includes("@")) errs.push("Valid email is required.");
    if (!m.contributor.profile) errs.push("Homepage / GitHub / ORCID is required.");
    if (!m.case_metadata.domain) errs.push("Domain / specialty is required.");
    if (!m.case_metadata.category) errs.push("Clinical area is required.");
    if (!m.case_metadata.entities_and_ncts) errs.push("Key drugs, entities, or protocol IDs are required.");
    if (!m.case_metadata.provenance_type) errs.push("Case provenance / origin is required.");
    if (!m.case_metadata.provenance_detail) errs.push("Origin details are required.");

    if (!currentZipState) {
      errs.push("Please upload a .zip case package.");
    } else if (currentZipState.error) {
      errs.push(currentZipState.error);
    } else {
      const checks = evaluateArchive(currentZipState.entries, m.case_metadata.provenance_type);
      const missing = checks.filter((c) => c.required && !c.ok).map((c) => c.label);
      if (missing.length) {
        errs.push(`ZIP archive is missing required paths: ${missing.join(", ")}.`);
      }
    }

    if (!m.attestations.zero_real_patient_phi) errs.push("Please confirm the submission relies exclusively on public, anonymized, or synthetic data.");
    if (!m.attestations.confidentiality_and_weekly_pruning) errs.push("Please acknowledge confidentiality and weekly quality screening.");
    return errs;
  }

  function downloadManifest(manifest) {
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${manifest.submission_id.toLowerCase()}_manifest.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const feedback = document.getElementById("submit-feedback");
    const form = document.getElementById("submission-form");
    const dlBtn = document.getElementById("download-json-btn");
    const zipInput = document.getElementById("f-zip");
    const dropzone = document.getElementById("zip-dropzone");
    const originSel = document.getElementById("f-origin");

    async function handleFile(file) {
      if (!file) {
        currentZipState = null;
        renderZipInspection();
        return;
      }
      try {
        currentZipState = await inspectZipFile(file);
      } catch (err) {
        currentZipState = { error: err.message || "Failed to read .zip archive." };
      }
      renderZipInspection();
    }

    zipInput.addEventListener("change", () => {
      handleFile(zipInput.files && zipInput.files[0]);
    });

    originSel.addEventListener("change", () => {
      renderZipInspection();
    });

    ["dragenter", "dragover"].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add("is-dragover");
      });
    });

    ["dragleave", "drop"].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.remove("is-dragover");
      });
    });

    dropzone.addEventListener("drop", (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) {
        const dt = new DataTransfer();
        dt.items.add(file);
        zipInput.files = dt.files;
        handleFile(file);
      }
    });

    dlBtn.addEventListener("click", () => {
      const manifest = buildManifest();
      const errs = validateManifest(manifest);
      if (errs.length) {
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML = "<strong>Please complete required fields:</strong><br>" + errs.map(escapeHtml).join("<br>");
        return;
      }
      downloadManifest(manifest);
      feedback.className = "submit-feedback check-ok";
      feedback.innerHTML = `Downloaded <code>${escapeHtml(manifest.submission_id.toLowerCase())}_manifest.json</code>.`;
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (document.getElementById("hp-website").value) return;

      const manifest = buildManifest();
      const errs = validateManifest(manifest);
      if (errs.length) {
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML = "<strong>Validation Error:</strong><br>" + errs.map(escapeHtml).join("<br>");
        return;
      }

      const cfg = window.MEDLIB_CONFIG || {};
      const btn = document.getElementById("submit-btn");
      btn.disabled = true;
      btn.textContent = "Uploading Archive...";

      try {
        if (cfg.SUBMISSION_ENDPOINT) {
          const fd = new FormData();
          fd.append("manifest", JSON.stringify(manifest));
          fd.append("archive", currentZipState.file, `${manifest.submission_id.toLowerCase()}.zip`);
          const resp = await fetch(cfg.SUBMISSION_ENDPOINT, {
            method: "POST",
            body: fd,
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const data = await resp.json().catch(() => ({}));
          const receipt = data.submission_id || manifest.submission_id;
          feedback.className = "submit-feedback check-ok";
          feedback.innerHTML =
            `<strong>Private Archive Received.</strong> Receipt ID: <code>${escapeHtml(receipt)}</code>. ` +
            `Your .zip package has been stored in our private evaluation vault and queued for weekly screening.`;
          form.reset();
          currentZipState = null;
          renderZipInspection();
        } else {
          downloadManifest(manifest);
          const manifestFile = `${manifest.submission_id.toLowerCase()}_manifest.json`;
          const mailto = `mailto:${encodeURIComponent(cfg.PRIVATE_INTAKE_EMAIL || "hysu24@m.fudan.edu.cn")}?subject=${encodeURIComponent(`[MedLib Private Submission] ${manifest.submission_id}`)}&body=${encodeURIComponent(`Hi MedLib Team,\n\nAttached are my validated submission manifest (${manifestFile}) and case archive (${currentZipState.filename}, SHA-256: ${currentZipState.sha256}).\n\nContributor: ${manifest.contributor.name} (${manifest.contributor.affiliation})\nProfile: ${manifest.contributor.profile}\nDomain: ${manifest.case_metadata.domain}\nProvenance: ${manifest.case_metadata.provenance_type}\n`)}`;
          const extraBtn = cfg.PRIVATE_FORM_FALLBACK_URL
            ? ` or upload directly via our <a href="${escapeHtml(cfg.PRIVATE_FORM_FALLBACK_URL)}" target="_blank" rel="noopener">Private Upload Form</a>`
            : "";
          feedback.className = "submit-feedback check-ok";
          feedback.innerHTML =
            `<strong>Archive Validated (<code>${escapeHtml(manifest.submission_id)}</code>).</strong><br>` +
            `Your manifest <code>${escapeHtml(manifestFile)}</code> has been downloaded automatically. Please attach both <code>${escapeHtml(manifestFile)}</code> and <code>${escapeHtml(currentZipState.filename)}</code> via <a href="${mailto}">Private Intake Email (${escapeHtml(cfg.PRIVATE_INTAKE_EMAIL)})</a>${extraBtn}.`;
        }
      } catch (err) {
        downloadManifest(manifest);
        feedback.className = "submit-feedback check-warn";
        feedback.innerHTML =
          `<strong>Direct relay unavailable (${escapeHtml(err.message)}).</strong> Your manifest <code>${escapeHtml(manifest.submission_id.toLowerCase())}_manifest.json</code> was downloaded locally. Please send both the manifest and <code>${escapeHtml(currentZipState.filename)}</code> privately to <code>${escapeHtml(cfg.PRIVATE_INTAKE_EMAIL || "hysu24@m.fudan.edu.cn")}</code>.`;
      } finally {
        btn.disabled = false;
        btn.textContent = "Validate and Submit Archive Privately";
      }
    });
  });
})();

// Private submission relay configuration.
// NEVER place any Hugging Face write token or secret in this public file.
// Submissions are posted directly to our private Cloudflare Worker relay,
// which writes atomically into the private Hugging Face dataset repository.
window.MEDLIB_CONFIG = {
  SUBMISSION_ENDPOINT: "https://medlib-intake.hoyant-su.workers.dev",
  PRIVATE_INTAKE_EMAIL: "hysu24@m.fudan.edu.cn",
  PRIVATE_FORM_FALLBACK_URL: ""
};

// Private submission relay configuration.
// NEVER place any Hugging Face write token or secret in this public file.
// Once your private Cloudflare Worker (writing to Hoyant-Su/medlib-benchmark-submissions-private)
// or private Formspree/Tally webhook endpoint is deployed, set SUBMISSION_ENDPOINT below.
window.MEDLIB_CONFIG = {
  SUBMISSION_ENDPOINT: "",
  PRIVATE_INTAKE_EMAIL: "hysu24@m.fudan.edu.cn",
  PRIVATE_FORM_FALLBACK_URL: ""
};

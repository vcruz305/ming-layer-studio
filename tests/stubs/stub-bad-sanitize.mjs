// Validation stubs for the corpus tests (NOT product code). Used only via MLS_SANITIZE_MODULE.
export function sanitizeSvgMarkup(markup) {
  return markup; // known-bad: identity. Corpus test MUST fail on this.
}

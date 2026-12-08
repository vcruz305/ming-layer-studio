// Brand, model and documentation links. Change REPO_URL before launch.

/** TODO(launch): replace with the public repository URL. */
export const REPO_URL = 'https://github.com/your-org/ming-layer-studio';

export const DOCS_API_URL = `${REPO_URL}/blob/main/docs/api.md`;
export const DOCS_README_URL = `${REPO_URL}#readme`;

export const DESIGN_MODEL = 'inclusionAI/Ming-Image-0.2-Design';
export const LAYER_MODEL = 'inclusionAI/Ming-Image-0.2-Design-Layer';
export const DESIGN_MODEL_URL = 'https://huggingface.co/inclusionAI/Ming-Image-0.2-Design';
export const LAYER_MODEL_URL = 'https://huggingface.co/inclusionAI/Ming-Image-0.2-Design-Layer';

export const PROJECT_NAME = 'Ming Layer Studio';
export const TAGLINE = 'Your images. Your layers. Your hardware.';
export const AFFILIATION_NOTICE = 'Independent community project. Not affiliated with inclusionAI or Google.';
export const LICENSE_NOTICE = 'Released under the MIT License.';

/** Example endpoints only. Never hard-code a private host. */
export const EXAMPLE_ENDPOINTS = {
  local: 'http://127.0.0.1:8091/v1',
  lan: 'http://192.168.1.100:8091/v1',
  remote: 'https://ming.example.com/v1',
} as const;

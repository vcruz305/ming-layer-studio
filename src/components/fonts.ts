// System font stacks only: no remote fonts are loaded.
export const SYSTEM_FONT_FAMILIES: readonly { label: string; value: string }[] = [
  { label: 'System UI', value: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { label: 'Sans (Arial / Helvetica)', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Serif (Georgia)', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Serif (Times New Roman)', value: '"Times New Roman", Times, serif' },
  { label: 'Trebuchet MS', value: '"Trebuchet MS", Helvetica, sans-serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Impact (display)', value: 'Impact, "Arial Narrow Bold", sans-serif' },
  { label: 'Monospace', value: 'ui-monospace, Menlo, Consolas, "Courier New", monospace' },
];

export const FONT_WEIGHTS: readonly number[] = [300, 400, 500, 600, 700, 800, 900];

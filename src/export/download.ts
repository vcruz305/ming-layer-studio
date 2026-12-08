// Browser download helper (owner A5).
import { downloadFileName } from './names';

/** Anchor-click download via an object URL. The URL is revoked after the click has been dispatched. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = downloadFileName(filename, 'download');
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers (Firefox) still need the URL briefly after click(); a timer is safer than revoking inline.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

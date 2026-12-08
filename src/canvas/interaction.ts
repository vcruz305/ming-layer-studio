// Tracks the space bar so pan can be used from any canvas tool (owner A3).
let spaceHeld = false;

export function isSpaceHeld(): boolean {
  return spaceHeld;
}

function isEditable(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
}

/** Installs window listeners; returns the cleanup function. */
export function trackSpaceKey(): () => void {
  const down = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || isEditable(e.target)) return;
    spaceHeld = true;
    e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    if (e.code === 'Space') spaceHeld = false;
  };
  const blur = () => {
    spaceHeld = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    spaceHeld = false;
  };
}

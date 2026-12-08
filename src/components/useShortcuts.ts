import { useEffect } from 'react';
import { useStudio } from '../state/store';
import { runExport } from './exportActions';
import { fitActiveViewport } from './viewport';
import { useUi } from './ui-store';

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

/** Global shortcuts. Ignored while typing in a field or while a dialog is open (except undo/redo/save). */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const st = useStudio.getState();
      const ui = useUi.getState();

      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault();
          st.undo();
        } else if ((k === 'z' && e.shiftKey) || k === 'y') {
          e.preventDefault();
          st.redo();
        } else if (k === 'd' && st.selectedId) {
          e.preventDefault();
          st.duplicateLayer(st.selectedId);
        } else if (k === 's') {
          e.preventDefault();
          if (st.doc) void runExport('save-project');
        }
        return;
      }

      if (ui.dialog) return;

      switch (e.key) {
        case 'Delete':
        case 'Backspace': {
          const layer = st.doc?.layers.find((l) => l.id === st.selectedId);
          if (!layer || layer.locked) return;
          e.preventDefault();
          st.removeLayer(layer.id);
          break;
        }
        case 'v':
        case 'V':
          st.setMode('edit');
          break;
        case 'b':
        case 'B':
          st.setMode('decompose');
          ui.setDecomposeSub('bbox');
          break;
        case 'e':
        case 'E':
          if (st.doc) st.setView({ exploded: st.view.exploded > 0 ? 0 : 1 });
          break;
        case '0':
          if (st.doc) fitActiveViewport();
          break;
        case 'Escape':
          if (st.selectedId) st.select(null);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

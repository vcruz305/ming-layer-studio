import { useStudio } from '../state/store';
import { Icon } from './icons';
import { Button, Notice, cx } from './ui';
import { useUi } from './ui-store';

/** True when the open project is a bundled, precomputed demo (its layers were produced ahead of time). */
export function useIsDemo(): boolean {
  return useStudio((s) => s.doc?.meta.demo === true);
}

/** Small status chip. Shown wherever a demo's data is on screen so it is never mistaken for a live result. */
export function PrecomputedBadge({ className }: { className?: string }) {
  return (
    <span
      title="Precomputed with Ming on local hardware. The layers were produced ahead of time; no live generation ran."
      className={cx(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-violet/40 bg-violet/15 px-2 text-[11px] font-semibold text-violet-200 whitespace-nowrap',
        className,
      )}
    >
      <Icon name="sparkle" className="h-3 w-3" />
      Precomputed demo
    </span>
  );
}

/** Replaces the live-run controls of a panel when the open project is a demo. */
export function DemoRunNotice({ action }: { action: string }) {
  const openDialog = useUi((s) => s.openDialog);
  return (
    <Notice
      tone="info"
      title="Precomputed demo"
      action={
        <Button size="sm" onClick={() => openDialog('connection')}>
          <Icon name="plug" /> Connect Your Local AI
        </Button>
      }
    >
      This project’s layers were generated ahead of time with Ming on local hardware. Nothing runs live here. Connect a local endpoint to {action} live.
    </Notice>
  );
}

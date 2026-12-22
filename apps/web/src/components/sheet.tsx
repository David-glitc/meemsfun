"use client";

import { type ReactNode, useCallback, useId } from "react";
import { currentWait, useWait } from "@/lib/waiting";

type SheetProps = {
  readonly title: string;
  /** Leave it out for a step that has to be finished: then nothing dismisses the sheet. */
  readonly onClose?: () => void;
  readonly children: ReactNode;
  readonly wide?: boolean;
};

/**
 * A modal built on the native dialog: focus trap, Escape and focus return come from the browser.
 * Render it to open it. The ref callback opens on mount and closes on unmount, so no effect.
 * It closes while a signature is needed, so the approval is not hidden, then comes back as it was.
 */
export function Sheet({ title, onClose, children, wide = false }: SheetProps): ReactNode {
  const titleId = useId();
  const aside = useWait() !== null;
  const open = useCallback(
    (dialog: HTMLDialogElement | null) => {
      if (dialog && !dialog.open && !aside) {
        dialog.showModal();
      }
      return () => dialog?.close();
    },
    [aside],
  );

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click on the backdrop; Escape is the keyboard route
    <dialog
      ref={open}
      className="sheet"
      data-wide={wide}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onClose={(event) => {
        // Browsers let a second Escape through, so a sheet that must stay opens itself again.
        const dialog = event.currentTarget;
        if (!onClose && dialog.isConnected && !dialog.open && currentWait() === null) {
          dialog.showModal();
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          {onClose && (
            <button
              type="button"
              className="btn btn-small btn-quiet"
              onClick={onClose}
            >
              Close
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  );
}

'use client';
/* A modal sheet on the native <dialog>: focus trapping, Escape and the
 * backdrop come from the browser. Slides up on phones, centred on wider screens. */
import { useEffect, useId, useRef, type ReactNode, type FormEvent } from 'react';
import { X, ChevronLeft } from 'lucide-react';

type Props = {
  open: boolean;
  title: ReactNode;
  onClose(): void;
  onBack?: () => void;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
};

export function Sheet({ open, title, onClose, onBack, onSubmit, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const inner = (
    <>
      <div className="sheet-head">
        {onBack && (
          <button type="button" className="round-btn" onClick={onBack} aria-label="Back">
            <ChevronLeft />
          </button>
        )}
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="round-btn" onClick={onClose} aria-label="Close">
          <X />
        </button>
      </div>
      <div className="sheet-body">{open ? children : null}</div>
    </>
  );
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      {onSubmit
        ? <form className="sheet-panel" onSubmit={onSubmit} noValidate>{inner}</form>
        : <div className="sheet-panel">{inner}</div>}
    </dialog>
  );
}

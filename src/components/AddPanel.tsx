import { useEffect, useRef, useState, type ReactNode } from "react";

// A create form that stays out of the way until someone asks for it: closed,
// it is a single "+ Add …" button; open, it shows the form with a Close button.
// `forceOpen` keeps it open (e.g. while editing an existing item) and scrolls
// it into view; while forced open the editing form shows its own Cancel Edit
// button (wired to the same reset as `onClose`), so the Close button is hidden
// then to avoid two dismiss buttons stacked in the top-right corner.

interface Props {
  label: string;
  title?: string;
  forceOpen?: boolean;
  onClose?: () => void;
  children: ReactNode;
}

export default function AddPanel({ label, title, forceOpen = false, onClose, children }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isOpen = open || forceOpen;

  useEffect(() => {
    if (forceOpen) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [forceOpen]);

  if (!isOpen) {
    return (
      <button type="button" className="add-panel-btn" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="add-panel" ref={ref}>
      <div className="add-panel-head">
        {title && <span className="add-panel-title">{title}</span>}
        {!forceOpen && (
          <button
            type="button"
            className="btn btn-ghost btn-sm add-panel-close"
            onClick={() => {
              setOpen(false);
              onClose?.();
            }}
          >
            Close
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

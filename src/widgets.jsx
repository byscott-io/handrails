import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// The two widgets the tours need from an app, for apps that do not supply
// their own (configureTourHost({ Modal, Dropdown })). Same props as the host
// versions: keep them in step with how HelpMenu and TourRecordsReview call them.

// A menu opened by its trigger: trigger({ open, toggle }), children({ close }).
// Closes on a click outside it or Escape; a click on the tour's own card
// ([data-tour-ui]) does not count as outside, so a tour can point into it.
export function Dropdown({ trigger, align = 'left', width = 'w-48', children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (e.target.closest?.('[data-tour-ui]')) return;
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div ref={ref} data-handrails className="hr-dropdown">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div className={`hr-dropdown-panel ${align === 'right' ? 'hr-dropdown-right' : ''} ${width}`}>
          {typeof children === 'function' ? children({ close }) : children}
        </div>
      )}
    </div>
  );
}

// A dialog over the page: title, optional subheader, body and footer.
// Escape or a click on the backdrop calls onClose.
export function Modal({ open = true, onClose, title, subheader, footer, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div data-handrails className="hr-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} className="hr-modal">
        {title && (
          <div className="hr-modal-head">
            <h2 className="hr-modal-title">{title}</h2>
            {subheader && <p className="hr-modal-sub">{subheader}</p>}
          </div>
        )}
        <div className="hr-modal-body">{children}</div>
        {footer && <div className="hr-modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

import { t } from '../lib/language';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, CheckCircle2, ChevronDown, CircleAlert, Leaf, LoaderCircle, X } from 'lucide-react';
import './entry-forms.css';

export function Logo({ compact = false }: { compact?: boolean }) {
  return <span className="brand"><span className="brand-mark"><Leaf size={22} strokeWidth={1.8} /></span>{!compact && <span>life<span className="brand-light">hub</span><span className="brand-dot">.</span></span>}</span>;
}

export function Modal({ title, description, onClose, children, className = '', dismissOnBackdrop = true }: {
  title: string; description?: string; onClose: () => void; children: ReactNode; className?: string; dismissOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const dialog = ref.current; dialog?.showModal();
    const fields = dialog?.querySelectorAll<HTMLElement>('input:not([disabled]):not([type="hidden"]), textarea:not([disabled])');
    if (fields) Array.from(fields).find(field => !field.closest('details:not([open])') && field.getClientRects().length)?.focus();
    const previous = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = previous; active?.focus(); };
  }, []);
  return createPortal(<dialog className={`modal ${className}`} ref={ref} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (dismissOnBackdrop && event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose(); } }} aria-label={title}>
    <div className="modal-shell"><header className="modal-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div><button className="icon-button" onClick={onClose} aria-label={t("Закрыть окно")}><X size={20} /></button></header>{children}</div>
  </dialog>, document.body);
}

export function FormMore({children, hint, className = '', detailsRef}: {
  children: ReactNode; hint?: string; className?: string; detailsRef?: Ref<HTMLDetailsElement>;
}) {
  return <details className={`entry-more ${className}`} ref={detailsRef}
    onInvalidCapture={event => {event.currentTarget.open = true;}}>
    <summary>
      <span>{t('Дополнительно')}</span>
      {hint && <small>{hint}</small>}
      <ChevronDown size={16} aria-hidden="true"/>
    </summary>
    <div className="entry-more-fields">{children}</div>
  </details>;
}

export function ConfirmDialog({ title, description, onClose, onConfirm, confirmLabel = t("Удалить") }: { title: string; description: string; onClose: () => void; onConfirm: () => Promise<void>; confirmLabel?: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <Modal title={title} onClose={() => !busy && onClose()} className="confirm-modal"><div className="modal-body"><div className="confirm-symbol"><CircleAlert size={24} /></div><p>{description}</p>{error && <p className="field-error" role="alert">{error}</p>}</div><footer className="modal-footer"><button className="button secondary" disabled={busy} onClick={onClose}>{t("Отмена")}</button><button className="button danger" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } catch (e) { setError(e instanceof Error ? e.message : t("Не удалось выполнить действие")); } finally { setBusy(false); } }}>{busy ? <LoaderCircle className="spinner" size={16} /> : null}{confirmLabel}</button></footer></Modal>;
}

export function CheckButton({ checked, busy = false, onClick, label }: { checked: boolean; busy?: boolean; onClick: () => void; label: string }) {
  return <button type="button" role="checkbox" aria-checked={checked} aria-label={label} disabled={busy} className={`check-button ${checked ? 'is-checked' : ''}`} onClick={onClick}>{busy ? <LoaderCircle size={13} className="spinner" /> : checked ? <Check size={14} strokeWidth={3} /> : null}</button>;
}

export function EmptyState({ title, text, action, onAction, icon }: { title: string; text: string; action?: string; onAction?: () => void; icon?: ReactNode }) {
  return <div className="empty-state"><div className="empty-symbol">{icon || <CheckCircle2 size={28} strokeWidth={1.5} />}</div><h3>{title}</h3><p>{text}</p>{action && <button className="button secondary" onClick={onAction}>{action}<ArrowRight size={15} /></button>}</div>;
}

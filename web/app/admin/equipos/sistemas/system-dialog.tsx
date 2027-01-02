'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import s from './studio.module.css';
import e from './system-editor.module.css';

export function Pop({
  title,
  close,
  children,
  large = false,
  editorCode,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  large?: boolean;
  editorCode?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={editorCode ? s.pop + ' ' + e.editor : s.pop}
      data-large={large}
      ref={ref}
      onCancel={e => {
        e.preventDefault();
        close();
      }}>
      <header>
        <h2>
          {title}
          {editorCode && <span>{editorCode}</span>}
        </h2>
        <button aria-label="Cerrar" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

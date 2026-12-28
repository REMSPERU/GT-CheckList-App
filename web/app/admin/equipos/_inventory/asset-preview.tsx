'use client';
import { useState } from 'react';
import { ChevronDown, History } from 'lucide-react';
import { Journal } from './journal';
import { ExportPanel, type ExportSource } from './export-panel';
import s from './view.module.css';

export function AssetHistory({
  id,
  initialOpen,
}: {
  id: string;
  initialOpen: boolean;
}) {
  const [open, toggle] = useState(initialOpen);
  const [source, exportRows] = useState<ExportSource>();
  return (
    <section className={s.root + ' ' + s.assetHistory}>
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        <History size={18} />
        Historial del activo <ChevronDown size={16} />
      </button>
      {open && <Journal assetId={id} exportRows={exportRows} />}
      {source && (
        <ExportPanel source={source} close={() => exportRows(undefined)} />
      )}
    </section>
  );
}

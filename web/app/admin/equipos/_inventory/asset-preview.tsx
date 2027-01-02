'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { useState } from 'react';
import { ChevronDown, History } from 'lucide-react';
import type { JournalPage } from '@/services/admin/asset-activity.service';
import { Journal } from './journal';
import { ExportPanel, type ExportSource } from './export-panel';
import s from './view.module.css';

export function AssetHistory({
  id,
  initialOpen,
  initialPage,
}: {
  id: string;
  initialOpen: boolean;
  initialPage?: JournalPage | null;
}) {
  const [open, toggle] = useState(initialOpen);
  const [first, setFirst] = useState(initialOpen);
  const [source, exportRows] = useState<ExportSource>();
  return (
    <section className={s.root + ' ' + s.assetHistory}>
      <button
        aria-expanded={open}
        onClick={() => {
          setFirst(false);
          toggle(!open);
        }}>
        <History size={18} />
        Historial del activo <ChevronDown size={16} />
      </button>
      {open &&
        (first && initialPage === undefined ? (
          <RequestStatus>Buscando movimientos…</RequestStatus>
        ) : (
          <Journal
            initialPage={first ? (initialPage ?? undefined) : undefined}
            assetId={id}
            exportRows={exportRows}
          />
        ))}
      {source && (
        <ExportPanel source={source} close={() => exportRows(undefined)} />
      )}
    </section>
  );
}

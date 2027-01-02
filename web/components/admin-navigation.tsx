'use client';
import { ProfileSwitcher } from './profile-switcher';
import type { AdminUser } from '@/types/auth';
import { RequestStatus } from '@/components/ui/request-status';

import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  ArrowUpRight,
  Layers,
  CalendarDays,
  BriefcaseBusiness,
  Users,
  Building2,
  Check,
  ChevronDown,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { listAdminProperties } from '@/services/admin/properties.service';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { normalizeSearchText } from '@/utils/search';
import type { AdminPropertyRow } from '@/types/admin';
import { TrackingLink } from './admin/tracking-inbox';
import './admin-navigation.css';

type Item = { href: string; label: string; icon: LucideIcon };
type Group = { title: string; items: Item[] };
const groupIcons: Record<string, LucideIcon> = {
  INVENTARIO: Layers,
  OPERACIONES: CalendarDays,
  ALEXPERTO: BriefcaseBusiness,
  SISTEMA: Users,
};
const destinations = {
  checklists: 'Checklists',
  operatividad: 'Operatividad',
  info: 'Información general',
  systems: 'Activos',
};

function PropertyFinder({
  onClose,
  onNavigate,
}: {
  onClose: () => void;
  onNavigate: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const path = usePathname();
  const current = path.match(/^\/admin\/inmuebles\/([^/]+)/)?.[1];
  const tab = current
    ? new URLSearchParams(window.location.search).get('tab')
    : null;
  const destination =
    tab && Object.hasOwn(destinations, tab)
      ? (tab as keyof typeof destinations)
      : 'systems';
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<AdminPropertyRow[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    field.current?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    let active = true;
    listAdminProperties(getSupabaseClient())
      .then(data => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const search = normalizeSearchText(query.trim());
  const results = rows?.filter(p =>
    normalizeSearchText([p.name, p.code, p.address, p.city].join(' ')).includes(
      search,
    ),
  );
  function move(step: number) {
    const links = Array.from(dialog.current!.querySelectorAll('a'));
    const next =
      links.indexOf(document.activeElement as HTMLAnchorElement) + step;
    if (next < 0) field.current?.focus();
    else links[next]?.focus();
  }
  return (
    <dialog
      className="gn-finder"
      ref={dialog}
      aria-label="Ir a inmueble"
      onCancel={onClose}
      onClick={e => {
        if (e.target === dialog.current) onClose();
      }}
      onKeyDown={e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          move(e.key === 'ArrowDown' ? 1 : -1);
        }
        if (e.key === 'Enter' && e.target === field.current)
          dialog.current?.querySelector('a')?.click();
      }}>
      <div>
        <header>
          <Search size={18} />
          <input
            ref={field}
            aria-label="Buscar inmueble"
            placeholder="Nombre, código o dirección"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <button aria-label="Cerrar búsqueda" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <section key={query}>
          <h2>Inmuebles {current && <>· {destinations[destination]}</>}</h2>
          {failed ? (
            <button
              onClick={() => {
                setFailed(false);
                setAttempt(n => n + 1);
              }}>
              No se pudo cargar. Reintentar
            </button>
          ) : !results ? (
            <p>
              <RequestStatus>Cargando inmuebles…</RequestStatus>
            </p>
          ) : !results.length ? (
            <p>Sin resultados</p>
          ) : (
            results.map(p => (
              <Link
                key={p.id}
                prefetch={false}
                href={
                  '/admin/inmuebles/' +
                  p.id +
                  (destination === 'systems' ? '' : '?tab=' + destination)
                }
                onClick={onNavigate}>
                {p.image_url ? (
                  <Image
                    alt=""
                    width={46}
                    height={40}
                    unoptimized
                    src={p.image_url}
                  />
                ) : (
                  <Building2 size={19} />
                )}
                <span>
                  <strong>
                    {p.name === p.name.toUpperCase()
                      ? p.name.toLocaleLowerCase('es-PE')
                      : p.name}
                  </strong>
                  <small>
                    {[p.code, p.address].filter(Boolean).join(' · ')}
                  </small>
                </span>
                {p.id === current ? (
                  <Check aria-label="Actual" size={16} />
                ) : (
                  <ArrowUpRight size={16} />
                )}
              </Link>
            ))
          )}
        </section>
      </div>
    </dialog>
  );
}

export function AdminNavigation({
  profile,
  groups,
  name,
  role,
  userId,
  children,
  busy,
  onLogout,
}: {
  profile?: AdminUser;
  groups: Group[];
  name: string;
  role: string;
  userId: string;
  children: ReactNode;
  busy: boolean;
  onLogout: () => void;
}) {
  const path = usePathname();

  const storage = 'gema-menu-favs-' + userId;
  const widthKey = 'gema-menu-compact-' + userId;
  const [compact, setCompact] = useState(() => {
    try {
      return sessionStorage.getItem(widthKey) === 'true';
    } catch {
      return false;
    }
  });
  const [mobile, setMobile] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [finder, setFinder] = useState(false);
  const [expanded, setExpanded] = useState<{
    path: string;
    title: string;
  } | null>(null);
  const [floating, setFloating] = useState<string | null>(null);
  const side = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [pins, setPins] = useState<string[]>(() => {
    try {
      const entries = JSON.parse(localStorage.getItem(storage) ?? '[]');
      return Array.isArray(entries) ? entries : [];
    } catch {
      return [];
    }
  });
  const items = groups.flatMap(group => group.items);
  const canBrowse = items.some(i => i.href === '/admin/inmuebles');
  const active = (i: Item) =>
    path === i.href || (i.href !== '/admin' && path.startsWith(i.href + '/'));
  const pinned = items.filter(i => pins.includes(i.href));
  const remaining = groups.map(g => ({
    ...g,
    items: g.items.filter(i => !pins.includes(i.href)),
  }));
  const sections = [
    ...remaining.filter(g => g.title === 'GENERAL'),
    { title: 'FIJADOS', items: pinned },
    ...remaining.filter(g => g.title !== 'GENERAL'),
  ].filter(g => g.items.length);

  const docked = compact && !mobile;
  const currentGroup = groups.find(g => g.items.some(active))?.title;
  const openGroup = expanded?.path === path ? expanded.title : currentGroup;
  function resizeMenu() {
    setFloating(null);
    setCompact(!compact);
    try {
      sessionStorage.setItem(widthKey, String(!compact));
    } catch {}
  }
  function navigate() {
    setFloating(null);
    setExpanded(null);
    setMobile(false);
  }

  useLayoutEffect(() => {
    const button = anchor.current;
    const panel = popup.current;
    if (!floating || !panel || !button) return;
    const place = () => {
      const rect = button.getBoundingClientRect();
      const menu = button.closest('nav')!.getBoundingClientRect();
      if (rect.bottom <= menu.top || rect.top >= menu.bottom || !rect.width) {
        setFloating(null);
        return;
      }
      const top = Math.min(
        rect.top,
        window.innerHeight - panel.offsetHeight - 12,
      );
      panel.style.top = Math.max(12, top) + 'px';
      panel.style.left = menu.right + 10 + 'px';
    };
    const closeOutside = (e: Event) => {
      const target = e.target as Node;
      if (!button.contains(target) && !panel.contains(target))
        setFloating(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFloating(null);
        button.focus();
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(button);
    observer.observe(panel);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', escape);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [floating, path]);
  function closeMobile() {
    setMobile(false);
    opener.current?.focus();
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        confirm ||
        finder ||
        document.querySelector('dialog[open],[aria-modal=true]')
      )
        return;
      if (
        canBrowse &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault();
        setFloating(null);
        setFinder(true);
      }
      if (e.key === 'Escape' && mobile) closeMobile();
    }
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, [mobile, finder, confirm, canBrowse]);
  useEffect(() => {
    if (!mobile) return;
    side.current?.querySelector('button')?.focus();
    const desktop = window.matchMedia('(min-width:981px)');
    const close = () => setMobile(false);
    desktop.addEventListener('change', close);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      desktop.removeEventListener('change', close);
      document.body.style.overflow = old;
    };
  }, [mobile]);
  function pin(i: Item) {
    const next = pins.includes(i.href)
      ? pins.filter(h => h !== i.href)
      : [...pins, i.href];
    setPins(next);
    if (pins.includes(i.href))
      setExpanded({
        path,
        title: groups.find(g => g.items.includes(i))!.title,
      });
    try {
      localStorage.setItem(storage, JSON.stringify(next));
    } catch {}
  }
  const parts = name.trim().split(/\s+/);
  const initials = name.includes('@')
    ? name[0]
    : parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '');

  return (
    <div
      className={
        'gn-frame' + (docked ? ' gn-docked' : '') + (mobile ? ' gn-mobile' : '')
      }>
      <header className="gn-handheld" inert={mobile}>
        <button
          ref={opener}
          aria-label="Abrir menú"
          onClick={() => setMobile(true)}>
          <Menu size={20} />
        </button>
        GEMA
      </header>
      {mobile && (
        <button
          tabIndex={-1}
          aria-label="Cerrar navegación"
          className="gn-shade"
          onClick={closeMobile}
        />
      )}
      <aside className="gn-panel" ref={side}>
        <header>
          <strong>GEMA</strong>
          <button
            className="gn-close"
            aria-label="Cerrar menú"
            onClick={closeMobile}>
            <X size={19} />
          </button>
          <button
            className="gn-fold"
            aria-expanded={!compact}
            title={compact ? 'Expandir menú lateral' : 'Contraer menú lateral'}
            onClick={resizeMenu}>
            {compact ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        </header>
        {canBrowse && (
          <button
            className="gn-find"
            aria-keyshortcuts="Control+k Meta+k"
            onClick={() => setFinder(true)}>
            <Search size={17} />
            <span>
              {path.startsWith('/admin/inmuebles/')
                ? 'Cambiar inmueble'
                : 'Ir a inmueble'}
            </span>
            <kbd>Ctrl K</kbd>
          </button>
        )}
        <TrackingLink onNavigate={navigate} />
        <nav aria-label="Navegación principal">
          {(docked ? groups : sections).map(g => {
            const Icon = groupIcons[g.title] ?? g.items[0].icon;
            const label = g.title[0] + g.title.slice(1).toLowerCase();
            const direct =
              g.title === 'GENERAL' ||
              g.title === 'FIJADOS' ||
              (docked && g.items.length === 1);
            const open = docked ? floating === g.title : openGroup === g.title;
            const selected = g.items.some(active);
            const id = 'gn-' + g.title;
            return (
              <section
                key={g.title}
                data-current={selected}
                data-direct={direct}>
                {!direct && (
                  <button
                    className="gn-group"
                    aria-expanded={open}
                    aria-controls={open ? id : undefined}
                    onClick={event => {
                      if (docked) {
                        anchor.current = event.currentTarget;
                        setFloating(open ? null : g.title);
                      } else setExpanded({ path, title: open ? '' : g.title });
                    }}>
                    <Icon size={docked ? 19 : 16} strokeWidth={1.7} />
                    <span>{label}</span>
                    <ChevronDown size={14} />
                  </button>
                )}
                {(direct || open) && (
                  <div
                    id={id}
                    className={
                      direct ? 'gn-direct' : docked ? 'gn-flyout' : 'gn-branch'
                    }
                    ref={docked && !direct ? popup : undefined}>
                    {docked && !direct && <strong>{label}</strong>}
                    {g.items.map(i => {
                      const isPin = pins.includes(i.href);
                      return (
                        <div className="gn-row" key={i.href}>
                          <Link
                            href={i.href}
                            aria-current={active(i) ? 'page' : undefined}
                            onClick={navigate}>
                            {(direct || docked) && (
                              <i.icon
                                size={docked && direct ? 19 : 16}
                                strokeWidth={1.7}
                              />
                            )}
                            <span>{i.label}</span>
                            {docked && !direct && active(i) && (
                              <Check size={15} />
                            )}
                          </Link>
                          {!docked && items.length > 1 && (
                            <button
                              aria-pressed={isPin}
                              title={(isPin ? 'Desfijar ' : 'Fijar ') + i.label}
                              onClick={() => pin(i)}>
                              <Pin
                                size={14}
                                fill={isPin ? 'currentColor' : 'none'}
                              />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </nav>
        <footer>
          {docked ? (
            <button
              className="gn-avatar"
              title={name + ' · ' + role}
              onClick={resizeMenu}>
              {initials.toUpperCase()}
            </button>
          ) : (
            <span className="gn-avatar">{initials.toUpperCase()}</span>
          )}
          {profile ? (
            <ProfileSwitcher user={profile} name={name} label={role} />
          ) : (
            <div title={name}>
              {name}
              <small>{role}</small>
            </div>
          )}
          <button title="Cerrar sesión" onClick={() => setConfirm(true)}>
            <LogOut size={17} />
          </button>
        </footer>
      </aside>
      <main data-gema-workspace inert={mobile}>
        {children}
      </main>
      {finder && (
        <PropertyFinder
          onClose={() => setFinder(false)}
          onNavigate={() => {
            setFinder(false);
            navigate();
          }}
        />
      )}
      <ConfirmationDialog
        open={confirm}
        title="¿Cerrar sesión?"
        description="Se cerrará tu sesión en GEMA."
        confirmLabel="Cerrar sesión"
        cancelLabel="Cancelar"
        variant="danger"
        isLoading={busy}
        onConfirm={onLogout}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}

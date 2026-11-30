'use client';

import { useId, useState } from 'react';
import { Copy, Eye, EyeOff } from 'lucide-react';

interface AccountPasswordFieldsProps {
  automatic: boolean;
  password: string;
  disabled?: boolean;
  onModeChange: (automatic: boolean) => void;
  onPasswordChange: (password: string) => void;
}

export function AccountPasswordFields({
  automatic,
  password,
  disabled,
  onModeChange,
  onPasswordChange,
}: AccountPasswordFieldsProps) {
  const radioGroup = useId();
  return (
    <fieldset
      disabled={disabled}
      className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-900">
        Contraseña de acceso
      </legend>
      <div className="grid grid-cols-2 gap-2 max-[420px]:grid-cols-1">
        {[
          {
            auto: true,
            label: 'Generar automáticamente',
            hint: 'Clave aleatoria de 16 caracteres',
          },
          {
            auto: false,
            label: 'Escribir manualmente',
            hint: 'Mínimo 8 caracteres',
          },
        ].map(option => (
          <label
            key={option.label}
            className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 has-checked:border-emerald-500 has-checked:bg-emerald-50/70">
            <input
              type="radio"
              name={radioGroup}
              checked={automatic === option.auto}
              onChange={() => onModeChange(option.auto)}
              className="mt-0.5 shrink-0 accent-[#16604b]"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight text-slate-900">
                {option.label}
              </span>
              <span className="mt-0.5 block text-xs text-slate-600">
                {option.hint}
              </span>
            </span>
          </label>
        ))}
      </div>
      {!automatic && (
        <label className="grid gap-1 text-sm font-medium text-slate-700">
          Contraseña manual
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={event => onPasswordChange(event.target.value)}
            className="h-10 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-emerald-700"
          />
        </label>
      )}
    </fieldset>
  );
}

export function GeneratedAccountPassword({ password }: { password: string }) {
  const [isVisible, setIsVisible] = useState(false);
  const [feedback, setFeedback] = useState('');
  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password);
      setFeedback('Contraseña copiada.');
    } catch {
      setFeedback(
        'No se pudo copiar. Puedes mostrarla y copiarla manualmente.',
      );
    }
  }
  return (
    <div className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <div>
        <h3 className="m-0 text-sm font-semibold text-slate-900">
          Contraseña generada
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          Puedes verla o copiarla mientras esta ventana esté abierta.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code
          className="min-h-9 min-w-0 flex-1 break-all rounded-md border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-900"
          aria-label={
            isVisible
              ? 'Contraseña generada visible'
              : 'Contraseña generada oculta'
          }>
          {isVisible ? password : '••••••••••••••••'}
        </code>
        <button
          type="button"
          aria-pressed={isVisible}
          onClick={() => setIsVisible(value => !value)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50">
          {isVisible ? (
            <EyeOff size={16} aria-hidden="true" />
          ) : (
            <Eye size={16} aria-hidden="true" />
          )}
          {isVisible ? 'Ocultar' : 'Mostrar'}
        </button>
        <button
          type="button"
          onClick={() => void copyPassword()}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[#072e27] px-2.5 text-sm font-medium text-white hover:bg-[#05221d]">
          <Copy size={16} aria-hidden="true" /> Copiar
        </button>
      </div>
      {feedback && (
        <p role="status" className="m-0 text-xs text-slate-700">
          {feedback}
        </p>
      )}
    </div>
  );
}

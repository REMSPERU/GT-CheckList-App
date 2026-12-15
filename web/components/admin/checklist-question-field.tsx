import { componentQuestion } from '@/lib/checklist-components';

export function ChecklistQuestionField({
  value,
  label,
  inputClass,
  maxLength,
  disabled,
  onChange,
}: {
  value: string;
  label: string;
  inputClass: string;
  maxLength?: number;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const { title, prefix, text } = componentQuestion(value);
  return (
    <label className="grid min-w-48 flex-1 gap-1 text-sm font-semibold text-slate-700">
      <span>
        {title && <span className="text-emerald-800">{title} · </span>}
        {label}
      </span>
      <input
        className={inputClass}
        value={text}
        maxLength={
          maxLength ? Math.max(0, maxLength - prefix.length) : undefined
        }
        disabled={disabled}
        onChange={event => onChange(prefix + event.target.value)}
      />
    </label>
  );
}

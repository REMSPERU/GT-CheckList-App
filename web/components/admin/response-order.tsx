import { OrderPicker } from '@/components/ui/order-picker';
import s from './property-responses.module.css';

export function ResponseOrder({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <OrderPicker
      kind="responses"
      className={s.order}
      label="Orden de las respuestas"
      value={value || 'recent'}
      onChange={key => onChange(key === 'recent' ? '' : key)}
    />
  );
}

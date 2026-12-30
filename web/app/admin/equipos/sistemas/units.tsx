import { Fan, AirVent } from 'lucide-react';
export function Unit({ outside = false }: { outside?: boolean }) {
  return outside ? (
    <Fan size={30} strokeWidth={1.5} aria-hidden />
  ) : (
    <AirVent size={23} strokeWidth={1.6} aria-hidden />
  );
}

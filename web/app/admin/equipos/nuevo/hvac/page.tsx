import { redirect } from 'next/navigation';
import { HVAC } from '../_form/inventory';

export default function Page() {
  redirect('/admin/equipos/nuevo?category=' + encodeURIComponent(HVAC));
}

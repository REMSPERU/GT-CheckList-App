import type { SupabaseClient } from '@supabase/supabase-js';
export async function suggestions(db: SupabaseClient) {
  const [properties, contacts] = await Promise.all([
    db
      .from('property_information')
      .select(
        'category:sheet->>category,classification:sheet->>classification,leed:sheet->>leed,owner:sheet->>owner,company:sheet->>company,district:sheet->>district,zone:sheet->>zone,services:sheet->services',
      ),
    db.from('property_contacts').select('role:details->>role'),
  ]);
  if (properties.error || contacts.error) return null;
  const result: Record<string, string[]> = {};
  for (const row of [...properties.data, ...contacts.data]) {
    for (const [key, raw] of Object.entries(row)) {
      const list = (result[key] ??= []);
      for (const item of Array.isArray(raw) ? raw : [raw]) {
        if (typeof item !== 'string') continue;
        const value = item.trim();
        if (
          value &&
          !/^(por validar|sin dato[s]?|-)$/i.test(value) &&
          !list.some(
            v => v.localeCompare(value, 'es', { sensitivity: 'accent' }) === 0,
          )
        )
          list.push(value);
      }
    }
  }
  for (const list of Object.values(result))
    list.sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  return result;
}

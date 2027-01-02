import { createClient } from '@supabase/supabase-js';

// Atraviesa el serializador real sin conectarse a ningún servidor.
const client = createClient('http://127.0.0.1:1', 'test-only', {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  global: {
    fetch: async (url, init) =>
      new Response(
        JSON.stringify({
          path: new URL(url).pathname,
          method: init.method,
          query: Object.fromEntries(new URL(url).searchParams),
          body: init.body ? JSON.parse(init.body) : null,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
  },
});
export function getSupabaseClient() {
  return client;
}

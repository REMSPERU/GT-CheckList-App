import { getSupabaseClient } from '@/lib/supabase-browser';

const bucket = 'maintenance';

export function maintenancePhotoUrl(path: string) {
  return getSupabaseClient().storage.from(bucket).getPublicUrl(path).data
    .publicUrl;
}

function generateUniquePath(prefix: string, fileName: string): string {
  const extension = fileName.split('.').pop() || 'jpg';
  const randomStr = Math.random().toString(36).substring(2, 8);
  const timestamp = Date.now();
  return `${prefix}_${timestamp}_${randomStr}.${extension}`;
}

export async function uploadAuditPhotos(
  propertyId: string | null,
  files: File[],
  prefix: 'admin_audit' | 'admin_audit_gp' | 'admin_audit_opp',
) {
  const client = getSupabaseClient();
  return Promise.all(
    files.map(async file => {
      const path =
        (propertyId || 'unknown') + '/' + generateUniquePath(prefix, file.name);
      const { error } = await client.storage.from(bucket).upload(path, file);
      if (error) throw error;
      return { bucket, path, public_url: maintenancePhotoUrl(path) };
    }),
  );
}

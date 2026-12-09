import { fetch as fetchPhoto } from 'expo/fetch';
import { File } from 'expo-file-system';

import { supabase } from '@/lib/supabase';

export interface StoredPhotoRef {
  bucket: string;
  path: string;
  public_url: string;
}

interface UploadChecklistPhotoInput {
  uri: string;
  userId: string;
  equipoId: string;
  questionId?: string;
  periodStart: string;
  clientSubmissionId: string;
  photoId: number;
  kind: 'general' | 'question';
}

class ChecklistStorageService {
  private readonly bucketName = 'maintenance';

  private normalizePathSegment(value: string): string {
    return value
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  private getFileExtension(uri: string): string {
    const cleanedUri = uri.split('?')[0].toLowerCase();
    if (cleanedUri.endsWith('.png')) return 'png';
    if (cleanedUri.endsWith('.webp')) return 'webp';
    return 'jpg';
  }

  private buildPhotoPath(input: UploadChecklistPhotoInput): string {
    const [yyyy, mm, dd] = input.periodStart.split('-');
    const ext = this.getFileExtension(input.uri);
    const uniqueId = `${this.normalizePathSegment(input.clientSubmissionId)}_${input.photoId}`;
    const safeUserId = this.normalizePathSegment(input.userId);
    const safeEquipoId = this.normalizePathSegment(input.equipoId);

    if (input.kind === 'general') {
      return `checklists/${yyyy}/${mm}/${dd}/users/${safeUserId}/equipos/${safeEquipoId}/general/${uniqueId}.${ext}`;
    }

    const safeQuestionId = this.normalizePathSegment(
      input.questionId || 'unknown',
    );

    return `checklists/${yyyy}/${mm}/${dd}/users/${safeUserId}/equipos/${safeEquipoId}/questions/${safeQuestionId}/${uniqueId}.${ext}`;
  }

  private ensureLocalUri(uri: string): string {
    if (
      uri.startsWith('http') ||
      uri.startsWith('file://') ||
      uri.startsWith('content://')
    ) {
      return uri;
    }
    return `file://${uri}`;
  }

  private async readPhoto(uri: string): Promise<ArrayBuffer> {
    const cleanUri = this.ensureLocalUri(uri);
    if (!/^https?:\/\//i.test(cleanUri)) {
      // Read the persistent file directly without a second base64 copy in JS.
      return new File(cleanUri).arrayBuffer();
    }
    const response = await fetchPhoto(cleanUri);
    if (!response.ok) {
      throw new Error(`No se pudo leer la foto (${response.status}).`);
    }
    return response.arrayBuffer();
  }

  async uploadPhoto(input: UploadChecklistPhotoInput): Promise<StoredPhotoRef> {
    const path = this.buildPhotoPath(input);
    const bucket = supabase.storage.from(this.bucketName);
    const ref = {
      bucket: this.bucketName,
      path,
      public_url: bucket.getPublicUrl(path).data.publicUrl,
    };
    let arrayBuffer: ArrayBuffer;
    try {
      arrayBuffer = await this.readPhoto(input.uri);
      if (!arrayBuffer.byteLength)
        throw new Error('La foto guardada está vacía.');
    } catch (error) {
      // Recover after a successful upload with a lost acknowledgement and local file.
      if ((await bucket.exists(path)).data) return ref;
      throw error;
    }
    const extension = this.getFileExtension(input.uri);
    const contentType =
      extension === 'png'
        ? 'image/png'
        : extension === 'webp'
          ? 'image/webp'
          : 'image/jpeg';

    const { error } = await bucket.upload(path, arrayBuffer, {
      contentType,
      upsert: false,
      cacheControl: '3600',
    });

    if (error) {
      // A previous attempt may have uploaded this exact photo before disconnecting.
      const duplicate =
        ('statusCode' in error && error.statusCode === '409') ||
        /already exists|duplicate/i.test(error.message);
      if (!duplicate || !(await bucket.exists(path)).data) throw error;
    }

    return ref;
  }

  async removePhotos(photos: StoredPhotoRef[]): Promise<void> {
    if (photos.length === 0) {
      return;
    }

    const pathsByBucket = photos.reduce<Record<string, string[]>>(
      (acc, item) => {
        if (!acc[item.bucket]) {
          acc[item.bucket] = [];
        }
        acc[item.bucket].push(item.path);
        return acc;
      },
      {},
    );

    await Promise.all(
      Object.entries(pathsByBucket).map(async ([bucket, paths]) => {
        const { error } = await supabase.storage.from(bucket).remove(paths);
        if (error) {
          throw error;
        }
      }),
    );
  }
}

export const checklistStorageService = new ChecklistStorageService();

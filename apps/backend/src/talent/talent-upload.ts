import { createHash } from 'crypto';
import { HttpStatus } from '@nestjs/common';
import sharp from 'sharp';
import {
  TalentErrorCode,
  TALENT_LIMITS,
  type TalentFileKind,
} from '@barbercue/shared';
import { detectImageMimeType } from '../storage/image-signature';
import { fail } from './talent-core';

const bad = (message: string) =>
  fail(TalentErrorCode.FILE_INVALID, message, HttpStatus.UNPROCESSABLE_ENTITY);

function detectVideo(b: Buffer): 'video/mp4' | 'video/webm' | null {
  if (b.length < 12) return null;
  if (b.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  return null;
}

/**
 * Decides what a file is from its bytes (never its name or declared type). Images are fully decoded
 * and re-encoded, which compresses them and removes EXIF data such as the GPS position.
 */
export async function checkTalentUpload(
  kind: TalentFileKind,
  buffer: Buffer | undefined,
): Promise<{ body: Buffer; mimeType: string; ext: string; sha256: string }> {
  if (!buffer?.length) throw bad('Choose a file to upload.');
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  if (kind === 'VIDEO') {
    const mimeType = detectVideo(buffer);
    if (!mimeType) throw bad('Use an MP4 or WebM video.');
    if (buffer.length > TALENT_LIMITS.videoBytes)
      throw bad('Keep the video under 25 MB.');
    return { body: buffer, mimeType, ext: mimeType.slice(6), sha256 };
  }
  if (kind === 'CERTIFICATE' && buffer.toString('ascii', 0, 5) === '%PDF-') {
    if (buffer.length > TALENT_LIMITS.pdfBytes)
      throw bad('Keep the PDF under 5 MB.');
    return { body: buffer, mimeType: 'application/pdf', ext: 'pdf', sha256 };
  }
  if (!detectImageMimeType(buffer)) throw bad('Use a JPG, PNG or WebP photo.');
  if (buffer.length > TALENT_LIMITS.imageBytes)
    throw bad('Keep the photo under 8 MB.');
  try {
    const size = kind === 'PHOTO' ? 640 : 1600;
    const body = await sharp(buffer, {
      limitInputPixels: 50_000_000,
      failOn: 'error',
    })
      .rotate()
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return { body, mimeType: 'image/webp', ext: 'webp', sha256 };
  } catch {
    throw bad('This photo could not be read. Try another one.');
  }
}

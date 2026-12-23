import {
  blankVideoMetadata,
  detectVideoMimeType,
  videoExtensionMatches,
} from './video-signature';
import { box, mp4, webm } from '../../test/helpers/video-fixtures';

describe('detectVideoMimeType', () => {
  it('recognises MP4, MOV and WebM from their bytes', () => {
    expect(detectVideoMimeType(mp4())).toBe('video/mp4');
    expect(detectVideoMimeType(mp4({ brand: 'qt  ' }))).toBe('video/quicktime');
    expect(detectVideoMimeType(webm())).toBe('video/webm');
  });

  it.each([
    ['a script', Buffer.from('<script>alert(1)</script>'.repeat(4))],
    [
      'a JPEG',
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(64)]),
    ],
    ['an audio-only M4A', mp4({ brand: 'M4A ', handler: 'soun' })],
    [
      'a HEIC photo',
      Buffer.concat([
        box('ftyp', Buffer.from('heic0000')),
        box('meta', Buffer.alloc(20)),
      ]),
    ],
    ['a bare MP4 header', box('ftyp', Buffer.from('isom0000'))],
    ['a cut-off MP4', mp4().subarray(0, mp4().length - 10)],
    [
      'a cut-off web-ready MP4 (index first)',
      Buffer.concat([mp4(), box('mdat', Buffer.alloc(500)).subarray(0, 200)]),
    ],
    ['a Matroska file', webm('matroska')],
    ['an empty file', Buffer.alloc(0)],
  ])('refuses %s', (_name, bytes) => {
    expect(detectVideoMimeType(bytes)).toBeNull();
  });
});

describe('videoExtensionMatches', () => {
  it('needs an extension that belongs to the detected type', () => {
    expect(videoExtensionMatches('Shop Tour.MP4', 'video/mp4')).toBe(true);
    expect(videoExtensionMatches('IMG_1.mov', 'video/mp4')).toBe(true);
    expect(videoExtensionMatches('a.webm', 'video/webm')).toBe(true);
    expect(videoExtensionMatches('a.mp4', 'video/webm')).toBe(false);
    expect(videoExtensionMatches('a.mp4.exe', 'video/mp4')).toBe(false);
    expect(videoExtensionMatches('noextension', 'video/mp4')).toBe(false);
  });
});

describe('blankVideoMetadata', () => {
  it('removes the recorded location without moving any other byte', () => {
    const video = mp4({ location: '+21.8554+084.0062/' });
    const size = video.length;
    expect(video.includes('+21.8554')).toBe(true);
    blankVideoMetadata(video);
    expect(video.includes('+21.8554')).toBe(false);
    expect(video.length).toBe(size);
    expect(video.includes('frames')).toBe(true);
    expect(detectVideoMimeType(video)).toBe('video/mp4');
  });
});

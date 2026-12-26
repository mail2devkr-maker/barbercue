import { aiStudioSettingsSchema, type AiStudioMediaDto, type AiStudioProjectDto } from '@barbercue/shared';

const mockStore: Record<string, string> = {};
const mockFile = { bytes: new Uint8Array(0), exists: true };
jest.mock('../secure-storage', () => ({
  getItem: async (k: string) => mockStore[k] ?? null, setItem: async (k: string, v: string) => { mockStore[k] = v; }, deleteItem: async (k: string) => { delete mockStore[k]; },
}));
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-file-system', () => ({
  File: class {
    exists = mockFile.exists; size = mockFile.bytes.length;
    open() { const h = { offset: 0, readBytes: (n: number) => mockFile.bytes.slice(h.offset, h.offset + n), close: () => undefined }; return h; }
  },
}));
jest.mock('../api', () => {
  class ApiError extends Error { code: string; status: number; constructor(status: number, b: { error: { code: string; message: string } }) { super(b.error.message); this.status = status; this.code = b.error.code; } }
  return { ApiError, apiFetch: jest.fn(), apiDownloadFile: jest.fn(async () => 'file:///cache/x.mp4'), getApiBaseUrl: () => 'https://api.test/api/v1' };
});
import * as Sharing from 'expo-sharing';
import { ApiError, apiDownloadFile, apiFetch } from '../api';
import { addFile, change, forgetUpload, moveItem, newHistory, redo, resumeUploads, shareRender, startUpload, studioError, toPicked, undo } from '../ai-studio';

const api = apiFetch as jest.Mock;
const MB = 1024 * 1024;
const media = (id: string, o: Partial<AiStudioMediaDto> = {}) => ({ id, sizeBytes: 2.5 * MB, receivedBytes: 0, status: 'UPLOADING', ...o }) as AiStudioMediaDto;
const chunks = () => api.mock.calls.filter(([, o]) => o?.method === 'PUT').map(([p, o]) => [Number(/offset=(\d+)/.exec(p as string)![1]), (o.body as Uint8Array).length]);
/** A server that keeps count like the real one. */
const server = (start = 0) => { let at = start; return async (p: string, o?: { method?: string; body?: Uint8Array }) => { if (o?.method !== 'PUT') return {}; if (Number(/offset=(\d+)/.exec(p)![1]) === at) at += o.body!.length; return { receivedBytes: at }; }; };
const settings = aiStudioSettingsSchema.parse({});

beforeEach(() => { api.mockReset(); jest.useRealTimers(); mockFile.bytes = new Uint8Array(2.5 * MB); mockFile.exists = true; });

describe('AI studio uploads', () => {
  it('sends the file in pieces, then says it is complete', async () => {
    api.mockImplementation(server());
    await startUpload('s', 'p', media('a'), 'file:///a.mp4');
    expect(chunks()).toEqual([[0, MB], [MB, MB], [2 * MB, 0.5 * MB]]);
    expect(api.mock.calls.at(-1)![0]).toBe('dashboard/salons/s/ai-studio/projects/p/media/a/complete');
  });

  it('waits for the internet and goes on from the same place', async () => {
    const real = server(); let n = 0;
    api.mockImplementation(async (p: string, o?: never) => { n += 1; if (n === 2) throw new ApiError(0, { error: { code: 'NETWORK_OFFLINE', message: 'offline' } }); return real(p, o); });
    await startUpload('s', 'p', media('b'), 'file:///a.mp4');
    expect(chunks().map((c) => c[0])).toEqual([0, MB, MB, 2 * MB]);
  });

  it('goes on after the app was closed, and asks for the file again when it is gone', async () => {
    api.mockImplementation(server(MB));
    mockStore.fastque_studio_upload_c = 'file:///a.mp4';
    await resumeUploads('s', { id: 'p', media: [media('c', { receivedBytes: MB }), media('d', { status: 'READY' })] } as AiStudioProjectDto);
    await startUpload('s', 'p', media('z', { sizeBytes: 2.5 * MB }), 'file:///a.mp4').catch(() => undefined); // The queue is served in order.
    expect(chunks()[0]).toEqual([MB, MB]);
    expect(mockStore.fastque_studio_upload_c).toBeUndefined();
    api.mockClear();
    mockFile.exists = false;
    await startUpload('s', 'p', media('e'), 'file:///gone.mp4');
    expect(api).not.toHaveBeenCalled();
  });

  it('stops when the owner removes the file, and does not retry a refusal', async () => {
    api.mockImplementation(async () => { forgetUpload('f'); return { receivedBytes: MB }; });
    await startUpload('s', 'p', media('f'), 'file:///a.mp4');
    expect(chunks()).toHaveLength(1);
    api.mockReset().mockRejectedValue(new ApiError(404, { error: { code: 'X', message: 'gone' } }));
    await startUpload('s', 'p', media('g'), 'file:///a.mp4');
    expect(chunks()).toHaveLength(1);
  });

  it('tells the server the real size when the phone did not', async () => {
    api.mockImplementation(async (p: string, o?: { method?: string }) => (p.endsWith('/media') ? media('h') : server()(p, o as never)));
    await addFile('s', 'p', { uri: 'file:///a.mp4', name: 'a.mp4', kind: 'VIDEO', size: 0, role: 'AFTER' });
    expect(JSON.parse(api.mock.calls[0][1].body)).toEqual({ kind: 'VIDEO', name: 'a.mp4', sizeBytes: 2.5 * MB, role: 'AFTER' });
  });
});

describe('AI studio choices', () => {
  it('undoes and redoes, counting typed letters as one step', () => {
    let h = newHistory(settings);
    h = change(h, { title: 'N' }, 1000); h = change(h, { title: 'Ne' }, 1200); h = change(h, { title: 'New' }, 1400);
    h = change(h, { style: 'LUXURY' }, 1500);
    expect(change(h, { style: 'LUXURY' })).toBe(h);
    h = undo(h); expect(h.now).toMatchObject({ title: 'New', style: 'TRENDING' });
    h = undo(h); expect(h.now).toEqual(settings); expect(undo(h)).toBe(h);
    h = redo(redo(h)); expect(h.now).toMatchObject({ title: 'New', style: 'LUXURY' });
    h = change(undo(h), { format: '1:1' }); expect(h.next).toEqual([]);
  });
  it('moves items and reads what the phone picked', () => {
    expect(moveItem(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(toPicked({ uri: 'file:///x/clip.mov', type: 'video', fileSize: 9 } as never)).toEqual({ uri: 'file:///x/clip.mov', name: 'clip.mov', kind: 'VIDEO', size: 9, role: 'NONE' });
  });
  it('shares the finished file itself, and explains problems in the owner’s language', async () => {
    await shareRender({ id: 'r1', kind: 'REEL', downloadUrl: 'ai-studio/files/t' } as never);
    expect(apiDownloadFile).toHaveBeenCalledWith('ai-studio/files/t', 'fastque-r1.mp4');
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/x.mp4', expect.objectContaining({ mimeType: 'video/mp4' }));
    const e = new ApiError(402, { error: { code: 'AI_STUDIO_NO_CREDITS', message: 'No credits left' } });
    expect(studioError(e, false)).toBe('No credits left');
    expect(studioError(e, true)).not.toBe('No credits left');
  });
});

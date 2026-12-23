import { LaptopImageQueue, LAPTOP_QUEUE_LIMITS } from './laptop-image-queue';

const job = (userId: string) => ({ userId, styleName: 'Fade', payment: 'free', photo: Buffer.from('x') });

describe('LaptopImageQueue', () => {
  it('is online only while the image computer keeps asking', () => {
    let at = 1_000_000;
    const q = new LaptopImageQueue<string>(() => at);
    expect(q.workerOnline()).toBe(false);
    q.seen();
    expect(q.workerOnline()).toBe(true);
    at += LAPTOP_QUEUE_LIMITS.workerSilentMs + 1;
    expect(q.workerOnline()).toBe(false);
  });

  it('allows one open job per customer, hands out the oldest first and drops the photo when done', () => {
    const q = new LaptopImageQueue<string>();
    const a = q.add(job('a'));
    q.add(job('b'));
    expect(q.accepts('a')).toBe(false);
    expect(q.take()?.id).toBe(a.id);
    q.move(a, 'done');
    expect(a.photo).toBeNull();
    expect(q.accepts('a')).toBe(true);
  });

  it('fails a job that waited too long exactly once', () => {
    let at = 0;
    const q = new LaptopImageQueue<string>(() => at);
    q.add(job('a'));
    at = LAPTOP_QUEUE_LIMITS.queuedMs + 1;
    expect(q.sweep()).toHaveLength(1);
    expect(q.sweep()).toHaveLength(0);
  });
});

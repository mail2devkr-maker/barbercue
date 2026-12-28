import { MaDailyService } from './ma-daily.service';

type Job = { kind: string; key: string };
const service = () => {
  const added: Job[] = [];
  const handlers = new Map<string, (p: { day: string }) => Promise<void>>();
  const jobs = {
    on: (kind: string, run: (p: { day: string }) => Promise<void>) =>
      handlers.set(kind, run),
    add: (j: Job) => {
      added.push(j);
      return Promise.resolve(true);
    },
  };
  const no = undefined as never;
  const daily = new MaDailyService(no, no, jobs as never, no, no, no, no, no);
  jest.spyOn(daily, 'run').mockResolvedValue({ started: [], notes: [] });
  daily.onModuleInit();
  return { daily, added, handlers, kinds: () => added.map((j) => j.kind) };
};

describe('MaDailyService: how often the agent wakes', () => {
  const before = { ...process.env };
  afterEach(() => {
    process.env = { ...before };
  });

  it('plans nothing while the agent is off', async () => {
    delete process.env.MARKETING_AGENT_ENABLED;
    const s = service();
    await s.daily.onApplicationBootstrap();
    expect(s.kinds()).toEqual([]);
  });

  it('wakes once a day in draft mode, and looks for owners then', async () => {
    process.env.MARKETING_AGENT_ENABLED = 'true';
    delete process.env.MARKETING_AGENT_LIVE_ENABLED;
    const s = service();
    await s.daily.onApplicationBootstrap();
    expect(s.kinds()).toEqual(['DAILY']);
    await s.handlers.get('DAILY')!({ day: '2026-12-29' });
    expect(s.kinds()).toEqual(['DAILY', 'DAILY', 'LEADS']);
    expect(s.added[2].key).toBe('leads:2026-12-29');
  });

  it('looks every hour once live publishing is allowed', async () => {
    process.env.MARKETING_AGENT_ENABLED = 'true';
    process.env.MARKETING_AGENT_LIVE_ENABLED = 'true';
    const s = service();
    await s.daily.onApplicationBootstrap();
    expect(s.kinds()).toEqual(['DAILY', 'HOURLY']);
    await s.handlers.get('HOURLY')!({ day: '' });
    expect(s.kinds().slice(2)).toEqual(['DAILY', 'HOURLY', 'LEADS', 'ADS']);
  });
});

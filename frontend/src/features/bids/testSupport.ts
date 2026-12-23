import type { MyBid } from './useMyBids';
import type { OpenJob } from '@/features/openJobs/useOpenJobs';

const BEZANIJSKA = { id: 301, name: 'Bežanijska kosa', parentId: 30, parentName: 'Novi Beograd' };
const ELECTRICAL = { id: 2, name: 'Electrical' };

export const openJob = (over: Partial<OpenJob> = {}): OpenJob => ({
  id: 'j1', number: 14, title: 'Light switch sparks', description: 'The switch in the hall sparks when I turn it on.',
  trade: ELECTRICAL, area: BEZANIJSKA, street: 'Jurija Gagarina', createdAt: '2026-12-08T10:00:00Z', photoCount: 0, ...over,
});

export const myBid = (over: Partial<MyBid> = {}): MyBid => ({
  id: 'b1', status: 'active', arrivalWindowStart: '2026-12-22T09:00:00Z', arrivalWindowEnd: '2026-12-22T11:00:00Z',
  diagnosticFee: 1500, hourlyRate: 2500, note: null, createdAt: '2026-12-21T10:00:00Z',
  jobId: 'j1', jobNumber: 12, jobTitle: 'Dishwasher does not drain', jobTrade: { id: 1, name: 'Appliance repair' },
  jobArea: { id: 122, name: 'Čubura', parentId: 12, parentName: 'Vračar' }, jobStreet: 'Njegoševa', jobStatus: 'open', ...over,
});

export const page = <T,>(items: T[], nextCursor: string | null = null) => ({ items, nextCursor });

import type { WorkerJob } from '@/features/jobs/useWorkerJob';

export const workerJob = (over: Partial<WorkerJob> = {}): WorkerJob => ({
  id: 'j1', number: 14, title: 'Light switch sparks', description: 'The switch in the hall sparks when I turn it on.',
  trade: ELECTRICAL, area: BEZANIJSKA, street: 'Jurija Gagarina', status: 'open', createdAt: '2026-12-08T10:00:00Z',
  photoCount: 0, photos: [], myBid: null, ...over,
});

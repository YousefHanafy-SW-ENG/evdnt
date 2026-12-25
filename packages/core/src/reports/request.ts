import { z } from 'zod';
import { getMeta, listMeta, metaKeys, setMeta, type Transaction } from '../daily/meta';
import type { Database } from '../db/client';
import { REPORT_PERIODS, type ReportTarget } from './periods';

/**
 * A report asked for on a server without an AI. It waits in the database until the next evdnt on a
 * laptop. `replace` is the edited version that may be replaced.
 */
export interface ReportRequest extends ReportTarget {
  replace?: string;
}

const PREFIX = metaKeys.reportRequest('', '').slice(0, -1);
const keySchema = z.tuple([z.enum(REPORT_PERIODS), z.iso.date()]);

export const requestReport = (tx: Transaction, { period, start, replace = '' }: ReportRequest) =>
  setMeta(tx, metaKeys.reportRequest(period, start), replace);

export const isRequested = async (db: Database, { period, start }: ReportTarget) =>
  (await getMeta(db, metaKeys.reportRequest(period, start))) !== undefined;

export async function listRequests(db: Database): Promise<ReportRequest[]> {
  return [...(await listMeta(db, PREFIX))].flatMap(([key, replace]) => {
    const { data } = keySchema.safeParse(key.slice(PREFIX.length).split(':'));
    return data ? [{ period: data[0], start: data[1], ...(replace && { replace }) }] : [];
  });
}

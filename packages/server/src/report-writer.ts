import {
  draftReport,
  findReport,
  isRequested,
  localDate,
  periodName,
  reasonOf,
  reportVersion,
  requestReport,
  saveReport,
  type AiProvider,
  type Database,
  type ReportPeriod,
  type ReportTarget,
} from '@evdnt/core';
import type { Editor } from './edit';
import { ApiError } from './errors';
import * as log from './log';
import type { ReportReply } from './types';

type Job = { state: 'running' } | { state: 'failed'; reason: string };

/**
 * Writes reports for the dashboard. It goes on when the browser leaves the page, writes one report
 * at a time, and never the same one twice at once.
 */
export class ReportWriter {
  readonly #jobs = new Map<string, Job>();
  #last: Promise<void> = Promise.resolve();
  #isStopped = false;

  constructor(
    private readonly db: Database,
    private readonly editor: Editor,
    private readonly ai: AiProvider | undefined,
    private readonly lock: () => Promise<() => void>,
    private readonly onError: (message: string) => void,
  ) {}

  async view(query: { period: ReportPeriod; date?: string }): Promise<ReportReply> {
    // Looked up first: a report that is saved in between then shows up one question later.
    const jobs = new Map(this.#jobs);
    const report = await log.getReport(this.db, query);
    const job = jobs.get(keyOf(report));
    const isWaiting = !job && (await isRequested(this.db, report));
    return { ...report, writing: job ?? { state: isWaiting ? 'requested' : 'idle' } };
  }

  /** Returns as soon as the work has begun, or has been asked for. */
  async start(target: ReportTarget, replaceEdits = false): Promise<void> {
    const { items } = await log.getReport(this.db, { period: target.period, date: target.start });
    if (items === 0) throw new ApiError(400, 'bad_request', `There are no entries for ${periodName(target)}.`);
    const report = await findReport(this.db, target);
    if (report?.edited && !replaceEdits) {
      throw new ApiError(409, 'edited', 'This report has your own edits. Confirm that they can be replaced.');
    }
    const replace = report?.edited ? reportVersion(report) : undefined;
    if (!this.ai) {
      await this.editor.write((tx) => requestReport(tx, { ...target, replace }));
      return;
    }
    // Nothing is awaited between this check and the mark, so two clicks start one job.
    const key = keyOf(target);
    if (this.#jobs.get(key)?.state === 'running') return;
    this.#jobs.set(key, { state: 'running' });
    const { ai } = this;
    this.#last = this.#last.then(async () => {
      const reason = await this.#write(ai, target, replace).catch((error: unknown) => {
        if (!this.#isStopped) this.onError(`Writing a report failed: ${reasonOf(error)}`);
        return reasonOf(error);
      });
      if (reason) this.#jobs.set(key, { state: 'failed', reason });
      else this.#jobs.delete(key);
    });
  }

  /** Returns why it did not work, if so. */
  async #write(ai: AiProvider, target: ReportTarget, replace: string | undefined): Promise<string | undefined> {
    if (this.#isStopped) return 'evdnt was stopped.';
    const release = await this.lock();
    try {
      const result = await draftReport(this.db, ai, target, localDate(new Date()));
      if (this.#isStopped) return 'evdnt was stopped.';
      if (result.status === 'empty') return 'Its entries are gone.';
      if (result.status === 'failed') return reasonOf(new Error(result.reason));
      const isSaved = await this.editor.write((tx) => saveReport(tx, target, result.draft, { replace }));
      return isSaved ? undefined : 'You edited the report in the meantime, so your text was kept.';
    } finally {
      release();
    }
  }

  async stop(): Promise<void> {
    this.#isStopped = true;
    this.ai?.stop?.();
    await this.#last;
  }
}

const keyOf = ({ period, start }: ReportTarget) => `${period}:${start}`;

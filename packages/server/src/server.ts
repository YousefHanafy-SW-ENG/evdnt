import fastifyStatic from '@fastify/static';
import { acquireRunLock, periodStart, type AiProvider, type Database } from '@evdnt/core';
import fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { Editor } from './edit';
import { ApiError, errorHandler, notFound } from './errors';
import * as log from './log';
import { ReportWriter } from './report-writer';
import * as schemas from './schemas';
import type {
  Day,
  DaysReply,
  ItemsReply,
  Project,
  ProjectsReply,
  ReportReply,
  SearchReply,
  StatsReply,
  StatusReply,
  WorkItem,
} from './types';

export interface ServerOptions {
  db: Database;
  /** The built web app. */
  webFolder?: string;
  /** Lets another evdnt on this laptop see which database this server shows. */
  databaseId?: string;
  /** The main AI, which writes reports. Without one, writing a report says why, from `aiMissing`. */
  ai?: AiProvider;
  aiMissing?: string;
  /** Keeps a report and a run of evdnt on this laptop apart. */
  lock?: () => Promise<() => void>;
  /** For errors that the browser is not told about. */
  onError?: (message: string) => void;
}

export const DATABASE_HEADER = 'x-evdnt-database';
/** Connections from this laptop only. */
const HOST = '127.0.0.1';
const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'];

const SECURITY_HEADERS = {
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  // UI libraries add their own styles, so only styles may be inline.
  'content-security-policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

/** Starts the server, for this laptop only. */
export async function startServer(options: ServerOptions & { port: number }) {
  const { port } = options;
  const app = await createServer(options);
  try {
    await app.listen({ host: HOST, port });
  } catch (error) {
    await app.close();
    throw error;
  }
  const address = app.server.address();
  return { app, port: typeof address === 'object' && address ? address.port : port };
}

export async function createServer(options: ServerOptions): Promise<FastifyInstance> {
  const { db, webFolder, databaseId, onError = () => {} } = options;
  const editor = new Editor(db);
  const writer = new ReportWriter(db, editor, options.ai, options.lock ?? acquireRunLock, onError, options.aiMissing);

  const app = fastify({ forceCloseConnections: true, bodyLimit: 1024 * 1024 });
  app.setErrorHandler(errorHandler(onError));
  app.addHook('onClose', () => writer.stop());

  app.addHook('onRequest', async (request, reply) => {
    reply.headers(SECURITY_HEADERS);
    if (databaseId) reply.header(DATABASE_HEADER, databaseId);
    checkOrigin(request);
  });
  app.addHook('onSend', async (request, reply) => {
    if (reply.hasHeader('cache-control')) return;
    // Vite puts a hash in the names of these files.
    const isAsset = request.url.startsWith('/assets/') && reply.statusCode === 200;
    reply.header('cache-control', isAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
  });

  await app.register(
    async (api) => {
      api.addHook('onRequest', async (_request, reply) => {
        reply.header('cache-control', 'no-store');
      });
      addRoutes(api, db, editor, writer);
      api.setNotFoundHandler(async () => {
        throw notFound('This address');
      });
    },
    { prefix: '/api' },
  );

  if (webFolder) {
    // One route per file: a wildcard would also take the unknown addresses under /api.
    await app.register(fastifyStatic, { root: webFolder, wildcard: false, cacheControl: false, dotfiles: 'ignore' });
  }
  app.setNotFoundHandler(async (request, reply) => {
    // The web app has its own addresses, such as /projects.
    const isPage = request.method === 'GET' && request.headers.accept?.includes('text/html');
    if (webFolder && isPage) return reply.code(200).sendFile('index.html');
    throw notFound('This address');
  });
  return app;
}

/**
 * Keeps other websites out. The Host has to be this computer, because a site can point its own name
 * at 127.0.0.1. Browsers say where a request comes from, and that has to be here.
 */
function checkOrigin(request: FastifyRequest): void {
  const host = request.headers.host?.toLowerCase() ?? '';
  if (!LOCAL_NAMES.includes(host.replace(/:\d+$/, ''))) {
    throw new ApiError(403, 'forbidden', 'Open the dashboard at the address that evdnt printed.');
  }
  const site = request.headers['sec-fetch-site'];
  const isForeignSite = site !== undefined && site !== 'same-origin' && site !== 'none';
  const isForeignApiCall = isForeignSite && request.routeOptions.url?.startsWith('/api') === true;
  const { origin } = request.headers;
  const isForeignOrigin = origin !== undefined && origin.toLowerCase() !== `http://${host}`;
  if (isForeignApiCall || isForeignOrigin) {
    throw new ApiError(403, 'forbidden', 'Other websites may not use the dashboard.');
  }
}

function addRoutes(api: FastifyInstance, db: Database, editor: Editor, writer: ReportWriter): void {
  api.get('/status', async (request): Promise<StatusReply> => {
    schemas.noQuery.parse(request.query);
    return log.getStatus(db);
  });

  api.get('/days', async (request): Promise<DaysReply> => log.getDays(db, schemas.daysQuery.parse(request.query)));
  api.get('/days/:date', async (request): Promise<Day> => {
    return log.getDay(db, schemas.dateParams.parse(request.params).date);
  });

  api.get('/items', async (request): Promise<ItemsReply> => {
    return log.getItems(db, schemas.itemsQuery.parse(request.query));
  });
  api.get('/items/:id', async (request): Promise<WorkItem> => {
    return log.getItem(db, schemas.idParams.parse(request.params).id);
  });
  api.patch('/items/:id', async (request): Promise<WorkItem> => {
    const { id } = schemas.idParams.parse(request.params);
    await editor.editItem(id, schemas.itemPatchSchema.parse(request.body));
    return log.getItem(db, id);
  });

  api.get('/projects', async (request): Promise<ProjectsReply> => {
    return log.getProjects(db, schemas.projectsQuery.parse(request.query).hidden);
  });
  api.patch('/projects/:id', async (request): Promise<Project> => {
    const { id } = schemas.idParams.parse(request.params);
    await editor.editProject(id, schemas.projectPatchSchema.parse(request.body));
    return log.getProject(db, id);
  });

  api.get('/reports', async (request): Promise<ReportReply> => {
    return writer.view(schemas.reportsQuery.parse(request.query));
  });
  api.post('/reports/:period/generate', async (request): Promise<ReportReply> => {
    const { period } = schemas.periodParams.parse(request.params);
    const { date, replaceEdits } = schemas.generateSchema.parse(request.body);
    await writer.start({ period, start: periodStart(period, date) }, replaceEdits);
    return writer.view({ period, date });
  });
  api.patch('/reports/:id', async (request): Promise<ReportReply> => {
    const { id } = schemas.idParams.parse(request.params);
    await editor.editReport(id, schemas.reportPatchSchema.parse(request.body));
    const target = await log.findReportTarget(db, id);
    return writer.view({ period: target.period, date: target.start });
  });

  api.get('/stats', async (request): Promise<StatsReply> => {
    return log.getStats(db, schemas.statsQuery.parse(request.query).year);
  });
  api.get('/search', async (request): Promise<SearchReply> => {
    return log.search(db, schemas.searchQuery.parse(request.query).q);
  });
}

import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { CapturedSession } from '../capture/index';
import type { Database } from '../db/client';
import { commits, projects, sessions } from '../db/schema';
import { findRepo, GitError, readHistory, type Repo } from '../git/index';
import { redact } from '../redact/index';
import { commitKey } from './inputs';
import { joinProjects } from './join';
import { deleteMeta, getMeta, listMeta, metaKeys, setMeta } from './meta';

export type Project = typeof projects.$inferSelect;

/** Where a session's work belongs. */
export interface Place {
  repoKey: string;
  name: string;
  /** A folder inside the repo, if there is one. */
  folder?: string;
  /** The repo's own folder, see `Repo`. */
  root?: string;
  /** The session's folder no longer exists, so this is only a guess. */
  isGone?: boolean;
}

/** Finds the repo or folder each session belongs to. Does not need the database. */
export class ProjectLocator {
  readonly #onGitError: (message: string) => void;
  readonly #repos = new Map<string, Promise<Repo | undefined>>();

  constructor(onGitError: (message: string) => void = () => {}) {
    this.#onGitError = onGitError;
  }

  async locate(session: CapturedSession): Promise<Place> {
    const cwd = resolve(session.cwd);
    const folder = await nearestFolder(cwd);
    const home = await nearestFolder(homedir());
    const isGone = (await exactFolder(cwd)) === undefined;
    if (!isGone && folder === home) return this.#locateByFiles(session, home);

    const repo = !isGone || folder !== home ? await this.#repo(folder) : undefined;
    if (repo) return { repoKey: repo.key, name: repoName(repo.key, cwd), folder, root: repo.root, isGone };
    const path = isGone ? cwd : folder;
    return { repoKey: path, name: basename(path) || path, isGone };
  }

  /** A session started in the home folder belongs to the one repo it changed, or to “Other”. */
  async #locateByFiles(session: CapturedSession, home: string): Promise<Place> {
    const homeKey = (await this.#repo(home))?.key;
    const repos = new Map<string, { folder: string; root: string }>();
    for (const file of session.extract.filesTouched) {
      const folder = await nearestFolder(dirname(resolve(home, file)));
      const found = await this.#repo(folder);
      if (found && found.key !== homeKey && !repos.has(found.key)) repos.set(found.key, { folder, root: found.root });
    }
    const [only] = repos;
    if (!only || repos.size > 1) return { repoKey: 'other', name: 'Other' };
    const [repoKey, { folder, root }] = only;
    return { repoKey, name: repoName(repoKey, folder), folder, root };
  }

  #repo(folder: string): Promise<Repo | undefined> {
    let repo = this.#repos.get(folder);
    if (!repo) {
      repo = findRepo(folder).catch((error: unknown) => {
        if (!(error instanceof GitError)) throw error;
        this.#onGitError(error.message);
        return undefined;
      });
      this.#repos.set(folder, repo);
    }
    return repo;
  }
}

/** What evdnt knows about a repo's folder from the last run. */
interface KnownFolder {
  projectId: string;
  repoKey: string;
}

/** Finds, or creates, the project each session belongs to. */
export class ProjectFinder {
  /** Folders inside each project's repo, by project id. */
  readonly folders = new Map<string, Set<string>>();
  readonly #db: Database;
  readonly #locator: ProjectLocator;
  readonly #onGitError: (message: string) => void;
  readonly #onJoin: (project: Project) => void;
  /** Project ids by place, for this run. */
  readonly #found = new Map<string, string>();
  readonly #projects = new Map<string, Project>();

  constructor(db: Database, onGitError: (message: string) => void, onJoin: (project: Project) => void = () => {}) {
    this.#db = db;
    this.#onGitError = onGitError;
    this.#onJoin = onJoin;
    this.#locator = new ProjectLocator(onGitError);
  }

  /** A later session can join two projects, so ask again for each session after asking for all. */
  async find(session: CapturedSession): Promise<Project> {
    const place = await this.#locator.locate(session);
    if (place.isGone) {
      // Such as a removed worktree. An earlier run may know its project.
      const [saved] = await this.#db
        .select({ project: projects })
        .from(sessions)
        .innerJoin(projects, eq(projects.id, sessions.projectId))
        .where(and(eq(sessions.source, session.source), eq(sessions.externalId, session.externalId)));
      if (saved) return saved.project;
    }

    const key = JSON.stringify([place.root, place.repoKey]);
    let project = this.#projects.get(this.#found.get(key) ?? '');
    if (!project) {
      project = await this.#identify(place);
      this.#found.set(key, project.id);
      this.#projects.set(project.id, project);
    }
    if (place.folder) {
      const folders = this.folders.get(project.id) ?? new Set();
      this.folders.set(project.id, folders.add(place.folder));
    }
    return project;
  }

  /** Adds the folders of the repos that evdnt knows from earlier runs. */
  async addKnownFolders(): Promise<void> {
    for (const { folder, project } of await listKnownRepos(this.#db, this.#onGitError)) {
      this.folders.set(project.id, (this.folders.get(project.id) ?? new Set()).add(folder));
    }
  }

  /** The project of a place. A repo that evdnt knows keeps its project when its address changes. */
  async #identify({ repoKey, name, folder, root }: Place): Promise<Project> {
    const byAddress = await this.#byKey(repoKey);
    if (!folder || !root) return byAddress ?? this.#create(repoKey, name);

    const value = await getMeta(this.#db, metaKeys.repoFolder(root));
    const last = value ? (JSON.parse(value) as KnownFolder) : undefined;
    const known = (last && (await this.#byId(last.projectId))) ?? (await this.#byKey(root));
    let project: Project;
    try {
      project = await this.#match({ repoKey, name, folder, root }, byAddress, known, last?.repoKey);
    } catch (error) {
      if (!(error instanceof GitError)) throw error;
      // Decided in the next run, when git works again.
      this.#onGitError(error.message);
      return known ?? byAddress ?? this.#create(repoKey, name);
    }
    const now = JSON.stringify({ projectId: project.id, repoKey } satisfies KnownFolder);
    if (now !== value) await setMeta(this.#db, metaKeys.repoFolder(root), now);
    return project;
  }

  async #match(
    { repoKey, name, folder, root }: Place & { folder: string; root: string },
    byAddress: Project | undefined,
    known: Project | undefined,
    lastKey: string | undefined,
  ): Promise<Project> {
    const compare = (project: Project) => compareHistory(this.#db, project, folder);

    if (known && known.id !== byAddress?.id && (await compare(known)) === 'same') {
      // Another copy of the repo can have the new address already, and this one still the old one.
      const isNewAddress = repoKey !== root && repoKey !== lastKey;
      if (!byAddress) return isNewAddress ? this.#setAddress(known, repoKey) : known;
      const other = await compare(byAddress);
      if (other === 'different' || (other === 'unknown' && !isNewAddress)) return known;
      return this.#join(known, byAddress, isNewAddress ? repoKey : known.repoKey);
    }

    // Without a remote the address is only a folder, which can hold another repo by now.
    const isReused = byAddress && repoKey === root && (await compare(byAddress)) === 'different';
    if (byAddress && !isReused) return byAddress;
    const oldId = await getMeta(this.#db, metaKeys.oldAddress(repoKey));
    const old = oldId ? await this.#byId(oldId) : undefined;
    const isOld = old !== undefined && (await compare(old)) === 'same';
    if (byAddress) await this.#setAddress(byAddress, `${root}#${byAddress.id.slice(-8)}`);
    if (isOld) return byAddress ? this.#setAddress(old, repoKey) : old;
    return this.#create(repoKey, name);
  }

  async #setAddress(project: Project, repoKey: string): Promise<Project> {
    return this.#db.transaction(async (tx) => {
      await deleteMeta(tx, metaKeys.oldAddress(repoKey));
      await setMeta(tx, metaKeys.oldAddress(project.repoKey), project.id);
      const [row] = await tx.update(projects).set({ repoKey }).where(eq(projects.id, project.id)).returning();
      return row!;
    });
  }

  async #join(a: Project, b: Project, repoKey: string): Promise<Project> {
    const joined = await joinProjects(this.#db, a, b, repoKey);
    const gone = joined.id === a.id ? b.id : a.id;
    this.#projects.set(joined.id, joined);
    for (const [key, id] of this.#found) if (id === gone) this.#found.set(key, joined.id);
    const folders = [...(this.folders.get(gone) ?? []), ...(this.folders.get(joined.id) ?? [])];
    this.folders.delete(gone);
    this.folders.set(joined.id, new Set(folders));
    this.#onJoin(joined);
    return joined;
  }

  async #byKey(repoKey: string): Promise<Project | undefined> {
    return (await this.#db.select().from(projects).where(eq(projects.repoKey, repoKey)))[0];
  }

  async #byId(id: string): Promise<Project | undefined> {
    return (await this.#db.select().from(projects).where(eq(projects.id, id)))[0];
  }

  async #create(repoKey: string, name: string): Promise<Project> {
    return (await this.#db.insert(projects).values({ repoKey, name }).returning())[0]!;
  }
}

/** The folders of repos from earlier runs that still hold the same repo. Changes nothing. */
export async function listKnownRepos(
  db: Database,
  onGitError: (message: string) => void = () => {},
): Promise<{ folder: string; project: Project }[]> {
  const known: { folder: string; project: Project }[] = [];
  const prefix = metaKeys.repoFolder('');
  for (const [key, value] of await listMeta(db, prefix)) {
    const folder = key.slice(prefix.length);
    const { projectId, repoKey } = JSON.parse(value) as KnownFolder;
    const [project] = await db.select().from(projects).where(eq(projects.id, projectId));
    if (!project) continue;
    try {
      const repo = await findRepo(folder);
      if (!repo) continue;
      // Another repo can be in this folder by now.
      const isSame = repo.key === repoKey || (await compareHistory(db, project, folder)) === 'same';
      if (isSame) known.push({ folder, project });
    } catch (error) {
      if (!(error instanceof GitError)) throw error;
      onGitError(error.message);
    }
  }
  return known;
}

/**
 * Whether a folder holds the repo of a project: it has a commit that was saved for it, also when a
 * rebase gave it a new sha. `unknown` when no commit was saved.
 */
async function compareHistory(
  db: Database,
  project: Project,
  folder: string,
): Promise<'same' | 'different' | 'unknown'> {
  const saved = await db.select().from(commits).where(eq(commits.projectId, project.id));
  if (saved.length === 0) return 'unknown';
  const shas = new Set(saved.map((c) => c.sha));
  const times = new Set(saved.map((c) => +c.committedAt));
  const keys = new Set(saved.map(commitKey));
  // A day of margin, for a clock that was wrong.
  const since = new Date(Math.min(...times) - 24 * 3600_000);
  const isSaved = (c: { sha: string; committedAt: Date; message: string }) =>
    shas.has(c.sha) ||
    (times.has(+c.committedAt) && keys.has(commitKey({ ...c, message: redact(c.message).text })));
  return (await readHistory(folder, since)).some(isSaved) ? 'same' : 'different';
}

function exactFolder(path: string): Promise<string | undefined> {
  return realpath(path).catch(() => undefined);
}

/** The folder itself, without symlinks, or the closest parent that still exists. */
async function nearestFolder(path: string): Promise<string> {
  const real = await exactFolder(path);
  if (real) return real;
  const parent = dirname(path);
  return parent === path ? path : nearestFolder(parent);
}

/** The repo's name. Keys are in lower case, so the spelling comes from the folder if it can. */
function repoName(repoKey: string, folder: string): string {
  const name = basename(repoKey);
  return folder.split(/[\\/]/).find((part) => part.toLowerCase() === name.toLowerCase()) ?? name;
}

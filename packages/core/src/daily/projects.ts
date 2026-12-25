import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { CapturedSession } from '../capture/index';
import type { Database } from '../db/client';
import { projects, sessions } from '../db/schema';
import { findRepoKey, GitError } from '../git/index';

export type Project = typeof projects.$inferSelect;

/** Where a session's work belongs. */
interface Place {
  repoKey: string;
  name: string;
  /** A folder inside the repo, if there is one. */
  folder?: string;
  /** The session's folder no longer exists, so this is only a guess. */
  isGone?: boolean;
}

/** Finds the repo or folder each session belongs to. Does not need the database. */
export class ProjectLocator {
  readonly #onGitError: (message: string) => void;
  readonly #repoKeys = new Map<string, Promise<string | undefined>>();

  constructor(onGitError: (message: string) => void = () => {}) {
    this.#onGitError = onGitError;
  }

  async locate(session: CapturedSession): Promise<Place> {
    const cwd = resolve(session.cwd);
    const folder = await nearestFolder(cwd);
    const home = await nearestFolder(homedir());
    const isGone = (await exactFolder(cwd)) === undefined;
    if (!isGone && folder === home) return this.#locateByFiles(session, home);

    const key = !isGone || folder !== home ? await this.#repoKey(folder) : undefined;
    if (key) return { repoKey: key, name: repoName(key, cwd), folder, isGone };
    const path = isGone ? cwd : folder;
    return { repoKey: path, name: basename(path) || path, isGone };
  }

  /** A session started in the home folder belongs to the one repo it changed, or to “Other”. */
  async #locateByFiles(session: CapturedSession, home: string): Promise<Place> {
    const homeKey = await this.#repoKey(home);
    const repos = new Map<string, string>();
    for (const file of session.extract.filesTouched) {
      const folder = await nearestFolder(dirname(resolve(home, file)));
      const key = await this.#repoKey(folder);
      if (key && key !== homeKey && !repos.has(key)) repos.set(key, folder);
    }
    const [repo] = repos;
    if (!repo || repos.size > 1) return { repoKey: 'other', name: 'Other' };
    return { repoKey: repo[0], name: repoName(repo[0], repo[1]), folder: repo[1] };
  }

  #repoKey(folder: string): Promise<string | undefined> {
    let key = this.#repoKeys.get(folder);
    if (!key) {
      key = findRepoKey(folder).catch((error: unknown) => {
        if (!(error instanceof GitError)) throw error;
        this.#onGitError(error.message);
        return undefined;
      });
      this.#repoKeys.set(folder, key);
    }
    return key;
  }
}

/** Finds, or creates, the project each session belongs to. */
export class ProjectFinder {
  /** Folders inside each project's repo, by project id. */
  readonly folders = new Map<string, Set<string>>();
  readonly #db: Database;
  readonly #locator: ProjectLocator;
  readonly #projects = new Map<string, Project>();

  constructor(db: Database, onGitError: (message: string) => void) {
    this.#db = db;
    this.#locator = new ProjectLocator(onGitError);
  }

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
    return this.#project(place);
  }

  async #project({ repoKey, name, folder }: Place): Promise<Project> {
    let project = this.#projects.get(repoKey);
    if (!project) {
      await this.#db.insert(projects).values({ repoKey, name }).onConflictDoNothing();
      [project] = await this.#db.select().from(projects).where(eq(projects.repoKey, repoKey));
      this.#projects.set(repoKey, project!);
    }
    if (folder) {
      const folders = this.folders.get(project!.id) ?? new Set();
      this.folders.set(project!.id, folders.add(folder));
    }
    return project!;
  }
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

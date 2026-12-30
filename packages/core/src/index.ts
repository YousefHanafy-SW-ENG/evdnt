export { databaseId, openDatabase, type Database } from './db/client';
export { newId } from './db/id';
export * from './db/schema';
export * from './capture/index';
export * from './redact/index';
export * from './git/index';
export * from './ai/index';
export {
  addEmail,
  addFolder,
  AI_PROVIDERS,
  answerDefaultFolder,
  configPath,
  DEFAULT_SOURCES,
  detectFolderTool,
  readConfig,
  saveFolders,
  SESSION_TOOLS,
  setMainAi,
  unlistedDefaultFolders,
  type AiProviderId,
  type Config,
} from './config';
export * from './doctor';
export * from './first-run';
export { evdntHome, shortenHome } from './home';
export * from './daily/index';
export * from './reports/index';

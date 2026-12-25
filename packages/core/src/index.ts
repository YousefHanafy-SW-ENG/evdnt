export {
  connectDatabase,
  databaseFile,
  databaseId,
  isDatabaseNewer,
  NewerDatabaseError,
  openDatabase,
  type Database,
  type DatabaseOptions,
} from './db/client';
export { newId } from './db/id';
export * from './db/schema';
export * from './capture/index';
export * from './redact/index';
export * from './git/index';
export * from './ai/index';
export { addEmail, addFolder, configPath, readConfig, saveFolders, updateConfig, type Config } from './config';
export * from './doctor';
export * from './first-run';
export { evdntHome, shortenHome } from './home';
export * from './daily/index';
export * from './online/index';
export * from './reports/index';

/**
 * 七、本地项目数据库类型与引擎入口（浏览器与 Node 共用 server/db-engine.mjs）。
 * 项目文件始终是唯一真源，数据库仅作索引、分页缓存与备份。
 */

export {
  DB_SCHEMA_VERSION, DB_FORMAT, sha256Hex, checkIntegrity, migrateState,
  ProjectDatabase, MemoryPersistence,
} from '../../server/db-engine.mjs';
export type {
  ResultKind, ProjectPreview, ProjectIndexEntry, ResultPageEntry, BackupRecord,
  DatabaseState, DatabasePersistence, Page, ProjectListQuery, DatabaseStats,
} from '../../server/db-engine.mjs';

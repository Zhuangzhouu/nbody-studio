export declare const ROLES: string[];
export declare const ACTIONS: string[];
export declare const ROLE_DESCRIPTIONS: Record<string, string>;

export declare function canonicalJson(value: unknown): string;
export declare function hashState(value: unknown): string;
export declare function can(role: string, action: string): boolean;

export interface Collab2ManagerOptions {
  maxMessageBytes?: number;
  maxMessagesPerSec?: number;
  roomTtlMs?: number;
  maxRooms?: number;
  maxClientsPerRoom?: number;
}

export interface Collab2OpEntry {
  seq: number;
  at: number;
  actorId: string;
  type: string;
  payload: unknown;
  hash: string;
}

export interface Collab2ChatMessage {
  id: string;
  at: number;
  from: string;
  name: string;
  text: string;
}

export interface Collab2Annotation {
  id: string;
  at: number;
  from: string;
  name: string;
  text: string;
  time?: number;
  body?: string | number;
}

export interface Collab2Task {
  id: string;
  at: number;
  from: string;
  name: string;
  title: string;
  design: unknown;
  status: string;
}

export interface Collab2Checkpoint {
  step: number;
  simTime: number;
  stateHash: string;
  uploadedBy: string;
  uploadedAt: number;
  summary?: unknown;
  data?: unknown;
}

export interface Collab2JoinResult {
  clientId: string;
  token: string;
  role: string;
  resumed: boolean;
  room: unknown;
}

export interface Collab2VerifyResult {
  match: boolean;
  authorityHash: string;
  checkpoint: Collab2Checkpoint | null;
  opLogSince: Collab2OpEntry[];
  lastSeq: number;
}

export interface Collab2Manager {
  rooms: Map<string, unknown>;
  can: typeof can;
  createRoom: (roomId: string, opts?: { password?: string | null; config?: unknown }) => unknown;
  join: (roomId: string, opts?: {
    name?: string; role?: string; token?: string | null; password?: string | null;
    config?: unknown; bytes?: number;
  }) => Collab2JoinResult;
  leave: (roomId: string, clientId: string) => void;
  authorize: (roomId: string, clientId: string, action: string) => unknown;
  applyOp: (roomId: string, clientId: string, op: { type: string; payload: unknown; bytes?: number }) => Collab2OpEntry;
  control: (roomId: string, clientId: string, run: { playing?: boolean; speed?: number; step?: number }) => Collab2OpEntry;
  presence: (roomId: string, clientId: string, p?: unknown) => Record<string, unknown>;
  uploadCheckpoint: (roomId: string, clientId: string, cp: unknown) => Collab2OpEntry;
  verifyState: (roomId: string, clientId: string, localHash: string) => Collab2VerifyResult;
  chat: (roomId: string, clientId: string, text: string) => Collab2ChatMessage;
  annotate: (roomId: string, clientId: string, ann: unknown) => Collab2Annotation;
  shareTask: (roomId: string, clientId: string, task: unknown) => Collab2Task;
  claimControl: (roomId: string, clientId: string) => { clientId: string; name: string };
  approveClaim: (roomId: string, clientId: string, targetId: string, approve: boolean) => Collab2OpEntry;
  setLock: (roomId: string, clientId: string, locked: boolean) => Collab2OpEntry;
  transferOwner: (roomId: string, clientId: string, targetId: string) => Collab2OpEntry;
  snapshot: (roomId: string, clientId: string) => Record<string, unknown>;
  cleanupExpired: (now?: number) => number;
  exportSession: (roomId: string, clientId: string) => Record<string, unknown>;
  maxMessageBytes: number;
}

export declare function createCollab2Manager(options?: Collab2ManagerOptions): Collab2Manager;

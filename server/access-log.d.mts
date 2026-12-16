export interface AccessEntry {
  t: string;
  service: string;
  ip: string;
  m: string;
  path: string;
  status: number;
  ua: string;
}

export declare const ACCESS_LOG: string;

export declare function recordAccess(
  req: unknown,
  res: unknown,
  service: string,
  opts?: { ws?: boolean; onlyHtml?: boolean },
): void;

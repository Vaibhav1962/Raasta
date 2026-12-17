export interface ClauseInUse {
  id: string;
  verified: boolean;
  needsManualCheck: boolean;
  usedIn: string[];
}
export function clausesInUse(rootDir?: string): ClauseInUse[];

export interface ChangedFile {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  changedLines: number[];
}

export interface ImpactNode {
  file: string;
  symbol?: string;
  depth: number;
  isTest: boolean;
}

export interface ImpactReport {
  range: string;
  changedFiles: ChangedFile[];
  impactedNodes: ImpactNode[];
  affectedTests: string[];
}

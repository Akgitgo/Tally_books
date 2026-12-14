export interface HygieneProblem {
  file: string;
  rule: string;
  why: string;
}
export declare const RULES: { id: string; test: (file: string) => boolean; why: string }[];
export declare function findProblems(files: string[]): HygieneProblem[];
export declare function findLineEndingProblems(files: string[], read?: (file: string) => Uint8Array): HygieneProblem[];

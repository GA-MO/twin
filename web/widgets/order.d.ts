export function isHeading(id: string): boolean;
export function groupsOf(ids: string[]): { heading: string | null; ids: string[] }[];
export function ordered(layout: string[], saved: unknown): string[];
export function renamedNow(renamed: Record<string, string>, ids: string[], layout: string[]): Record<string, string>;

const GATE_WORDS: Record<string, string> = { push: "the push", "shared-write": "the change others will see", delete: "the delete" };
export const gateWords = (gates: string[]) => gates.map((g) => GATE_WORDS[g] ?? g).join(" and ");
export const approveLabel = (gates: string[]) => `Approve ${gateWords(gates)}`;

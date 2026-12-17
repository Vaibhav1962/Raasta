import carRules from "../data/car-m-iv.json";
import type { RulesFile } from "./types";

export { decide } from "./engine";
export { classifyCause } from "./cause";
export * from "./types";

/** The rules file shipped in the repo. */
export const defaultRules = carRules as unknown as RulesFile;

import { defaultRules } from "../../../rules";

/** The DGCA document the rules were written from: the address in the rules file itself, so the footer cannot drift from it. */
export const DGCA_SOURCE_URL: string = String(defaultRules._meta.source_url ?? "");

/** Where feedback goes: the repository's Issues page. There is no email address on the site, on purpose. */
export const FEEDBACK_URL = "https://github.com/Vaibhav1962/Praapya/issues";

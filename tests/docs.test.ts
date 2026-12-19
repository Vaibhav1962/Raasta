// Item 8: the "Built on AWS" panel, the footer links, the privacy screen, the write-up and the README diagram.
// They have to be true, so these read the code and the infrastructure rather than repeat them.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { DGCA_SOURCE_URL, FEEDBACK_URL } from "../web/src/lib/links";
import { DRAFT_DAYS, FOLLOWED_DAYS } from "../web/src/lib/store";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const read = (p: string) => readFileSync(p, "utf8");
const stack = read("infra/lib/backend-stack.ts");

describe("Built on AWS, on /how", () => {
  it("lists the same services in both languages, each with what it does", () => {
    expect(en.how.aws.services.map((x) => x.name)).toEqual(hi.how.aws.services.map((x) => x.name));
    for (const sv of [...en.how.aws.services, ...hi.how.aws.services]) expect(sv.does.length).toBeGreaterThan(30);
    expect(read("web/src/screens/HowItDecides.tsx")).toContain("h.aws.services.map");
  });
  it("every service named is in the stack (or is the Amplify build file, or the CDK itself), and every service in the stack is named", () => {
    const named = en.how.aws.services.map((x) => x.name).join(" | ");
    const inStack: [RegExp, string][] = [
      [/new Table\(/, "DynamoDB"],
      [/StateMachine\(/, "Step Functions"],
      [/CfnSchedule\(/, "EventBridge Scheduler"],
      [/polly:SynthesizeSpeech/, "Polly"],
      [/LogGroup\(/, "CloudWatch"],
      [/LambdaFunction\(/, "Lambda"],
    ];
    for (const [re, name] of inStack) {
      expect(stack, name).toMatch(re);
      expect(named, name).toContain(name);
    }
    expect(read("infra/lib/dashboard.ts")).toContain("Dashboard(");
    expect(read("amplify.yml")).toContain("appRoot: web");
  });
  it("the counts it states match the stack: eight public function addresses, 180 days, two weeks of logs, 15-day gap", () => {
    expect((stack.match(/addPublicUrl\(this, "/g) ?? []).length).toBe(8);
    expect(en.how.aws.services[0]!.does).toContain("eight");
    expect(read("backend/claims.ts")).toMatch(/KEEP_DAYS = 180/);
    expect(en.how.aws.services[1]!.does).toContain("180 days");
    expect(read("infra/lib/function-url.ts")).toContain("TWO_WEEKS");
    expect(en.how.aws.services[5]!.does).toContain("two weeks");
    expect(read("infra/lib/ladder-timing.ts")).toMatch(/gapSeconds: 15 \* 86_400/);
  });
  it("the Lambda that works out an answer is described as storing nothing, as backend/decide.ts says", () => {
    expect(read("backend/decide.ts")).toContain("Nothing is stored");
    expect(en.how.where).toContain("stores nothing");
  });
});

describe('the word "server"', () => {
  it("is not used for what answers: it is the AWS function, and only where the page is set up with its address", () => {
    const strip = (s: unknown) => JSON.stringify(Object.values(s as object));
    for (const [name, text] of [["result.source", strip(en.result.source)], ["how.where", en.how.where], ["privacy", JSON.stringify(en.privacy)]] as const) {
      expect(text, name).not.toMatch(/server/i);
    }
    expect(strip(hi.result.source) + hi.how.where + strip(hi.privacy)).not.toContain("सर्वर");
    expect(en.how.where).toMatch(/set up with its AWS function/);
  });
});

describe("footer, privacy and feedback", () => {
  it("the DGCA link is the rules file's own source address", () => {
    expect(DGCA_SOURCE_URL).toBe(String(defaultRules._meta.source_url));
    expect(DGCA_SOURCE_URL).toMatch(/^https:\/\/www\.dgca\.gov\.in\//);
  });
  it("feedback goes to the repository's Issues page, and there is no email address anywhere in the footer or privacy text", () => {
    expect(FEEDBACK_URL).toBe("https://github.com/Vaibhav1962/Praapya/issues");
    expect(read("README.md")).toContain("github.com/Vaibhav1962/Praapya");
    const text = JSON.stringify([en.foot, hi.foot, en.privacy, hi.privacy]) + read("web/src/ui/Shell.tsx") + read("web/src/screens/Privacy.tsx");
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(text).not.toMatch(/mailto:/);
  });
  it("the footer has the three links, opening the outside ones safely", () => {
    const shell = read("web/src/ui/Shell.tsx");
    expect(shell).toContain('to="/privacy"');
    expect(shell.match(/target="_blank" rel="noopener noreferrer"/g)?.length).toBe(2);
    expect(shell).toContain("href={DGCA_SOURCE_URL}");
    expect(shell).toContain("href={FEEDBACK_URL}");
  });
  it("the privacy screen states the retention the store actually uses, and the router has the route", () => {
    expect(read("web/src/App.tsx")).toContain('<Route path="/privacy"');
    expect(read("web/src/screens/Privacy.tsx")).toContain("DRAFT_DAYS");
    expect(en.privacy.sections[0]!.items.join(" ")).toContain("{draft} days");
    expect(DRAFT_DAYS).toBe(7);
    expect(FOLLOWED_DAYS).toBe(60);
    expect(en.privacy.sections[0]!.items[0]).toMatch(/never stored/);
  });
});

describe("the write-up and the README", () => {
  const writeup = read("WRITEUP.md");
  const readme = read("README.md");
  it("WRITEUP.md is linked from the top of the README and is about a page and a half (it has a Legal and privacy section)", () => {
    expect(readme.split("\n").slice(0, 6).join("\n")).toContain("(WRITEUP.md)");
    expect(writeup.split(/\s+/).length).toBeLessThan(1400);
  });
  it("covers what was asked: problem, winter, built, each AWS service, not built, limits, next steps", () => {
    for (const h of ["The problem", "Why winter", "What is built", "AWS, and why", "not built", "Limits", "Next steps"]) expect(writeup, h).toContain(h);
    for (const sv of en.how.aws.services.map((x) => x.name.split(" and ")[0]!)) expect(writeup, sv).toContain(sv.replace("AWS ", "").replace("Amazon ", ""));
  });
  it("says what is true about verification and scope: no clause verified, domestic only, no AI in the decision", () => {
    const clauses: { verified?: boolean }[] = [];
    const walk = (o: unknown) => {
      if (o && typeof o === "object") {
        if ("paragraph" in o && "verified" in o) clauses.push(o as { verified?: boolean });
        for (const v of Object.values(o)) walk(v);
      }
    };
    walk(defaultRules);
    const verified = clauses.filter((c) => c.verified).length;
    // Every clause text is checked against the PDF by `npm run verify-clauses`; the write-up says so, and says the application of them is Praapya's own reading.
    expect(verified, "the write-up says all clause texts are verified").toBe(clauses.length);
    expect(writeup).toContain(`(${clauses.length} of them)`);
    expect(writeup).toContain("npm run verify-clauses");
    expect(writeup).toMatch(/not legal advice/);
    expect(writeup).toMatch(/at least one end in India, on any airline/);
    expect(writeup).toMatch(/Praapya.s reading of CAR 1\.1, 1\.2 and 1\.7, not legal advice/);
    expect(writeup).toMatch(/No AI model is in the decision path/);
  });
  it("the README has a Mermaid diagram that names each AWS service in the stack", () => {
    const m = readme.match(/```mermaid([\s\S]*?)```/);
    expect(m).not.toBeNull();
    for (const name of ["Polly", "DynamoDB", "Step Functions", "EventBridge", "CloudWatch", "Amplify", "Decide", "Audio", "ClaimCreate", "LadderStart", "RuleStatus"]) expect(m![1], name).toContain(name);
  });
});

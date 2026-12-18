// Raasta's backend: one Lambda per job, each behind its own function URL, each with its own role.
// Node 24, async handlers. Request bodies are never logged (the handlers have no logging in them).

import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { bundleHandler } from "./bundle";
import { addPublicUrl, functionRole } from "./function-url";

/** The settings every function shares. */
function nodeFunction(scope: Construct, id: string, file: string, extra: { memorySize?: number; reservedConcurrency?: number } = {}) {
  const { role, logGroup } = functionRole(scope, id);
  return new LambdaFunction(scope, id, {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromAsset(bundleHandler(id.toLowerCase(), file)),
    timeout: Duration.seconds(29),
    memorySize: extra.memorySize ?? 256,
    role,
    logGroup,
    ...(extra.reservedConcurrency ? { reservedConcurrentExecutions: extra.reservedConcurrency } : {}),
  });
}

/**
 * How many copies of the audio function may run at once. Reserved concurrency takes from the account's
 * shared pool, and AWS keeps at least 10 of it unreserved, so a new account with the default quota of 10
 * cannot reserve any (AWS answered: "decreases account's UnreservedConcurrentExecution below its minimum
 * value of [10]"). So it is left out unless RAASTA_AUDIO_RESERVED is set to a whole number, which works
 * once the account's concurrency quota has been raised.
 */
function audioReserved(): number | undefined {
  const v = process.env.RAASTA_AUDIO_RESERVED;
  if (v === undefined || v === "" || v === "off") return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error('RAASTA_AUDIO_RESERVED must be a whole number or "off"');
  return n;
}

export class BackendStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // Step 2: the rules engine. It reads nothing, writes nothing and calls nothing, so its role has no permissions.
    const decide = nodeFunction(this, "Decide", "decide.ts");
    new CfnOutput(this, "DecideEndpoint", { value: addPublicUrl(this, "Decide", decide, ["POST"]) });

    // Step 3: Polly's Hindi voice. Its role can call polly:SynthesizeSpeech and nothing else.
    const audio = nodeFunction(this, "Audio", "audio.ts", { reservedConcurrency: audioReserved() });
    audio.addToRolePolicy(new PolicyStatement({ actions: ["polly:SynthesizeSpeech"], resources: ["*"] }));
    new CfnOutput(this, "AudioEndpoint", { value: addPublicUrl(this, "Audio", audio, ["POST"]) });
  }
}

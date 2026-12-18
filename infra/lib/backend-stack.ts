// Raasta's backend: one Lambda per job, each behind its own function URL, each with its own role.
// Node 24, async handlers. Request bodies are never logged (the handlers have no logging in them).

import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { bundleHandler } from "./bundle";
import { addPublicUrl, functionRole } from "./function-url";

/** The settings every function shares. */
function nodeFunction(scope: Construct, id: string, file: string, extra: { memorySize?: number } = {}) {
  const { role, logGroup } = functionRole(scope, id);
  return new LambdaFunction(scope, id, {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromAsset(bundleHandler(id.toLowerCase(), file)),
    timeout: Duration.seconds(29),
    memorySize: extra.memorySize ?? 256,
    role,
    logGroup,
  });
}

export class BackendStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // Step 2: the rules engine. It reads nothing, writes nothing and calls nothing, so its role has no permissions.
    const decide = nodeFunction(this, "Decide", "decide.ts");
    new CfnOutput(this, "DecideEndpoint", { value: addPublicUrl(this, "Decide", decide, ["POST"]) });
  }
}

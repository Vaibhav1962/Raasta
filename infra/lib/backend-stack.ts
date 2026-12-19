// Praapya's backend: one Lambda per job, each behind its own function URL (except the scheduled watcher), each
// with its own role. Node 24, async handlers. Request bodies are never logged. The only log lines are the
// /decide counter line (backend/metrics.ts: closed-list values only) and the watcher's one status line.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { CfnSchedule } from "aws-cdk-lib/aws-scheduler";
import { DefinitionBody, LogLevel, StateMachine, StateMachineType } from "aws-cdk-lib/aws-stepfunctions";
import type { Construct } from "constructs";
import { bundleHandler } from "./bundle";
import { addDashboard } from "./dashboard";
import { addPublicUrl, functionRole } from "./function-url";
import { ladderDefinition } from "./ladder-definition";
import { ladderCap, ladderTiming } from "./ladder-timing";

/** The settings every function shares. */
function nodeFunction(scope: Construct, id: string, file: string, extra: { memorySize?: number; timeoutSeconds?: number; reservedConcurrency?: number; environment?: Record<string, string> } = {}) {
  const { role, logGroup } = functionRole(scope, id);
  return new LambdaFunction(scope, id, {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromAsset(bundleHandler(id.toLowerCase(), file)),
    timeout: Duration.seconds(extra.timeoutSeconds ?? 29),
    memorySize: extra.memorySize ?? 256,
    role,
    logGroup,
    ...(extra.environment ? { environment: extra.environment } : {}),
    ...(extra.reservedConcurrency ? { reservedConcurrentExecutions: extra.reservedConcurrency } : {}),
  });
}

/** Reserved concurrency for the weather function, on the same terms as the audio function's (see below): unset unless PRAAPYA_METAR_RESERVED is a whole number. */
function metarReserved(): number | undefined {
  const v = process.env.PRAAPYA_METAR_RESERVED;
  if (v === undefined || v === "" || v === "off") return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error('PRAAPYA_METAR_RESERVED must be a whole number or "off"');
  return n;
}

/**
 * How many copies of the audio function may run at once. Reserved concurrency takes from the account's
 * shared pool, and AWS keeps at least 10 of it unreserved, so a new account with the default quota of 10
 * cannot reserve any (AWS answered: "decreases account's UnreservedConcurrentExecution below its minimum
 * value of [10]"). So it is left out unless PRAAPYA_AUDIO_RESERVED is set to a whole number, which works
 * once the account's concurrency quota has been raised.
 */
function audioReserved(): number | undefined {
  const v = process.env.PRAAPYA_AUDIO_RESERVED;
  if (v === undefined || v === "" || v === "off") return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error('PRAAPYA_AUDIO_RESERVED must be a whole number or "off"');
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

    // Weather evidence for the hosted site: the airport's raw METAR from aviationweather.gov, for a closed list of airports.
    // Its role has no permission beyond its own log group. It answers GET only, with a 6-second timeout, 128 MB, and four
    // fields a report. Evidence only: nothing that decides an amount reads it (tests/metar-lambda.test.ts).
    const metar = nodeFunction(this, "Metar", "metar.ts", { memorySize: 128, timeoutSeconds: 6, reservedConcurrency: metarReserved() });
    new CfnOutput(this, "MetarEndpoint", { value: addPublicUrl(this, "Metar", metar, ["GET"]) });

    // Step 4: claim state. On-demand billing (no capacity to pay for when nobody is using it), and a time
    // to live: DynamoDB deletes a claim after its expiresAt. The table is kept if the stack is deleted.
    // A claim holds only the fields listed in backend/claims.ts: no name, phone, PNR, email or flight number.
    const claims = new Table(this, "Claims", {
      partitionKey: { name: "claimId", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "expiresAt",
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // One function to create and one to read, each allowed exactly one DynamoDB action on this one table.
    const create = nodeFunction(this, "ClaimCreate", "claim-create.ts", { environment: { TABLE_NAME: claims.tableName } });
    create.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:PutItem"], resources: [claims.tableArn] }));
    new CfnOutput(this, "ClaimCreateEndpoint", { value: addPublicUrl(this, "ClaimCreate", create, ["POST"]) });

    const read = nodeFunction(this, "ClaimRead", "claim-read.ts", { environment: { TABLE_NAME: claims.tableName } });
    read.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:GetItem"], resources: [claims.tableArn] }));
    new CfnOutput(this, "ClaimReadEndpoint", { value: addPublicUrl(this, "ClaimRead", read, ["GET"]) });

    // The rule-change watcher (design/rule-watcher.md). Once a day it fetches the DGCA PDF the rules file was built
    // from, hashes it, and records whether it is the same file. It sends nothing anywhere and edits nothing.
    const watchTable = new Table(this, "RuleWatchTable", {
      partitionKey: { name: "docId", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    // The address and the hash it should have come from the rules file, at deploy time. Redeploy after a new rules file.
    const meta = (JSON.parse(readFileSync(fileURLToPath(new URL("../../data/car-m-iv.json", import.meta.url)), "utf8")) as { _meta: { source_url: string; source_pdf_sha256: string } })._meta;
    // Role: its own log group, GetItem and PutItem on the RuleWatch table. Nothing else. No function URL.
    const watch = nodeFunction(this, "RuleWatch", "rule-watch-run.ts", {
      timeoutSeconds: 60,
      environment: { TABLE_NAME: watchTable.tableName, SOURCE_URL: meta.source_url, EXPECTED_SHA256: meta.source_pdf_sha256 },
    });
    watch.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:GetItem", "dynamodb:PutItem"], resources: [watchTable.tableArn] }));

    // EventBridge Scheduler, daily at 02:30 UTC (08:00 IST). Its own role may invoke this one function and nothing else.
    const schedulerRole = new Role(this, "RuleWatchSchedulerRole", { assumedBy: new ServicePrincipal("scheduler.amazonaws.com") });
    schedulerRole.addToPolicy(new PolicyStatement({ actions: ["lambda:InvokeFunction"], resources: [watch.functionArn] }));
    new CfnSchedule(this, "RuleWatchDaily", {
      scheduleExpression: "cron(30 2 * * ? *)",
      scheduleExpressionTimezone: "UTC",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: watch.functionArn,
        roleArn: schedulerRole.roleArn,
        retryPolicy: { maximumRetryAttempts: 2, maximumEventAgeInSeconds: 3600 },
      },
    });

    // What the "How it decides" page reads: when the PDF was last checked and whether it was the same file.
    // GetItem on the same table, nothing else; it checks nothing itself.
    const status = nodeFunction(this, "RuleStatus", "rule-status.ts", { environment: { TABLE_NAME: watchTable.tableName } });
    status.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:GetItem"], resources: [watchTable.tableArn] }));
    new CfnOutput(this, "RuleStatusEndpoint", { value: addPublicUrl(this, "RuleStatus", status, ["GET"]) });

    // The claim ladder (design/ladder.md): one Standard execution per claim. The only task is LadderStep, whose role can
    // call dynamodb:UpdateItem on the claims table and nothing else. The machine can invoke LadderStep and nothing else.
    // Nothing in it sends anything. Demo timing (10-second waits) only when deployed with PRAAPYA_LADDER_DEMO=1.
    const timing = ladderTiming();
    const ladderStep = nodeFunction(this, "LadderStep", "ladder-step.ts", { environment: { TABLE_NAME: claims.tableName } });
    ladderStep.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:UpdateItem"], resources: [claims.tableArn] }));
    const ladderLogs = new LogGroup(this, "LadderMachineLogs", { retention: RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY });
    const ladder = new StateMachine(this, "Ladder", {
      stateMachineName: "PraapyaLadder",
      stateMachineType: StateMachineType.STANDARD,
      definitionBody: DefinitionBody.fromString(JSON.stringify(ladderDefinition("${StepArn}"))),
      definitionSubstitutions: { StepArn: ladderStep.functionArn },
      timeout: Duration.seconds(timing.executionTimeoutSeconds),
      // Errors only, and never the input or output: they hold a claim id and a task token.
      logs: { destination: ladderLogs, level: LogLevel.ERROR, includeExecutionData: false },
    });
    ladderStep.grantInvoke(ladder);
    new CfnOutput(this, "LadderMachineArn", { value: ladder.stateMachineArn });

    // The two public doors. LadderStart can read a claim, and start and list executions of this one machine. LadderEvent can
    // read a claim and resume a waiting task (SendTaskSuccess only accepts "*"; this account has one state machine).
    // The cap on running executions and the timing are set here at deploy; a caller cannot change them.
    const ladderEnv = { TABLE_NAME: claims.tableName, GAP_SECONDS: String(timing.gapSeconds), WAIT_SENT_SECONDS: String(timing.waitSentSeconds), DEMO: timing.demo ? "1" : "0", MAX_RUNNING: String(ladderCap()) };
    const ladderStart = nodeFunction(this, "LadderStart", "ladder-start.ts", { environment: { ...ladderEnv, MACHINE_ARN: ladder.stateMachineArn } });
    ladderStart.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:GetItem"], resources: [claims.tableArn] }));
    ladderStart.addToRolePolicy(new PolicyStatement({ actions: ["states:StartExecution", "states:ListExecutions"], resources: [ladder.stateMachineArn] }));
    new CfnOutput(this, "LadderStartEndpoint", { value: addPublicUrl(this, "LadderStart", ladderStart, ["GET", "POST"]) });

    const ladderEvent = nodeFunction(this, "LadderEvent", "ladder-event.ts", { environment: { TABLE_NAME: claims.tableName } });
    ladderEvent.addToRolePolicy(new PolicyStatement({ actions: ["dynamodb:GetItem"], resources: [claims.tableArn] }));
    ladderEvent.addToRolePolicy(new PolicyStatement({ actions: ["states:SendTaskSuccess"], resources: ["*"] }));
    new CfnOutput(this, "LadderEventEndpoint", { value: addPublicUrl(this, "LadderEvent", ladderEvent, ["POST"]) });
    const ladderParts = { machine: ladder, step: ladderStep, start: ladderStart, event: ladderEvent };
    new CfnOutput(this, "LadderTiming", { value: timing.demo ? `DEMO: gap ${timing.gapSeconds}s, send-wait ${timing.waitSentSeconds}s` : `real: gap ${timing.gapSeconds}s (15 days), send-wait ${timing.waitSentSeconds}s` });

    // One dashboard, "Praapya": built-in Lambda metrics plus the two counters /decide writes. No new function or permission.
    addDashboard(this, { decide, audio, create, read, watch, status, ladder: ladderParts });
  }
}

// The claim ladder as an Amazon States Language definition (design/ladder.md). Pure data, no CDK imports, so a test
// can run it. One Standard execution per claim, input { claimId, gapSeconds, waitSentSeconds }, no personal data.
//
// For each of the first four rungs (customer care, nodal officer, appellate authority, AirSewa):
//   Sent_x       LadderStep writes the stage and a due time one gap on
//   WaitReply_x  waits for the airline's reply for at most gapSeconds (a task-token wait with a timeout). The passenger's
//                word "paid" ends the claim, "refused" makes the next rung ready now, "more_info" starts the gap again;
//                no word in time makes the next rung ready
//   Ready_x      LadderStep marks the next rung due
//   Cleanup      on any failure: clears the stored token, then Failed
//   WaitSent_y   waits for the passenger to say she sent the next letter (or that she was paid), at most waitSentSeconds,
//                then Sent_y; on timeout the claim lapses and the execution ends
// The last rung (consumer commission) is only Sent, then the execution ends.
// The only resource is the LadderStep Lambda. Nothing is sent to anyone.

export const RUNGS = ["customer_care", "nodal_officer", "appellate_authority", "airsewa", "consumer_commission"] as const;

type State = Record<string, unknown>;

const RETRY = [{ ErrorEquals: ["Lambda.ServiceException", "Lambda.AWSLambdaException", "Lambda.SdkClientException", "Lambda.TooManyRequestsException"], IntervalSeconds: 2, MaxAttempts: 3, BackoffRate: 2 }];
// Any failure, and any word a wait does not take, first clears the claim's token (so a dead execution leaves none behind), then fails.
const FAILED = { ErrorEquals: ["States.ALL"], Next: "Cleanup" };

/** `stepArn` is where LadderStep's address goes: a literal ARN, or "${StepArn}" for the CDK to fill in. */
export function ladderDefinition(stepArn: string): { Comment: string; StartAt: string; States: Record<string, State> } {
  const step = (payload: Record<string, unknown>, rest: State): State => ({
    Type: "Task",
    Resource: "arn:aws:states:::lambda:invoke",
    Parameters: { FunctionName: stepArn, Payload: { ...payload, "claimId.$": "$.claimId" } },
    ResultPath: null,
    Retry: RETRY,
    Catch: [FAILED],
    ...rest,
  });
  const wait = (kind: "reply" | "sent", timeoutPath: string, onTimeout: string, next: string): State => ({
    Type: "Task",
    Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
    Parameters: { FunctionName: stepArn, Payload: { op: "register", kind, "token.$": "$$.Task.Token", "claimId.$": "$.claimId" } },
    TimeoutSecondsPath: timeoutPath,
    ResultPath: "$.reply",
    Retry: RETRY,
    Catch: [{ ErrorEquals: ["States.Timeout"], ResultPath: "$.timedOut", Next: onTimeout }, FAILED],
    Next: next,
  });
  const route = (cases: [string, string][]): State => ({
    Type: "Choice",
    Choices: cases.map(([event, Next]) => ({ Variable: "$.reply.event", StringEquals: event, Next })),
    Default: "Cleanup",
  });

  const States: Record<string, State> = {};
  for (let i = 0; i < RUNGS.length; i += 1) {
    const x = RUNGS[i]!;
    const y = RUNGS[i + 1];
    if (!y) {
      States[`Sent_${x}`] = step({ op: "sent", stage: x, gapSeconds: 1 }, { End: true });
      continue;
    }
    States[`Sent_${x}`] = step({ op: "sent", stage: x, "gapSeconds.$": "$.gapSeconds" }, { Next: `WaitReply_${x}` });
    States[`WaitReply_${x}`] = wait("reply", "$.gapSeconds", `Ready_${x}`, `Route_${x}`);
    States[`Route_${x}`] = route([["paid", "Resolved"], ["refused", `Ready_${x}`], ["more_info", `Sent_${x}`]]);
    States[`Ready_${x}`] = step({ op: "ready" }, { Next: `WaitSent_${y}` });
    States[`WaitSent_${y}`] = wait("sent", "$.waitSentSeconds", "Lapsed", `RouteSent_${y}`);
    States[`RouteSent_${y}`] = route([["sent", `Sent_${y}`], ["paid", "Resolved"]]);
  }
  States.Resolved = step({ op: "resolved" }, { End: true });
  States.Lapsed = step({ op: "lapsed" }, { End: true });
  // If clearing fails too (the claim is gone, say), go straight to Failed.
  States.Cleanup = { ...step({ op: "lapsed" }, { Next: "Failed" }), Catch: [{ ErrorEquals: ["States.ALL"], Next: "Failed" }] };
  States.Failed = { Type: "Fail", Error: "LadderError", Cause: "a step failed, or an event arrived that this step does not take" };
  return { Comment: "Praapya claim ladder: one execution per claim. Sends nothing; see design/ladder.md.", StartAt: `Sent_${RUNGS[0]}`, States };
}

// Shared by the backend's functions: a role that can do nothing but write to its own log group, and a
// public function URL that can be reached only as a URL.

import { Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnPermission, CfnUrl, type IFunction } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

/** The local dev origins. Nothing else is allowed by default. */
export const DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:5180", "http://127.0.0.1:5180"];

/**
 * Dev origins, plus the app's own once it has one: RAASTA_APP_ORIGINS="https://main.example.amplifyapp.com"
 * (comma-separated) when deploying. It is read when the CDK runs, so no origin is written into the repo.
 */
export function allowedOrigins(): string[] {
  const extra = (process.env.RAASTA_APP_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  for (const o of extra) if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(o)) throw new Error(`RAASTA_APP_ORIGINS: "${o}" is not an https origin without a path`);
  return [...DEV_ORIGINS, ...extra];
}

/** A log group for one function, and a role that may write to that group and nothing else. */
export function functionRole(scope: Construct, id: string): { role: Role; logGroup: LogGroup } {
  const logGroup = new LogGroup(scope, `${id}Logs`, { retention: RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY });
  const role = new Role(scope, `${id}Role`, { assumedBy: new ServicePrincipal("lambda.amazonaws.com") });
  logGroup.grantWrite(role);
  return { role, logGroup };
}

/**
 * A public function URL (no auth) with CORS limited to the allowed origins. Two permissions let the world
 * call it, and the second carries the InvokedViaFunctionUrl condition, so the function can be invoked by
 * anyone only through its URL and not by a direct Invoke call.
 */
export function addPublicUrl(scope: Construct, id: string, fn: IFunction, methods: string[]): string {
  const url = new CfnUrl(scope, `${id}Url`, {
    targetFunctionArn: fn.functionArn,
    authType: "NONE",
    cors: { allowOrigins: allowedOrigins(), allowMethods: methods, allowHeaders: ["content-type"], maxAge: Duration.hours(1).toSeconds() },
  });
  new CfnPermission(scope, `${id}InvokeUrl`, {
    action: "lambda:InvokeFunctionUrl",
    functionName: fn.functionName,
    principal: "*",
    functionUrlAuthType: "NONE",
  });
  new CfnPermission(scope, `${id}InvokeViaUrl`, {
    action: "lambda:InvokeFunction",
    functionName: fn.functionName,
    principal: "*",
    invokedViaFunctionUrl: true,
  });
  return url.attrFunctionUrl;
}


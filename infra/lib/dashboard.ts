// One CloudWatch dashboard, "Praapya". It reads the built-in Lambda metrics and the two counters /decide writes
// (backend/metrics.ts). It holds no personal data because none is ever recorded. The case and kind lists are
// duplicated here, with no import from backend/, and a test keeps them equal to the code's.

import { Duration, Stack } from "aws-cdk-lib";
import { Dashboard, GraphWidget, Metric, TextWidget, type IMetric } from "aws-cdk-lib/aws-cloudwatch";
import type { IFunction } from "aws-cdk-lib/aws-lambda";
import type { IStateMachine } from "aws-cdk-lib/aws-stepfunctions";

export const DASHBOARD_NAME = "Praapya";
export const NAMESPACE = "Praapya";
export const CASES = [
  "cancel_informed", "cancel_cash_owed", "cancel_cash_conditional", "cancel_no_cash_outside_control", "cancel_no_cash_no_contact",
  "delay_open", "delay_not_yet", "delay_excused", "denied_cash", "denied_no_liability", "denied_not_overbooked", "rejected",
];
export const KINDS = ["bad_json", "too_big", "unknown_field", "wrong_type", "too_long", "missing_required"];

interface Fns {
  decide: IFunction;
  audio: IFunction;
  create: IFunction;
  read: IFunction;
  watch: IFunction;
  status: IFunction;
  ladder: { machine: IStateMachine; step: IFunction; start: IFunction; event: IFunction };
}

export function addDashboard(stack: Stack, f: Fns): Dashboard {
  const hour = Duration.hours(1);
  const day = Duration.days(1);
  const lambda = (fn: IFunction, metricName: string, statistic: string, period = hour, label?: string): IMetric =>
    new Metric({ namespace: "AWS/Lambda", metricName, dimensionsMap: { FunctionName: fn.functionName }, statistic, period, label });
  const counter = (metricName: string, dim: string, value: string, label: string): IMetric =>
    new Metric({ namespace: NAMESPACE, metricName, dimensionsMap: { [dim]: value }, statistic: "Sum", period: hour, label });

  const dash = new Dashboard(stack, "Dashboard", { dashboardName: DASHBOARD_NAME, defaultInterval: Duration.days(7) });
  dash.addWidgets(
    new TextWidget({
      width: 24,
      height: 2,
      markdown:
        "**Praapya.** Counts only: requests, errors, and what the engine said, by a fixed list of cases. " +
        "No message text, flight, airline, date, amount, name, email or claim id is ever recorded. " +
        "Hourly periods, so a count of 1 is not one identifiable visit. Testing and real use are not told apart.",
    }),
    new GraphWidget({
      title: "Traffic: requests per hour",
      width: 12,
      left: [
        lambda(f.decide, "UrlRequestCount", "Sum", hour, "/decide"),
        lambda(f.create, "UrlRequestCount", "Sum", hour, "claim create"),
        lambda(f.read, "UrlRequestCount", "Sum", hour, "claim read"),
        lambda(f.audio, "UrlRequestCount", "Sum", hour, "audio"),
        lambda(f.status, "UrlRequestCount", "Sum", hour, "rule status"),
      ],
    }),
    new GraphWidget({
      title: "/decide: client errors, server errors, p95 latency",
      width: 12,
      left: [lambda(f.decide, "Url4xxCount", "Sum", hour, "4xx"), lambda(f.decide, "Url5xxCount", "Sum", hour, "5xx")],
      right: [lambda(f.decide, "UrlRequestLatency", "p95", hour, "p95 latency (ms)")],
    }),
    new GraphWidget({
      title: "What the engine says: decisions per day by case",
      width: 24,
      stacked: true,
      left: CASES.map((c) => new Metric({ namespace: NAMESPACE, metricName: "Decisions", dimensionsMap: { Case: c }, statistic: "Sum", period: day, label: c })),
    }),
    new GraphWidget({
      title: "Bad requests per hour by kind",
      width: 12,
      stacked: true,
      left: KINDS.map((k) => counter("BadRequests", "Kind", k, k)),
    }),
    new GraphWidget({
      title: "Claim ladder: executions per day (started, succeeded, failed, timed out)",
      width: 24,
      left: ["ExecutionsStarted", "ExecutionsSucceeded", "ExecutionsFailed", "ExecutionsTimedOut"].map(
        (m) => new Metric({ namespace: "AWS/States", metricName: m, dimensionsMap: { StateMachineArn: f.ladder.machine.stateMachineArn }, statistic: "Sum", period: day, label: m.replace("Executions", "") }),
      ),
    }),
    new GraphWidget({
      title: "Failures: errors and throttles per hour",
      width: 12,
      left: [
        ...[
          ["decide", f.decide],
          ["audio (Polly)", f.audio],
          ["claim create", f.create],
          ["claim read", f.read],
          ["rule watch", f.watch],
          ["rule status", f.status],
          ["ladder step", f.ladder.step],
          ["ladder start", f.ladder.start],
          ["ladder event", f.ladder.event],
        ].flatMap(([label, fn]) => [lambda(fn as IFunction, "Errors", "Sum", hour, `${label} errors`), lambda(fn as IFunction, "Throttles", "Sum", hour, `${label} throttles`)]),
      ],
    }),
  );
  return dash;
}

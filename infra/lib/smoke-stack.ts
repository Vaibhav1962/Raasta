// Step 1, a smoke test: one Lambda and one HTTP API route. If this deploys, the CDK can create IAM roles,
// Lambda functions and API Gateway APIs on this account. It holds no data and no secrets.

import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { HttpApi, HttpMethod } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Code, FunctionUrlAuthType, HttpMethod as UrlHttpMethod, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";

export class SmokeStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const ping = new LambdaFunction(this, "Ping", {
      runtime: Runtime.NODEJS_24_X,
      handler: "index.handler",
      code: Code.fromInline(
        'exports.handler = async () => ({ statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true, service: "praapya-smoke", node: process.version }) });',
      ),
    });

    // A function URL on the same Lambda, to compare with the API route. Public (no auth), and CORS is limited
    // to the local dev origins; the app's own origin is added once it has one.
    const url = ping.addFunctionUrl({
      authType: FunctionUrlAuthType.NONE,
      cors: { allowedOrigins: ["http://localhost:5173", "http://127.0.0.1:5173"], allowedMethods: [UrlHttpMethod.GET], maxAge: Duration.hours(1) },
    });

    const api = new HttpApi(this, "Api", { apiName: "praapya-smoke" });
    api.addRoutes({ path: "/ping", methods: [HttpMethod.GET], integration: new HttpLambdaIntegration("PingIntegration", ping) });

    new CfnOutput(this, "ApiUrl", { value: `${api.apiEndpoint}/ping` });
    new CfnOutput(this, "FunctionUrl", { value: url.url });
  }
}

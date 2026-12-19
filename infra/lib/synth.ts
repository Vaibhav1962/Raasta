// The backend stack as a CloudFormation template (a plain object), for tests that read what would be deployed. Nothing is
// deployed or contacted: this only builds the template in memory (the handlers are bundled into infra/build/, which is not committed).

import { App } from "aws-cdk-lib";
import { BackendStack } from "./backend-stack";

export type Template = { Resources: Record<string, { Type: string; Properties?: Record<string, unknown> }>; Outputs?: Record<string, unknown> };

export function synthBackend(): Template {
  const app = new App();
  const stack = new BackendStack(app, "PraapyaBackend");
  return app.synth().getStackByName(stack.stackName).template as Template;
}

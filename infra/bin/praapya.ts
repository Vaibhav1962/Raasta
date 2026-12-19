#!/usr/bin/env node
import { App } from "aws-cdk-lib";
import { BackendStack } from "../lib/backend-stack";
import { SmokeStack } from "../lib/smoke-stack";

const app = new App();

// The account comes from whoever is signed in when the CDK runs, and the Region is fixed: the Free plan
// does not allow cross-Region calls. Neither is written down in the repo.
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-1" };

new SmokeStack(app, "PraapyaSmoke", { env });
new BackendStack(app, "PraapyaBackend", { env });

#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { MultiProjectTrackerInfraStack } from '../lib/multi-project-tracker-infra-stack';

const app = new cdk.App();

new MultiProjectTrackerInfraStack(app, 'MultiProjectTrackerInfraStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'ap-south-1', // Mumbai
  },
});



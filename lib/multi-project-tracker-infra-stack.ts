import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ecr from 'aws-cdk-lib/aws-ecr';

export class MultiProjectTrackerInfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // 1. VPC (2 AZs, public + private, 1 NAT)
    const vpc = new ec2.Vpc(this, 'AppVpc', {
      maxAzs: 2,
      natGateways: 1,
    });

    // 2. ECR repository for your Node/Express API
    const repository = new ecr.Repository(this, 'ApiRepository', {
      repositoryName: 'mpt-api', // used by GitHub Actions
    });

    // 3. ECS Cluster with Container Insights
    const cluster = new ecs.Cluster(this, 'AppCluster', {
      vpc,
      clusterName: 'mpt-cluster', // used by GitHub Actions
      containerInsights: true,
    });

    // 4. Fargate Task Definition (uses image from ECR, tag: latest)
    const taskDef = new ecs.FargateTaskDefinition(this, 'ApiTaskDef', {
      cpu: 512,            // 0.5 vCPU
      memoryLimitMiB: 1024 // 1 GB
    });

    const logGroup = new logs.LogGroup(this, 'ApiLogGroup', {
      logGroupName: '/ecs/mpt/api',
      retention: logs.RetentionDays.ONE_WEEK,
    });

    const container = taskDef.addContainer('ApiContainer', {
      image: ecs.ContainerImage.fromEcrRepository(repository, 'latest'),
      logging: ecs.LogDriver.awsLogs({
        logGroup,
        streamPrefix: 'ecs',
      }),
      environment: {
        NODE_ENV: 'staging',
      },
    });

    container.addPortMappings({
      containerPort: 3000, // Node/Express port
    });

    // 5. Security Groups
    const albSecurityGroup = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc,
      description: 'Security group for ALB',
      allowAllOutbound: true,
    });
    albSecurityGroup.addIngressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(80),
      'Allow HTTP from anywhere',
    );

    const serviceSecurityGroup = new ec2.SecurityGroup(this, 'ServiceSecurityGroup', {
      vpc,
      description: 'Security group for ECS service',
      allowAllOutbound: true,
    });
    serviceSecurityGroup.addIngressRule(
      albSecurityGroup,
      ec2.Port.tcp(3000),
      'Allow HTTP from ALB only',
    );

    // 6. Application Load Balancer
    const alb = new elbv2.ApplicationLoadBalancer(this, 'AppAlb', {
      vpc,
      internetFacing: true,
      securityGroup: albSecurityGroup,
    });

    const listener = alb.addListener('HttpListener', {
      port: 80,
      open: false, // SG already controls inbound
    });

    // 7. Fargate Service (staging)
    const service = new ecs.FargateService(this, 'ApiServiceStaging', {
      serviceName: 'mpt-api-staging', // used by GitHub Actions
      cluster,
      taskDefinition: taskDef,
      desiredCount: 1,
      assignPublicIp: false,
      securityGroups: [serviceSecurityGroup],
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
    });

    listener.addTargets('EcsTargets', {
      port: 3000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [service],
      healthCheck: {
        path: '/health',          // your Express health endpoint
        healthyHttpCodes: '200',
        interval: cdk.Duration.seconds(30),
      },
    });

    // 8. Outputs for convenience
    new cdk.CfnOutput(this, 'AlbDnsName', {
      value: alb.loadBalancerDnsName,
    });

    new cdk.CfnOutput(this, 'EcrRepoName', {
      value: repository.repositoryName,
    });

    new cdk.CfnOutput(this, 'EcsClusterName', {
      value: cluster.clusterName,
    });

    new cdk.CfnOutput(this, 'EcsServiceName', {
      value: service.serviceName,
    });
  }
}

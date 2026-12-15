Deploying Dev: 
BILLING_JOB_URL=https://<your-dev-site> BILLING_JOB_SECRET=<dev secret> ./aws/deploy.sh dev
Deploying prod: 
BILLING_JOB_URL=https://www.f4tfonline.co.uk BILLING_JOB_SECRET=4408b2b68f301fb141ba540a7d742712cf5e4610ab8f354beede23257c4d980d ./aws/deploy.sh prod

Running Dev: curl -s -X POST http://localhost:3000/api/cron/billing -H "x-cron-secret: e24c2406372651b568c06df604bcc4ee55c830b7899c2c7d65187a54ee9bea40"

Running Prod: curl -s -X POST https://www.f4tfonline.co.uk/api/cron/billing -H "x-cron-secret: 4408b2b68f301fb141ba540a7d742712cf5e4610ab8f354beede23257c4d980d"
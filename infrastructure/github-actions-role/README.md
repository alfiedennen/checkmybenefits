# GitHub Actions deploy role

GitHub Actions signs in to AWS with a short-lived token instead of a stored access key.

- **Provider:** `token.actions.githubusercontent.com` (IAM OpenID Connect provider)
- **Role:** `checkmybenefits-github-actions`
- **Who can use it:** workflows in `alfiedennen/checkmybenefits` running on the `main` branch only (`trust-policy.json`)
- **What it can do:** `permissions-policy.json`
  - read and write the `checkmybenefits-website` bucket
  - invalidate the site's CloudFront distribution
  - update the code of the three Lambdas
  - call the two Bedrock models and the guardrail used by the evals
  - send messages to the `checkmybenefits-cost-alerts` topic, which emails the owner (used for the weekly republish notices)

These were created with the AWS CLI on 2 December 2026 and are **not** in the Terraform state. To change the permissions, edit `permissions-policy.json` and run:

```bash
aws iam put-role-policy --role-name checkmybenefits-github-actions \
  --policy-name DeployAndEval --policy-document file://permissions-policy.json
```

If the role is ever brought into Terraform, import it rather than recreating it.

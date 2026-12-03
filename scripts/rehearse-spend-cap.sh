#!/usr/bin/env bash
# Rehearses the daily spend limit without touching the real total, so the service stays on.
#
# It fills a separate test total, asks the chat function to set money aside against it,
# and expects a refusal and the alarm marked as a test. The function is called directly,
# not through the website: a visitor's request can never start a rehearsal.
#
# Needs AWS credentials that can invoke the function and write to the spend table.
set -euo pipefail

REGION=eu-west-2
TABLE=checkmybenefits-chat-spend
FUNCTION=checkmybenefits-chat
ALARM=checkmybenefits-daily-spend-cap-test
DAY=$(date -u +%F)
REAL="{\"day\":{\"S\":\"$DAY\"}}"
TEST="{\"day\":{\"S\":\"test-$DAY\"}}"
REPLY=$(mktemp)

total() { aws dynamodb get-item --table-name "$TABLE" --region "$REGION" --key "$1" --consistent-read --query 'Item.micros.N' --output text; }
# The status the function answered with
ask() {
  aws lambda invoke --function-name "$FUNCTION" --region "$REGION" --cli-binary-format raw-in-base64-out \
    --payload '{"spendCapTest":true}' "$REPLY" >/dev/null
  grep -o '"statusCode":[0-9]*' "$REPLY" | cut -d: -f2
}
empty() { aws dynamodb delete-item --table-name "$TABLE" --region "$REGION" --key "$TEST"; }
finish() { empty || true; rm -f "$REPLY"; }
trap finish EXIT
fail() { echo "FAILED: $1" >&2; exit 1; }

before=$(total "$REAL")

# More than any limit we would set, and gone tomorrow if this script is interrupted
aws dynamodb put-item --table-name "$TABLE" --region "$REGION" \
  --item "{\"day\":{\"S\":\"test-$DAY\"},\"micros\":{\"N\":\"1000000000\"},\"expires\":{\"N\":\"$(($(date +%s) + 86400))\"}}"
status=$(ask)
[ "$status" = 429 ] || fail "a full total was answered with ${status:-nothing}, not a refusal (429). Is this version of the function deployed?"
echo "A full total is refused."

empty
status=$(ask)
[ "$status" = 200 ] || fail "an empty total was answered with ${status:-nothing}, not 200"
echo "An empty total has room."

after=$(total "$REAL")
echo "The real total was $before before and is $after now (millionths of a dollar). Only visitors' requests change it."

echo "Waiting for the test alarm, up to five minutes..."
state=unknown
for _ in $(seq 1 30); do
  state=$(aws cloudwatch describe-alarms --alarm-names "$ALARM" --region "$REGION" --query 'MetricAlarms[0].StateValue' --output text)
  [ "$state" = ALARM ] && break
  sleep 10
done
[ "$state" = ALARM ] || fail "the alarm $ALARM is in state $state. Has Terraform been applied?"
echo "The alarm $ALARM went off. Look for its email: it says TEST ONLY."

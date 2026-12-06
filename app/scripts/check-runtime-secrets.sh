#!/usr/bin/env bash
# Read metadata only: a routine deploy must never create or rotate a version.
set -euo pipefail

project="${1:?Usage: check-runtime-secrets.sh PROJECT_ID}"
for name in PLATFORM_OWNER_EMAIL PLATFORM_ADMIN_EMAIL PLATFORM_WORKSPACE_ID GEMINI_API_KEY; do
  if ! state="$(gcloud secrets versions describe latest --secret="$name" --project="$project" --format='value(state)' --quiet)" ||
      [[ "$state" != ENABLED ]]; then
    echo "::error::Configure an ENABLED latest version of ${name} in ${project} before deploying." >&2
    exit 1
  fi
done

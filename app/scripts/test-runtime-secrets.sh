#!/usr/bin/env bash
set -euo pipefail
script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/check-runtime-secrets.sh"
mock="$(mktemp -d)"
trap 'rm -rf "$mock"' EXIT
export PATH="$mock:$PATH" CHECK_LOG="$mock/log"
cat > "$mock/gcloud" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ $# == 8 && "$1 $2 $3" == "secrets versions describe" && "$4" == latest &&
   "$6" == "--project=demo-inventory" && "$7" == "--format=value(state)" && "$8" == "--quiet" ]] || exit 4
name="${5#--secret=}"
printf '%s\n' "$name" >> "$CHECK_LOG"
case "${BAD_MODE:-}:$name" in
  disabled:GEMINI_API_KEY) echo DISABLED ;;
  missing:GEMINI_API_KEY) exit 1 ;;
  *) echo ENABLED ;;
esac
MOCK
chmod +x "$mock/gcloud"
bash "$script" demo-inventory
diff -u <(printf '%s\n' PLATFORM_OWNER_EMAIL PLATFORM_ADMIN_EMAIL PLATFORM_WORKSPACE_ID GEMINI_API_KEY) "$CHECK_LOG"
for mode in disabled missing; do
  if BAD_MODE="$mode" bash "$script" demo-inventory > "$mock/error" 2>&1; then
    echo "Expected $mode metadata to block deployment" >&2
    exit 1
  fi
  grep -Fq 'GEMINI_API_KEY' "$mock/error"
done
echo 'Runtime secret metadata checks passed (enabled, disabled, missing).'

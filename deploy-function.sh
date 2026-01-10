#!/bin/bash
# Helper script to deploy Supabase functions
# Usage: ./deploy-function.sh <function-name> [--no-verify-jwt]

set -e

# Add supabase to PATH
export PATH="$HOME/.local/bin:$PATH"

# Check if function name is provided
if [ -z "$1" ]; then
  echo "Usage: ./deploy-function.sh <function-name> [--no-verify-jwt]"
  echo ""
  echo "Example: ./deploy-function.sh simple-audio-clean"
  echo "         ./deploy-function.sh replicate-audio-clean-webhook --no-verify-jwt"
  echo ""
  echo "Available functions:"
  ls -1 supabase/functions/ | grep -v "^typescript-fix-template.ts$"
  exit 1
fi

FUNCTION_NAME="$1"
EXTRA_FLAGS="${@:2}"

# Check if function exists
if [ ! -d "supabase/functions/$FUNCTION_NAME" ]; then
  echo "Error: Function '$FUNCTION_NAME' not found in supabase/functions/"
  exit 1
fi

echo "Deploying function: $FUNCTION_NAME"
echo "Extra flags: $EXTRA_FLAGS"
echo ""

supabase functions deploy "$FUNCTION_NAME" $EXTRA_FLAGS

echo ""
echo "✅ Function '$FUNCTION_NAME' deployed successfully!"
echo "📊 View in dashboard: https://supabase.com/dashboard/project/atwqneesdaeuhsylvsnr/functions/$FUNCTION_NAME"

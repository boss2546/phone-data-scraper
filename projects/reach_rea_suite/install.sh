#!/usr/bin/env bash
set -euo pipefail

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILLS_ONLY=0
TARGET_PROJECT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skills-only)
      SKILLS_ONLY=1
      shift
      ;;
    --target)
      TARGET_PROJECT="${2:-}"
      if [[ -z "$TARGET_PROJECT" ]]; then
        echo "❌ กรุณาระบุพาธหลัง --target เช่น --target /path/to/project" >&2
        exit 1
      fi
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./install.sh [--skills-only] [--target <project_dir>]

Options:
  --skills-only          Sync Antigravity plugin & skills only (skip binary installs)
  --target <dir>         Also copy all 3 skills into <dir>/.agents/skills/
EOF
      exit 0
      ;;
    *)
      echo "❌ Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

export PATH="$HOME/.local/bin:$PATH"

if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
  nvm use 24 >/dev/null 2>&1 || true
fi

if [[ "$SKILLS_ONLY" -eq 0 ]]; then
  echo "📦 [1/3] ตรวจสอบและติดตั้ง uv + Agent Reach (จาก GitHub Release เท่านั้น)..."
  if ! command -v uv >/dev/null 2>&1; then
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
  fi
  if ! command -v agent-reach >/dev/null 2>&1; then
    uv tool install https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip
    agent-reach setup >/dev/null
  else
    echo "   ✓ พบ agent-reach: $(agent-reach version)"
  fi

  echo "🔬 [2/3] ตรวจสอบ Node.js และติดตั้ง REA (rea-agents@latest)..."
  if ! command -v node >/dev/null 2>&1; then
    echo "❌ ไม่พบ Node.js (ต้องการ v22.23.4+ / v24.22.1+ / v26.12.1+)" >&2
    exit 1
  fi
  if ! command -v rea >/dev/null 2>&1; then
    npm install -g rea-agents@latest
  else
    echo "   ✓ พบ rea: $(rea --version)"
  fi
fi

echo "🧩 [3/3] ซิงก์ Antigravity Plugin (reach-rea-suite) และชุดสกิล..."
SYNC_ARGS=(sync)
if [[ -n "$TARGET_PROJECT" ]]; then
  SYNC_ARGS+=(--target "$TARGET_PROJECT")
fi
python3 "$SUITE_DIR/run.py" "${SYNC_ARGS[@]}"

echo "✅ ติดตั้ง Reach + REA Intelligence Suite เรียบร้อยแล้ว!"
python3 "$SUITE_DIR/run.py" doctor || true

#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  record_evidence.sh --check
  record_evidence.sh --duration <seconds> --out <output.mp4>
  record_evidence.sh --start <output.mp4>
  record_evidence.sh --validate <file.mp4>

Options:
  --check                 Verify screencapture, ffmpeg, ffprobe, and macOS TCC screen recording readiness
  --duration <sec>        Record screen for <sec> seconds and transcode to H.264 .mp4
  --out <output.mp4>      Output .mp4 path (used with --duration)
  --start <output.mp4>    Start interactive recording until Ctrl-C / Enter, then transcode to .mp4
  --validate <file.mp4>   Verify video stream metadata using ffprobe
EOF
}

require_tools() {
  local missing=0
  for tool in screencapture ffmpeg ffprobe; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      echo "ERROR: Missing required tool: $tool" >&2
      missing=1
    fi
  done
  if [ "$missing" -ne 0 ]; then
    exit 1
  fi
}

validate_mp4() {
  local target="$1"
  if [ ! -s "$target" ]; then
    echo "ERROR: Output MP4 is missing or empty: $target" >&2
    return 1
  fi
  local probe
  probe=$(ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,pix_fmt,width,height,duration -of default=noprint_wrappers=1 "$target")
  if ! printf '%s\n' "$probe" | grep -q "codec_name=h264"; then
    echo "ERROR: Video stream is not H.264 in $target" >&2
    printf '%s\n' "$probe" >&2
    return 1
  fi
  echo "VALIDATED_MP4: $target"
  printf '%s\n' "$probe"
}

transcode_mov_to_mp4() {
  local raw_mov="$1"
  local out_mp4="$2"
  mkdir -p "$(dirname "$out_mp4")"
  ffmpeg -y -i "$raw_mov" \
    -c:v libx264 \
    -preset veryfast \
    -crf 23 \
    -pix_fmt yuv420p \
    -movflags +faststart \
    -an \
    "$out_mp4" >/dev/null 2>&1
  validate_mp4 "$out_mp4"
}

check_readiness() {
  require_tools
  local tmp_dir
  tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/fb_rec_check.XXXXXX")
  trap 'rm -rf "$tmp_dir"' RETURN

  local probe_mov="$tmp_dir/tcc_probe.mov"
  local probe_png="$tmp_dir/tcc_probe.png"
  local cap_err=""
  if ! cap_err=$(screencapture -v -V 1 -x "$probe_mov" 2>&1); then
    if [ -z "$cap_err" ]; then
      cap_err=$(screencapture -x "$probe_png" 2>&1 || true)
    fi
    echo "ERROR: screencapture failed: ${cap_err:-<no stderr>}" >&2
    if printf '%s' "$cap_err" | grep -qi "could not create image from display"; then
      echo "HINT: macOS display appears asleep, locked, or headless (unlock/wake GUI display before running --check or R5 recording)." >&2
    else
      echo "HINT: Check macOS Privacy & Security -> Screen Recording (TCC) permission." >&2
    fi
    exit 1
  fi
  if [ ! -s "$probe_mov" ]; then
    echo "ERROR: screencapture produced empty file (TCC Screen Recording may be denied or display unavailable)" >&2
    exit 1
  fi

  local size_bytes
  size_bytes=$(wc -c < "$probe_mov" | tr -d ' ')
  echo "RECORD_CHECK_OK: screencapture=$(command -v screencapture) ffmpeg=$(command -v ffmpeg) ffprobe=$(command -v ffprobe) probe_bytes=${size_bytes}"
}

record_duration() {
  local duration="$1"
  local out_mp4="$2"
  require_tools

  local tmp_dir
  tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/fb_rec_dur.XXXXXX")
  trap 'rm -rf "$tmp_dir"' RETURN

  local raw_mov="$tmp_dir/capture.mov"
  echo "Recording screen for ${duration}s..."
  screencapture -v -V "$duration" -x "$raw_mov"
  transcode_mov_to_mp4 "$raw_mov" "$out_mp4"
}

_REC_TMP_DIR=""
_REC_CAP_PID=""

cleanup_int() {
  if [ -n "${_REC_CAP_PID:-}" ] && kill -0 "$_REC_CAP_PID" >/dev/null 2>&1; then
    kill -INT "$_REC_CAP_PID" >/dev/null 2>&1 || true
    local tries=0
    while kill -0 "$_REC_CAP_PID" >/dev/null 2>&1 && [ "$tries" -lt 50 ]; do
      sleep 0.1
      tries=$((tries + 1))
    done
    if kill -0 "$_REC_CAP_PID" >/dev/null 2>&1; then
      kill -TERM "$_REC_CAP_PID" >/dev/null 2>&1 || true
    fi
    wait "$_REC_CAP_PID" >/dev/null 2>&1 || true
  fi
  _REC_CAP_PID=""
}

cleanup_interactive_tmp() {
  cleanup_int
  if [ -n "${_REC_TMP_DIR:-}" ]; then
    rm -rf "$_REC_TMP_DIR"
    _REC_TMP_DIR=""
  fi
}

record_interactive() {
  local out_mp4="$1"
  require_tools

  _REC_TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/fb_rec_int.XXXXXX")
  local raw_mov="$_REC_TMP_DIR/capture.mov"

  set -m
  screencapture -v -x "$raw_mov" &
  _REC_CAP_PID=$!
  set +m

  local stop_requested=0
  on_stop_signal() {
    stop_requested=1
  }
  trap on_stop_signal INT TERM
  trap cleanup_interactive_tmp EXIT

  echo "Recording started (PID: $_REC_CAP_PID). Press [Enter] or send SIGINT to stop and save -> $out_mp4"
  while [ "$stop_requested" -eq 0 ]; do
    if ! kill -0 "$_REC_CAP_PID" >/dev/null 2>&1; then
      break
    fi
    if [ -t 0 ]; then
      if read -r -t 1 _; then
        stop_requested=1
        break
      fi
    else
      sleep 0.25 &
      wait $! 2>/dev/null || true
    fi
  done

  trap - INT TERM
  cleanup_int

  if [ ! -s "$raw_mov" ]; then
    echo "ERROR: Captured raw recording is missing or empty" >&2
    exit 1
  fi

  transcode_mov_to_mp4 "$raw_mov" "$out_mp4"
  cleanup_interactive_tmp
  trap - EXIT
}

if [ $# -eq 0 ]; then
  usage
  exit 1
fi

MODE=""
DURATION=""
OUT_MP4=""
VALIDATE_FILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --check)
      MODE="check"
      shift
      ;;
    --duration)
      MODE="duration"
      DURATION="${2:-}"
      shift 2
      ;;
    --out)
      OUT_MP4="${2:-}"
      shift 2
      ;;
    --start)
      MODE="start"
      OUT_MP4="${2:-}"
      shift 2
      ;;
    --validate)
      MODE="validate"
      VALIDATE_FILE="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      usage
      exit 1
      ;;
  esac
done

case "$MODE" in
  check)
    check_readiness
    ;;
  duration)
    if [ -z "$DURATION" ] || [ -z "$OUT_MP4" ]; then
      echo "ERROR: --duration and --out are both required" >&2
      exit 1
    fi
    record_duration "$DURATION" "$OUT_MP4"
    ;;
  start)
    if [ -z "$OUT_MP4" ]; then
      echo "ERROR: --start <output.mp4> requires an output path" >&2
      exit 1
    fi
    record_interactive "$OUT_MP4"
    ;;
  validate)
    if [ -z "$VALIDATE_FILE" ]; then
      echo "ERROR: --validate <file.mp4> requires a file path" >&2
      exit 1
    fi
    validate_mp4 "$VALIDATE_FILE"
    ;;
  *)
    usage
    exit 1
    ;;
esac

export interface MediaPositionInput {
  /** Direct media duration in seconds (exclusive session duration or finite HTMLAudioElement.duration). */
  mediaDurationSec: number | null | undefined;
  /** Optional Shaka seekRange().end in seconds when the media element's duration is non-finite. */
  seekRangeEndSec?: number | null;
  /** Optional track metadata duration in seconds (nowPlaying.durationSec) as a fallback. */
  fallbackDurationSec?: number | null;
  /** Current playback position in seconds. */
  positionSec: number | null | undefined;
  /** Current playback rate (defaults to 1 when non-finite or <= 0). */
  playbackRate?: number | null;
}

export interface ResolvedMediaPositionState {
  duration: number;
  playbackRate: number;
  position: number;
}

export interface PositionSyncSnapshot extends ResolvedMediaPositionState {
  videoId: string | null;
  deckIndex: number;
  paused: boolean;
  atMs: number;
}

/** Max tolerance between Shaka's seekRange().end and track metadata duration before preferring metadata. */
const SEEK_RANGE_METADATA_SLACK_SEC = 5;

/** Minimum duration change (seconds) that triggers a proactive MediaSession position refresh on timeupdate. */
const DURATION_CHANGE_EPSILON_SEC = 0.25;

/** Maximum allowed drift (seconds) before timeupdate re-anchors MediaSession position. */
const POSITION_DRIFT_RESYNC_SEC = 1.5;

function finitePositive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Resolves the best finite positive duration in seconds for MediaSession / SMTC.
 * Prefers exact decoded media duration, then Shaka's VOD seekRange end when it aligns
 * with track metadata, and falls back to track metadata so streaming tracks whose
 * HTMLMediaElement reports Infinity/NaN/0 never leave Windows SMTC with EndTime == 0.
 */
export function resolveMediaDurationSec(
  mediaDurationSec: number | null | undefined,
  seekRangeEndSec?: number | null,
  fallbackDurationSec?: number | null,
): number | null {
  const media = finitePositive(mediaDurationSec);
  if (media !== null) return media;

  const seekEnd = finitePositive(seekRangeEndSec);
  const fallback = finitePositive(fallbackDurationSec);

  if (seekEnd !== null && fallback !== null) {
    return Math.abs(seekEnd - fallback) <= SEEK_RANGE_METADATA_SLACK_SEC ? seekEnd : fallback;
  }

  return fallback ?? seekEnd;
}

/**
 * Builds a spec-compliant MediaPositionState with finite positive duration,
 * positive playbackRate, and 0 <= position <= duration so navigator.mediaSession.setPositionState
 * never throws TypeError and never publishes an empty/zero duration timeline.
 */
export function resolveMediaPositionState(input: MediaPositionInput): ResolvedMediaPositionState | null {
  const duration = resolveMediaDurationSec(
    input.mediaDurationSec,
    input.seekRangeEndSec,
    input.fallbackDurationSec,
  );
  if (duration === null) return null;

  const rawPosition = typeof input.positionSec === 'number' && Number.isFinite(input.positionSec) ? input.positionSec : 0;
  const position = Math.max(0, Math.min(rawPosition, duration));
  const playbackRate = finitePositive(input.playbackRate) ?? 1;

  return { duration, playbackRate, position };
}

/**
 * Decides whether a timeupdate tick should proactively push setPositionState.
 * Avoids redundant 4Hz IPC churn during steady playback while still catching late
 * finite durations, deck/track switches, play/pause transitions, and sudden position jumps.
 */
export function shouldResyncPositionState(
  last: PositionSyncSnapshot | null,
  next: Omit<PositionSyncSnapshot, 'atMs'> & { nowMs: number },
): boolean {
  if (!last) return true;
  if (last.videoId !== next.videoId || last.deckIndex !== next.deckIndex) return true;
  if (last.paused !== next.paused) return true;
  if (Math.abs(next.duration - last.duration) > DURATION_CHANGE_EPSILON_SEC) return true;
  if (Math.abs(next.playbackRate - last.playbackRate) > 0.001) return true;

  const elapsedSec = next.paused ? 0 : Math.max(0, (next.nowMs - last.atMs) / 1000);
  const expectedPos = Math.min(next.duration, last.position + elapsedSec * last.playbackRate);
  return Math.abs(next.position - expectedPos) > POSITION_DRIFT_RESYNC_SEC;
}

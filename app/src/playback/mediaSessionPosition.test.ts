import { describe, expect, it } from 'vitest';
import {
  resolveMediaDurationSec,
  resolveMediaPositionState,
  shouldResyncPositionState,
  type PositionSyncSnapshot,
} from './mediaSessionPosition';

describe('resolveMediaDurationSec', () => {
  it('prefers finite positive media duration over seekRange and metadata fallback', () => {
    expect(resolveMediaDurationSec(232.613, 232.5, 233)).toBe(232.613);
  });

  it('uses Shaka seekRange().end when audio.duration is Infinity and seekRange aligns with metadata', () => {
    expect(resolveMediaDurationSec(Number.POSITIVE_INFINITY, 254.613, 255)).toBe(254.613);
    expect(resolveMediaDurationSec(Number.NaN, 254.1, 254)).toBe(254.1);
  });

  it('prefers track metadata duration over partial/growing or implausible seekRange().end', () => {
    expect(resolveMediaDurationSec(Number.POSITIVE_INFINITY, 15.2, 254)).toBe(254);
    expect(resolveMediaDurationSec(Number.POSITIVE_INFINITY, 1_700_000_000, 254)).toBe(254);
  });

  it('falls back to track metadata duration when media duration is Infinity, NaN, or 0', () => {
    expect(resolveMediaDurationSec(Number.POSITIVE_INFINITY, 0, 254)).toBe(254);
    expect(resolveMediaDurationSec(Number.NaN, 0, 254)).toBe(254);
    expect(resolveMediaDurationSec(0, 0, 254)).toBe(254);
  });

  it('falls back to finite seekRange().end when both media duration and metadata are unavailable', () => {
    expect(resolveMediaDurationSec(Number.POSITIVE_INFINITY, 221.661, 0)).toBe(221.661);
  });

  it('returns null when no positive finite duration is available', () => {
    expect(resolveMediaDurationSec(0, 0, 0)).toBeNull();
    expect(resolveMediaDurationSec(Number.NaN, Number.POSITIVE_INFINITY, -5)).toBeNull();
  });
});

describe('resolveMediaPositionState', () => {
  it('returns null when duration cannot be resolved so setPositionState is never called with 0', () => {
    expect(
      resolveMediaPositionState({
        mediaDurationSec: Number.POSITIVE_INFINITY,
        seekRangeEndSec: 0,
        fallbackDurationSec: 0,
        positionSec: 73.7,
        playbackRate: 1,
      }),
    ).toBeNull();
  });

  it('clamps position into [0, duration] and sanitizes invalid position/playbackRate values', () => {
    expect(
      resolveMediaPositionState({
        mediaDurationSec: Number.POSITIVE_INFINITY,
        fallbackDurationSec: 254,
        positionSec: 254.8,
        playbackRate: 1,
      }),
    ).toEqual({ duration: 254, playbackRate: 1, position: 254 });

    expect(
      resolveMediaPositionState({
        mediaDurationSec: 221.661,
        positionSec: -0.5,
        playbackRate: 0,
      }),
    ).toEqual({ duration: 221.661, playbackRate: 1, position: 0 });

    expect(
      resolveMediaPositionState({
        mediaDurationSec: 221.661,
        positionSec: Number.NaN,
        playbackRate: Number.NaN,
      }),
    ).toEqual({ duration: 221.661, playbackRate: 1, position: 0 });

    expect(
      resolveMediaPositionState({
        mediaDurationSec: 221.661,
        positionSec: 73.713,
        playbackRate: 1.25,
      }),
    ).toEqual({ duration: 221.661, playbackRate: 1.25, position: 73.713 });
  });
});

describe('shouldResyncPositionState', () => {
  const base: PositionSyncSnapshot = {
    videoId: 'track-1',
    deckIndex: 0,
    duration: 254,
    playbackRate: 1,
    position: 73,
    paused: false,
    atMs: 10_000,
  };

  it('returns false during steady playback without duration, rate, deck, or drift changes', () => {
    expect(
      shouldResyncPositionState(base, {
        videoId: 'track-1',
        deckIndex: 0,
        duration: 254.1,
        playbackRate: 1,
        position: 74.02,
        paused: false,
        nowMs: 11_000,
      }),
    ).toBe(false);
  });

  it('returns true when no prior snapshot exists or track/deck/pause/rate/duration changes', () => {
    expect(
      shouldResyncPositionState(null, {
        videoId: 'track-1',
        deckIndex: 0,
        duration: 254,
        playbackRate: 1,
        position: 0,
        paused: false,
        nowMs: 10_000,
      }),
    ).toBe(true);

    expect(
      shouldResyncPositionState(base, {
        videoId: 'track-2',
        deckIndex: 0,
        duration: 254,
        playbackRate: 1,
        position: 74,
        paused: false,
        nowMs: 11_000,
      }),
    ).toBe(true);

    expect(
      shouldResyncPositionState(base, {
        videoId: 'track-1',
        deckIndex: 1,
        duration: 254,
        playbackRate: 1,
        position: 74,
        paused: false,
        nowMs: 11_000,
      }),
    ).toBe(true);

    expect(
      shouldResyncPositionState(base, {
        videoId: 'track-1',
        deckIndex: 0,
        duration: 254.613,
        playbackRate: 1,
        position: 74,
        paused: false,
        nowMs: 11_000,
      }),
    ).toBe(true);

    expect(
      shouldResyncPositionState(base, {
        videoId: 'track-1',
        deckIndex: 0,
        duration: 254,
        playbackRate: 1,
        position: 74,
        paused: true,
        nowMs: 11_000,
      }),
    ).toBe(true);
  });

  it('returns true when live position jumps or stalls by more than 1.5s', () => {
    expect(
      shouldResyncPositionState(base, {
        videoId: 'track-1',
        deckIndex: 0,
        duration: 254,
        playbackRate: 1,
        position: 0,
        paused: false,
        nowMs: 11_000,
      }),
    ).toBe(true);
  });
});

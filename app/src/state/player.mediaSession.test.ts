// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import type { LoadedTrack } from '@/playback/youtube/engine';

interface MockEngineInstance {
  audio: HTMLAudioElement;
  durationValue: number;
  seekRangeEndValue: number;
  currentTimeValue: number;
  pausedValue: boolean;
  loadCalls: Array<{ videoId: string; opts: unknown }>;
  stopCalls: number;
  resolveStop: (() => void) | null;
}

const mockEngines: MockEngineInstance[] = [];
let nextLoadResult: ((engine: MockEngineInstance, videoId: string, opts: { autoplay?: boolean; startSec?: number }) => LoadedTrack) | null =
  null;

vi.mock('@/playback/youtube/engine', () => {
  class MockYouTubeEngine {
    readonly audio: HTMLAudioElement;
    durationValue = 0;
    seekRangeEndValue = 0;
    currentTimeValue = 0;
    pausedValue = true;
    loadCalls: Array<{ videoId: string; opts: unknown }> = [];
    stopCalls = 0;
    resolveStop: (() => void) | null = null;
    onFatal = () => {};
    onRecovered = () => {};
    onMergeSource = null;
    onRevertSource = null;

    constructor(audio: HTMLAudioElement) {
      this.audio = audio;
      Object.defineProperty(this.audio, 'paused', {
        get: () => this.pausedValue,
        configurable: true,
      });
      this.audio.play = vi.fn(() => {
        this.pausedValue = false;
        this.audio.dispatchEvent(new Event('play'));
        this.audio.dispatchEvent(new Event('playing'));
        return Promise.resolve();
      });
      this.audio.pause = vi.fn(() => {
        this.pausedValue = true;
        this.audio.dispatchEvent(new Event('pause'));
      });
      mockEngines.push(this);
    }

    isExclusiveActive() {
      return false;
    }

    isLoading() {
      return false;
    }

    currentTimeSec() {
      return this.currentTimeValue;
    }

    durationSec() {
      return Number.isFinite(this.durationValue) && this.durationValue > 0 ? this.durationValue : 0;
    }

    seekRangeEndSec() {
      return Number.isFinite(this.seekRangeEndValue) && this.seekRangeEndValue > 0 ? this.seekRangeEndValue : 0;
    }

    isPaused() {
      return this.pausedValue;
    }

    seekControl(sec: number) {
      this.currentTimeValue = sec;
      this.audio.dispatchEvent(new Event('seeked'));
    }

    playControl() {
      this.pausedValue = false;
      return Promise.resolve();
    }

    pauseControl() {
      this.pausedValue = true;
    }

    promotePrefetched() {}

    warm() {
      return Promise.resolve();
    }

    stop() {
      this.stopCalls++;
      return new Promise<void>((resolve) => {
        this.resolveStop = resolve;
        queueMicrotask(resolve);
      });
    }

    async load(videoId: string, opts: { autoplay?: boolean; startSec?: number } = {}): Promise<LoadedTrack> {
      this.loadCalls.push({ videoId, opts });
      this.pausedValue = opts.autoplay === false;
      if (nextLoadResult) return nextLoadResult(this, videoId, opts);
      return {
        videoId,
        title: `Title ${videoId}`,
        author: 'Otis Taylor',
        durationSec: 254,
        thumbnails: [],
        client: 'VISIONOS',
        addon: null,
        format: '251 opus 140kbps direct',
        stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'direct' },
        loudnessDb: null,
      };
    }
  }

  return { YouTubeEngine: MockYouTubeEngine };
});

vi.mock('@/playback/youtube/videoDeck', () => ({
  followVideo: () => {},
}));

vi.mock('@/data/music/api', () => ({
  fetchRadio: async () => ({ candidates: [], seedIsVideo: false }),
  fetchAudioVersion: async () => null,
}));

const { extensionQueryKey } = await import('@/extension/useExtension');
const { queryClient } = await import('@/lib/queryClient');
const { getAudio, restoreLastPlayback, usePlayer } = await import('./player');

const trackA: Track = {
  videoId: 'ten-million-slaves',
  title: 'Ten Million Slaves',
  artists: [{ name: 'Otis Taylor', id: null }],
  album: null,
  durationSec: 254,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
};

const trackB: Track = {
  videoId: 'fortunate-son',
  title: 'Fortunate Son',
  artists: [{ name: 'Creedence Clearwater Revival', id: null }],
  album: null,
  durationSec: 222,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
};

describe('player MediaSession / SMTC duration and position sync', () => {
  const positionCalls: Array<MediaPositionState | undefined> = [];
  let playbackState: MediaSessionPlaybackState = 'none';
  let metadata: MediaMetadata | null = null;

  beforeEach(() => {
    positionCalls.length = 0;
    playbackState = 'none';
    metadata = null;
    nextLoadResult = null;

    class MockMediaMetadata {
      title: string;
      artist: string;
      artwork: MediaImage[];
      constructor(init: MediaMetadataInit = {}) {
        this.title = init.title ?? '';
        this.artist = init.artist ?? '';
        this.artwork = init.artwork ?? [];
      }
    }
    Object.defineProperty(globalThis, 'MediaMetadata', { value: MockMediaMetadata, configurable: true });
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: {
        get metadata() {
          return metadata;
        },
        set metadata(value: MediaMetadata | null) {
          metadata = value;
        },
        get playbackState() {
          return playbackState;
        },
        set playbackState(value: MediaSessionPlaybackState) {
          playbackState = value;
        },
        setActionHandler: vi.fn(),
        setPositionState: vi.fn((state?: MediaPositionState) => {
          // Enforce W3C MediaSession / Chromium validation so invalid states fail loudly.
          if (state) {
            const dur = state.duration;
            const pos = state.position ?? 0;
            const rate = state.playbackRate ?? 1;
            if (dur === undefined || !Number.isFinite(dur) || dur < 0) {
              throw new TypeError('Invalid duration');
            }
            if (!Number.isFinite(rate) || rate === 0) {
              throw new TypeError('Invalid playbackRate');
            }
            if (!Number.isFinite(pos) || pos < 0 || pos > dur) {
              throw new TypeError('Invalid position');
            }
          }
          positionCalls.push(state ? { ...state } : undefined);
        }),
      },
    });

    queryClient.setQueryData(extensionQueryKey, {
      info: { version: '1.0.0', capabilities: ['yt'] },
      transport: 'direct',
    });

    usePlayer.setState({
      queue: [],
      index: -1,
      nowPlaying: null,
      status: 'idle',
      error: null,
      autoplay: false,
      repeat: 'off',
      shuffle: false,
      crossfadeSec: 0,
      automix: false,
      preferMusicOnly: false,
    });
  });

  afterEach(() => {
    queryClient.removeQueries({ queryKey: extensionQueryKey });
    vi.useRealTimers();
  });

  it('publishes fallback duration when HTMLAudioElement reports Infinity duration and refines on durationchange', async () => {
    nextLoadResult = (engine, videoId) => {
      // Simulate a streaming track whose audio.duration stays Infinity initially.
      engine.durationValue = Number.POSITIVE_INFINITY;
      engine.seekRangeEndValue = 0;
      engine.currentTimeValue = 73.713;
      return {
        videoId,
        title: trackA.title,
        author: 'Otis Taylor',
        durationSec: 254,
        thumbnails: [],
        client: 'SABR',
        addon: null,
        format: '251 opus SABR',
        stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'SABR' },
        loudnessDb: null,
      };
    };

    usePlayer.getState().playTrack(trackA, { title: 'Test', type: 'other' });

    await vi.waitFor(() => {
      expect(usePlayer.getState().nowPlaying?.videoId).toBe(trackA.videoId);
      expect(positionCalls.some((c) => c?.duration === 254 && c?.position === 73.713)).toBe(true);
    });
    expect(playbackState).toBe('playing');

    // When the real finite duration later arrives, durationchange refines SMTC to sub-second accuracy.
    const audio = getAudio()!;
    const activeEngine = mockEngines.find((e) => e.audio === audio)!;
    activeEngine.durationValue = 254.613;
    activeEngine.currentTimeValue = 75.723;
    audio.dispatchEvent(new Event('playing'));
    audio.dispatchEvent(new Event('durationchange'));

    expect(positionCalls.at(-1)).toEqual({
      duration: 254.613,
      playbackRate: 1,
      position: 75.723,
    });
  });

  it('clamps out-of-range position and sanitizes invalid playbackRate so setPositionState never throws', async () => {
    nextLoadResult = (engine, videoId) => {
      engine.durationValue = Number.POSITIVE_INFINITY;
      engine.currentTimeValue = 255.4; // slightly past rounded 254s metadata duration
      Object.defineProperty(engine.audio, 'playbackRate', { value: 0, configurable: true });
      return {
        videoId,
        title: trackA.title,
        author: 'Otis Taylor',
        durationSec: 254,
        thumbnails: [],
        client: 'SABR',
        addon: null,
        format: '251 opus SABR',
        stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'SABR' },
        loudnessDb: null,
      };
    };

    usePlayer.getState().playTrack(trackA, { title: 'Test', type: 'other' });

    await vi.waitFor(() => {
      expect(positionCalls.at(-1)).toEqual({
        duration: 254,
        playbackRate: 1,
        position: 254,
      });
    });

    const audio = getAudio()!;
    const activeEngine = mockEngines.find((e) => e.audio === audio)!;
    activeEngine.currentTimeValue = -2;
    audio.dispatchEvent(new Event('playing'));
    audio.dispatchEvent(new Event('seeked'));

    expect(positionCalls.at(-1)).toEqual({
      duration: 254,
      playbackRate: 1,
      position: 0,
    });
  });

  it('never calls setPositionState with duration 0 when both media and metadata duration are unknown', async () => {
    const unknownTrack: Track = { ...trackA, videoId: 'unknown-dur', durationSec: null };
    nextLoadResult = (engine, videoId) => {
      engine.durationValue = Number.NaN;
      engine.seekRangeEndValue = 0;
      engine.currentTimeValue = 12;
      return {
        videoId,
        title: 'Unknown Duration',
        author: 'Artist',
        durationSec: 0,
        thumbnails: [],
        client: 'SABR',
        addon: null,
        format: '251 opus SABR',
        stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'SABR' },
        loudnessDb: null,
      };
    };

    usePlayer.getState().playTrack(unknownTrack, { title: 'Test', type: 'other' });

    await vi.waitFor(() => {
      expect(usePlayer.getState().nowPlaying?.videoId).toBe('unknown-dur');
      expect(usePlayer.getState().nowPlaying?.streamInfo).not.toBeNull();
    });
    expect(positionCalls).toHaveLength(0);

    // Once loadedmetadata arrives with a valid duration, position state is published immediately.
    const audio = getAudio()!;
    const activeEngine = mockEngines.find((e) => e.audio === audio)!;
    activeEngine.durationValue = 232.613;
    audio.dispatchEvent(new Event('playing'));
    audio.dispatchEvent(new Event('loadedmetadata'));

    expect(positionCalls.at(-1)).toEqual({
      duration: 232.613,
      playbackRate: 1,
      position: 12,
    });
  });

  it('re-syncs MediaSession duration and position when a prefetched back deck is promoted to front', async () => {
    vi.useFakeTimers();

    nextLoadResult = (engine, videoId) => {
      if (videoId === trackA.videoId) {
        engine.durationValue = 254.2;
        engine.currentTimeValue = 0;
        return {
          videoId,
          title: trackA.title,
          author: 'Otis Taylor',
          durationSec: 254,
          thumbnails: [],
          client: 'VISIONOS',
          addon: null,
          format: '251 opus direct',
          stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'direct' },
          loudnessDb: null,
        };
      }
      engine.durationValue = 221.661;
      engine.currentTimeValue = 0;
      return {
        videoId,
        title: trackB.title,
        author: 'Creedence Clearwater Revival',
        durationSec: 222,
        thumbnails: [],
        client: 'VISIONOS',
        addon: null,
        format: '251 opus direct',
        stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'direct' },
        loudnessDb: null,
      };
    };

    usePlayer.getState().playTracks([trackA, trackB], 0, { title: 'Playlist', type: 'playlist' });
    await vi.waitFor(() => {
      expect(usePlayer.getState().nowPlaying?.videoId).toBe(trackA.videoId);
      expect(usePlayer.getState().nowPlaying?.streamInfo).not.toBeNull();
    });

    // Mark front deck playing so next-track prefetch schedules onto the back deck.
    const frontAudio = getAudio()!;
    frontAudio.dispatchEvent(new Event('playing'));

    // Advance past PREFETCH_GRACE_MS so trackB loads onto the spare deck while not in front.
    await vi.advanceTimersByTimeAsync(15_000);
    const backEngine = mockEngines.find((e) => e.audio !== frontAudio)!;
    await vi.waitFor(() => {
      expect(backEngine.loadCalls.some((c) => c.videoId === trackB.videoId)).toBe(true);
    });

    // durationchange on the back deck while inactive must be ignored; promoting must still sync trackB's duration!
    backEngine.audio.dispatchEvent(new Event('durationchange'));
    positionCalls.length = 0;

    usePlayer.getState().next();
    await vi.waitFor(() => {
      expect(usePlayer.getState().nowPlaying?.videoId).toBe(trackB.videoId);
      expect(positionCalls.some((c) => c?.duration === 221.661 && c?.position === 0)).toBe(true);
    });
    expect(playbackState).toBe('playing');
  });

  it('re-syncs on timeupdate only when duration arrives late or position jumps, not on steady ticks', async () => {
    const nowSpy = vi.spyOn(performance, 'now');
    try {
      nowSpy.mockReturnValue(10_000);
      nextLoadResult = (engine, videoId) => {
        engine.durationValue = Number.POSITIVE_INFINITY;
        engine.seekRangeEndValue = 0;
        engine.currentTimeValue = 10;
        return {
          videoId,
          title: trackA.title,
          author: 'Otis Taylor',
          durationSec: 254,
          thumbnails: [],
          client: 'SABR',
          addon: null,
          format: '251 opus SABR',
          stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'SABR' },
          loudnessDb: null,
        };
      };

      usePlayer.getState().playTrack(trackA, { title: 'Test', type: 'other' });
      await vi.waitFor(() => {
        expect(positionCalls.some((c) => c?.duration === 254 && c?.position === 10)).toBe(true);
      });

      const audio = getAudio()!;
      const activeEngine = mockEngines.find((e) => e.audio === audio)!;
      audio.dispatchEvent(new Event('playing'));
      positionCalls.length = 0;

      // Steady 1s advance: should not spam setPositionState.
      nowSpy.mockReturnValue(11_000);
      activeEngine.currentTimeValue = 11.02;
      audio.dispatchEvent(new Event('timeupdate'));
      expect(positionCalls).toHaveLength(0);

      // Sudden position jump (e.g. startSec jump or recovery) without seeked event: must re-sync.
      nowSpy.mockReturnValue(12_000);
      activeEngine.currentTimeValue = 73.713;
      audio.dispatchEvent(new Event('timeupdate'));
      expect(positionCalls.at(-1)).toEqual({
        duration: 254,
        playbackRate: 1,
        position: 73.713,
      });

      // Late Shaka seekRange().end refinement while audio.duration is still Infinity: must re-sync.
      nowSpy.mockReturnValue(13_000);
      activeEngine.seekRangeEndValue = 254.613;
      activeEngine.currentTimeValue = 74.717;
      audio.dispatchEvent(new Event('timeupdate'));
      expect(positionCalls.at(-1)).toEqual({
        duration: 254.613,
        playbackRate: 1,
        position: 74.717,
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('publishes clamped position state on restoreLastPlayback before audio decks exist', () => {
    const restored = restoreLastPlayback({
      track: trackA,
      positionSec: 73.5,
      replace: true,
    });
    expect(restored).toBe(true);
    expect(playbackState).toBe('paused');
    expect(positionCalls.at(-1)).toEqual({
      duration: 254,
      playbackRate: 1,
      position: 73.5,
    });
  });
});

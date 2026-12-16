import { tr } from '@/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { collectPlaylist } from '@/data/music/collectPlaylist';
import { useParams } from 'react-router';
import { DetailHeader } from '@/components/music/DetailHeader';
import { playList, shuffleList } from '@/components/music/play';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { usePlaylist, useYouTubeReady } from '@/data/music/queries';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { PlaylistSkeleton } from '@/skeletons/PageSkeletons';
import { detailFooter } from './pageStyles';

/** A playlist (report §14): header, then the artwork track list, loading on as you scroll. */
export default function PlaylistPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const { missing } = useYouTubeReady();
  const playlist = usePlaylist(id);
  const header = playlist.data?.pages[0]?.header ?? null;
  usePageTint(useArtworkColor(header?.thumbnail));

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = playlist;
  const pending = useRef<AbortController | null>(null);
  const [shuffling, setShuffling] = useState(false);
  useEffect(() => {
    setShuffling(false);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [id]);

  const onNearEnd = useCallback(() => {
    if (!pending.current && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  if (missing) return <NeedsExtension />;
  if (playlist.isError && !playlist.data) return <LoadError error={playlist.error} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data || !header) return <PlaylistSkeleton />;

  const tracks = playlist.data.pages.flatMap((page) => page.tracks);
  const context = { source: { title: header.title, type: 'playlist' as const, id } };
  async function shuffleAll() {
    if (pending.current || !playlist.data) return;
    const job = new AbortController();
    pending.current = job;
    const currentEntry = usePlayer.getState().queue[usePlayer.getState().index]?.entryId;
    setShuffling(true);
    try {
      const all = await collectPlaylist(playlist.data.pages, async () => {
        const result = await fetchNextPage({ cancelRefetch: false, throwOnError: true });
        return result.data?.pages;
      }, job.signal);
      const player = usePlayer.getState();
      if (!job.signal.aborted && currentEntry === player.queue[player.index]?.entryId) shuffleList(all, context);
    } catch {
      if (!job.signal.aborted) toast(tr("Couldn’t load the entire playlist. Try again."));
    } finally {
      if (pending.current === job) {
        pending.current = null;
        setShuffling(false);
      }
    }
  }

  return (
    <>
      <DetailHeader
        info={header}
        source={context.source}
        canPlay={tracks.length > 0}
        onPlay={() => { pending.current?.abort(); playList(tracks, 0, context); }}
        shufflePending={shuffling}
        onShuffle={shuffleAll}
      />
      {shuffling && <p role="status" className="py-2 type-callout text-secondary">{tr("Loading more songs…")}</p>}
      <TrackList tracks={tracks} variant="playlist" onNearEnd={onNearEnd} source={context.source} />
      {!shuffling && isFetchingNextPage && <div className="flex justify-center py-5 type-callout text-secondary">{tr("Loading more songs…")}</div>}
      {playlist.isFetchNextPageError && <LoadMoreError onRetry={() => void fetchNextPage()} />}
      <footer className={detailFooter}>
        <p>{header.meta}</p>
      </footer>
    </>
  );
}

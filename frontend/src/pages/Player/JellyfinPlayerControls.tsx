import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type {
    BaseItemDto,
    MediaSegmentDto,
    TrickplayInfoDto,
} from '@jellyfin/sdk/lib/generated-client/models';
import {
    formatPlayTime,
    getLogoUrl,
    getPrimaryImageUrl,
    getTrickplayImageUrl,
    ticksToReadableTime,
    ticksToSeconds,
    useConfig,
    useReportPlaybackProgress,
    useSession,
} from '@pelagica/core';
import { buildPlayerUrl } from '@/utils/playerUrl';
import { getRuntimePlaybackStats, type RuntimePlaybackStats } from '@/utils/playbackStats';
import {
    removeLastSubtitleLanguage,
    setLastAudioLanguage,
    setLastSubtitleLanguage,
} from '@/utils/localstorageLastlanguage';
import PlayerControls from './PlayerControls';

function getPrimaryTrickplayInfo(trickplay?: BaseItemDto['Trickplay']) {
    if (!trickplay) return null;

    const entries = Object.values(trickplay);
    const first = entries[0];
    if (!first) return null;
    const subEntries = Object.values(first);
    return subEntries[0] || null;
}

function getTrickplayTile(time: number, trickplay: TrickplayInfoDto) {
    const interval = trickplay.Interval ?? 1;
    const tileWidth = trickplay.TileWidth ?? 1;
    const tileHeight = trickplay.TileHeight ?? 1;

    const timeMs = time * 1000;
    const thumbnailIndex = Math.floor(timeMs / interval);
    const tilesPerImage = tileWidth * tileHeight;

    const imageIndex = Math.floor(thumbnailIndex / tilesPerImage);
    const tileIndex = thumbnailIndex % tilesPerImage;

    const x = tileIndex % tileWidth;
    const y = Math.floor(tileIndex / tileWidth);

    return {
        imageIndex,
        x,
        y,
        width: trickplay.Width,
        height: trickplay.Height,
    };
}

interface JellyfinPlayerControlsProps extends Pick<
    ComponentProps<typeof PlayerControls>,
    'player' | 'isFullscreen' | 'onFullscreenToggle' | 'containerRef'
> {
    item: BaseItemDto;
    audioTrackIndex: number | null;
    onAudioTrackChange: (index: number) => void;
    subtitleTrackIndex: number | null;
    onSubtitleTrackChange: (index: number | null) => void;
    mediaSegments?: MediaSegmentDto[];
    previousItem?: BaseItemDto | null;
    nextItem?: BaseItemDto | null;
    srcUrl: string;
}

export default function JellyfinPlayerControls({
    item,
    player,
    audioTrackIndex,
    onAudioTrackChange,
    subtitleTrackIndex,
    onSubtitleTrackChange,
    mediaSegments,
    previousItem,
    nextItem,
    srcUrl,
    ...controls
}: JellyfinPlayerControlsProps) {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const backUrl = searchParams.get('backUrl') ?? undefined;
    const { config } = useConfig();
    const { reportProgress } = useReportPlaybackProgress();
    const [showStats, setShowStats] = useState(false);
    const [stats, setStats] = useState<RuntimePlaybackStats | null>(null);
    const { data: session } = useSession(item.Id, showStats);

    useEffect(() => {
        if (!player || !showStats) return;
        const update = () =>
            setStats(getRuntimePlaybackStats(player, item, session, audioTrackIndex, srcUrl));
        update();
        const interval = window.setInterval(update, 2000);
        return () => window.clearInterval(interval);
    }, [player, item, session, audioTrackIndex, srcUrl, showStats]);

    const advance = useCallback(() => {
        if (!nextItem) return;
        if (item.Id) {
            reportProgress({
                itemId: item.Id,
                positionTicks: item.RunTimeTicks || 0,
                isPaused: true,
            });
        }
        navigate(buildPlayerUrl(nextItem.Id!, backUrl));
    }, [nextItem, item.Id, item.RunTimeTicks, reportProgress, navigate, backUrl]);

    const audioStreams = item.MediaStreams?.filter((stream) => stream.Type === 'Audio') ?? [];
    const subtitleStreams = item.MediaStreams?.filter((stream) => stream.Type === 'Subtitle') ?? [];
    const isEpisode = item.Type === 'Episode';
    const title = isEpisode
        ? item.SeriesName +
          ' - S' +
          item.ParentIndexNumber +
          'E' +
          item.IndexNumber +
          ' - ' +
          item.Name
        : item.Name;
    const logoId = isEpisode ? item.SeriesId : item.Id;
    const getSegment = (type: 'Intro' | 'Outro') => {
        const segment = mediaSegments?.find((entry) => entry.Type === type);
        if (segment?.StartTicks == null || segment.EndTicks == null) return undefined;
        return { start: ticksToSeconds(segment.StartTicks), end: ticksToSeconds(segment.EndTicks) };
    };

    const renderPreview = (hoverTime: number, hoverPosition: number) => {
        const trickplayInfo = getPrimaryTrickplayInfo(item.Trickplay);
        if (!trickplayInfo) return null;

        const { imageIndex, x, y, width, height } = getTrickplayTile(hoverTime, trickplayInfo);

        const previewWidth = width || 320;
        const halfWidth = previewWidth / 2;
        const clampedPosition = Math.max(
            halfWidth,
            Math.min(hoverPosition, window.innerWidth - halfWidth)
        );

        return (
            <div
                className="absolute bottom-4 -translate-x-1/2 text-white pointer-events-none z-40 flex flex-col items-center"
                style={{ left: `${clampedPosition}px` }}
            >
                <div
                    className="relative overflow-hidden rounded-md mb-1"
                    style={{
                        width: width,
                        height: height,
                    }}
                >
                    <img
                        src={getTrickplayImageUrl(item.Id!, width || 320, imageIndex)}
                        style={{
                            position: 'absolute',
                            left: -x * (width || 0),
                            top: -y * (height || 0),
                            maxWidth: 'none',
                        }}
                        draggable={false}
                    />
                </div>
                <div className="text-center bg-black/90 p-1 px-2 rounded-md w-min">
                    {formatPlayTime(hoverTime)}
                </div>
            </div>
        );
    };

    return (
        <PlayerControls
            {...controls}
            title={title}
            logoUrl={
                config.showLogoInPlayerControls && logoId
                    ? getLogoUrl(
                          logoId,
                          { maxHeight: 40 },
                          isEpisode ? undefined : item.ImageTags?.Logo
                      )
                    : undefined
            }
            player={player}
            isLive={item.Type === 'TvChannel'}
            intro={getSegment('Intro')}
            outro={getSegment('Outro')}
            renderPreview={item.Trickplay ? renderPreview : undefined}
            stats={showStats ? stats : null}
            onStatsToggle={() => setShowStats(!showStats)}
            onBack={() => (backUrl ? navigate(backUrl) : navigate(-1))}
            onEnded={advance}
            onStartNext={() => {
                if (!player) return;
                player.pause();
                advance();
            }}
            previousItem={
                previousItem
                    ? {
                          href: buildPlayerUrl(previousItem.Id!, backUrl),
                          title: previousItem.Name ?? '',
                      }
                    : undefined
            }
            nextItem={
                nextItem
                    ? {
                          href: buildPlayerUrl(nextItem.Id!, backUrl),
                          title: nextItem.Name ?? '',
                          episodeNumber: {
                              season: nextItem.ParentIndexNumber,
                              episode: nextItem.IndexNumber,
                          },
                          poster: getPrimaryImageUrl(nextItem.Id!, { height: 180, width: 320 }),
                          runtime: ticksToReadableTime(nextItem.RunTimeTicks || 0),
                      }
                    : undefined
            }
            subtitles={
                subtitleStreams.length
                    ? {
                          value: subtitleTrackIndex?.toString() || 'off',
                          options: subtitleStreams.map((stream, index) => ({
                              value: index.toString(),
                              label: stream.DisplayTitle || stream.Language || 'Unknown',
                          })),
                          onChange: (value) => {
                              if (value === 'off') {
                                  onSubtitleTrackChange(null);
                                  removeLastSubtitleLanguage(item.Id || '');
                              } else {
                                  const index = parseInt(value, 10);
                                  onSubtitleTrackChange(index);
                                  setLastSubtitleLanguage(item.Id || '', index);
                              }
                          },
                      }
                    : undefined
            }
            audio={
                audioStreams.length > 1
                    ? {
                          value: audioTrackIndex?.toString() || '',
                          options: audioStreams.map((stream) => ({
                              value: stream.Index!.toString(),
                              label: (stream.Language || 'Unknown Language') + ' - ' + stream.Codec,
                          })),
                          onChange: (value) => {
                              const index = parseInt(value, 10);
                              onAudioTrackChange(index);
                              setLastAudioLanguage(item.Id || '', index);
                          },
                      }
                    : undefined
            }
        />
    );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    Play,
    Pause,
    Volume2,
    VolumeX,
    Maximize,
    ArrowLeft,
    PictureInPicture2,
    AudioLines,
    SkipForward,
    Subtitles,
    Dot,
    Info,
    Minimize,
    SkipBack,
    Settings2,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type {
    BaseItemDto,
    MediaSegmentDto,
    MediaSegmentType,
} from '@jellyfin/sdk/lib/generated-client/models';
import { Slider } from '../../components/ui/slider';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatPlayTime, ticksToSeconds } from '@pelagica/core';
import { buildPlayerUrl } from '@/utils/playerUrl';
import { isDesktopApp } from '@/utils/desktopApp';
import { useTranslation } from 'react-i18next';
import { usePlayerKeyboardControls } from '@/hooks/usePlayerKeyboardControls';
import { getLogoUrl } from '@pelagica/core';
import { useReportPlaybackProgress } from '@pelagica/core';
import { getRuntimePlaybackStats, type RuntimePlaybackStats } from '@/utils/playbackStats';
import { useSession } from '@pelagica/core';
import {
    removeLastSubtitleLanguage,
    setLastAudioLanguage,
    setLastSubtitleLanguage,
} from '@/utils/localstorageLastlanguage';
import { useConfig } from '@pelagica/core';
import PlayerTimeline from '@/pages/Player/PlayerTimeline';
import {
    getSeriesPlayerAutomationPreferences,
    setSeriesPlayerAutomationPreferences,
    type SeriesPlayerAutomationPreferences,
} from '@/utils/playerAutomationPreferences';

interface PlayerControlsProps {
    item: BaseItemDto;
    player: ReturnType<typeof import('video.js').default> | null;
    audioTrackIndex: number | null;
    onAudioTrackChange: (index: number) => void;
    subtitleTrackIndex: number | null;
    onSubtitleTrackChange: (index: number | null) => void;
    isFullscreen: boolean;
    onFullscreenToggle?: () => void;
    mediaSegments?: MediaSegmentDto[];
    previousItem?: BaseItemDto | null;
    nextItem?: BaseItemDto | null;
    srcUrl: string;
    playMethod: 'DirectPlay' | 'DirectStream' | 'Transcode';
    mediaSourceId?: string;
    containerRef: React.RefObject<HTMLDivElement | null>;
}

const PlayerControls = ({
    item,
    player,
    audioTrackIndex,
    onAudioTrackChange,
    subtitleTrackIndex,
    onSubtitleTrackChange,
    isFullscreen,
    onFullscreenToggle,
    mediaSegments,
    previousItem,
    nextItem,
    srcUrl,
    playMethod,
    mediaSourceId,
    containerRef,
}: PlayerControlsProps) => {
    const { t } = useTranslation('player');
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [wallClockNow, setWallClockNow] = useState(() => Date.now());
    const [bufferedTime, setBufferedTime] = useState(0);
    const [volume, setVolume] = useState(() => {
        const saved = localStorage.getItem('playerVolume');
        return saved ? parseFloat(saved) : 1;
    });
    const [isMuted, setIsMuted] = useState(false);
    const [showControls, setShowControls] = useState(true);
    const [isPiP, setIsPiP] = useState(false);
    const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const seriesId = item.Type === 'Episode' ? item.SeriesId : undefined;
    const [automationPreferences, setAutomationPreferences] =
        useState<SeriesPlayerAutomationPreferences>(() =>
            getSeriesPlayerAutomationPreferences(seriesId)
        );
    const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);
    const [suppressAutoNextForItem, setSuppressAutoNextForItem] = useState(false);
    const [hasEnded, setHasEnded] = useState(false);
    const introAutoSkippedRef = useRef<string | null>(null);
    const outroAutoTriggeredRef = useRef<string | null>(null);
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const backUrl = searchParams.get('backUrl');
    const { reportProgress } = useReportPlaybackProgress();
    const [stats, setStats] = useState<RuntimePlaybackStats | null>(null);
    const [showStats, setShowStats] = useState(false);
    const [container, setContainer] = useState<HTMLElement | null>(null);
    const { data: session } = useSession(item.Id, showStats);
    const [backButtonLogoFailed, setBackButtonLogoFailed] = useState(false);
    const { config } = useConfig();

    const handleBack = () => {
        if (backUrl) {
            navigate(backUrl);
        } else {
            navigate(-1);
        }
    };

    useEffect(() => {
        setContainer(containerRef.current);
    }, [containerRef]);

    useEffect(() => {
        setAutomationPreferences(getSeriesPlayerAutomationPreferences(seriesId));
        setAutoNextCountdown(null);
        setSuppressAutoNextForItem(false);
        setHasEnded(false);
        introAutoSkippedRef.current = null;
        outroAutoTriggeredRef.current = null;
    }, [item.Id, seriesId]);

    const updateAutomationPreference = (
        key: keyof SeriesPlayerAutomationPreferences,
        value: boolean
    ) => {
        const next = {
            ...automationPreferences,
            [key]: value,
        };

        setAutomationPreferences(next);
        setSeriesPlayerAutomationPreferences(seriesId, next);

        if (key === 'autoNextOnOutro') {
            setAutoNextCountdown(null);
            if (value) {
                setSuppressAutoNextForItem(false);
                outroAutoTriggeredRef.current = null;
            }
        }

        if (key === 'autoSkipIntro' && value) {
            introAutoSkippedRef.current = null;
        }
    };

    useEffect(() => {
        if (!player) return;
        const update = () =>
            setStats(getRuntimePlaybackStats(player, item, session, audioTrackIndex, srcUrl));
        update();
        const interval = setInterval(update, 2000);
        return () => clearInterval(interval);
    }, [player, item, session, audioTrackIndex, srcUrl, showStats]);

    const resetHideTimeout = () => {
        setShowControls(true);
        if (hideTimeoutRef.current) {
            clearTimeout(hideTimeoutRef.current);
        }
        hideTimeoutRef.current = setTimeout(() => {
            setShowControls(false);
        }, 3000);
    };

    const handleMouseMove = () => {
        resetHideTimeout();
    };

    const handleMouseLeave = () => {
        setShowControls(false);
        if (hideTimeoutRef.current) {
            clearTimeout(hideTimeoutRef.current);
        }
    };

    const markItemAsCompleted = useCallback(
        (itemId: string | undefined) => {
            if (!itemId) return;
            reportProgress({
                itemId,
                positionTicks: item.RunTimeTicks || 0,
                isPaused: true,
            });
        },
        [item.RunTimeTicks, reportProgress]
    );

    const goToNextItem = useCallback(() => {
        if (!nextItem) return;

        player?.pause();
        markItemAsCompleted(item.Id);
        navigate(buildPlayerUrl(nextItem.Id!, backUrl ?? undefined));
    }, [nextItem, player, markItemAsCompleted, item.Id, navigate, backUrl]);

    const seekTo = useCallback(
        (targetTime: number) => {
            if (!player || duration <= 0) return;

            const clamped = Math.max(0, Math.min(duration, targetTime));
            setCurrentTime(clamped);
            setWallClockNow(Date.now());

            const videoEl = player.el()?.querySelector('video') as
                | (HTMLVideoElement & { fastSeek?: (time: number) => void })
                | null;

            if (
                playMethod !== 'Transcode' &&
                videoEl &&
                typeof videoEl.fastSeek === 'function'
            ) {
                videoEl.fastSeek(clamped);
                return;
            }

            player.currentTime(clamped);
        },
        [player, duration, playMethod]
    );

    useEffect(() => {
        return () => {
            if (hideTimeoutRef.current) {
                clearTimeout(hideTimeoutRef.current);
            }
        };
    }, []);

    useEffect(() => {
        localStorage.setItem('playerVolume', volume.toString());
    }, [volume]);

    useEffect(() => {
        const interval = window.setInterval(() => setWallClockNow(Date.now()), 15_000);
        return () => window.clearInterval(interval);
    }, []);

    useEffect(() => {
        if (!player || player.isDisposed?.()) return;

        player.volume(volume);

        const updatePlayState = () => setIsPlaying(!player.paused());
        const updateTime = () => setCurrentTime(player.currentTime() || 0);
        const updateDuration = () => setDuration(player.duration() || 0);
        const updateMuted = () => setIsMuted(player.muted() || false);
        const updateBuffered = () => {
            const buffered = player.buffered();
            if (buffered && buffered.length > 0) {
                setBufferedTime(buffered.end(buffered.length - 1));
            }
        };

        const handleEnded = () => {
            setHasEnded(true);
            setAutoNextCountdown(null);

            if (!nextItem) return;

            if (automationPreferences.autoNextOnOutro && !suppressAutoNextForItem) {
                goToNextItem();
            } else {
                resetHideTimeout();
            }
        };

        // PiP event listeners
        const videoEl = player.el()?.querySelector('video');
        const handleEnterPiP = () => setIsPiP(true);
        const handleLeavePiP = () => setIsPiP(false);
        if (videoEl) {
            videoEl.addEventListener('enterpictureinpicture', handleEnterPiP);
            videoEl.addEventListener('leavepictureinpicture', handleLeavePiP);
        }

        player.on('play', updatePlayState);
        player.on('pause', updatePlayState);
        player.on('timeupdate', updateTime);
        player.on('timeupdate', updateBuffered);
        player.on('loadedmetadata', updateDuration);
        player.on('progress', updateBuffered);
        player.on('volumechange', updateMuted);
        player.on('ended', handleEnded);

        return () => {
            player.off('play', updatePlayState);
            player.off('pause', updatePlayState);
            player.off('timeupdate', updateTime);
            player.off('timeupdate', updateBuffered);
            player.off('loadedmetadata', updateDuration);
            player.off('progress', updateBuffered);
            player.off('volumechange', updateMuted);
            player.off('ended', handleEnded);

            if (videoEl) {
                videoEl.removeEventListener('enterpictureinpicture', handleEnterPiP);
                videoEl.removeEventListener('leavepictureinpicture', handleLeavePiP);
            }
        };
    }, [
        player,
        volume,
        nextItem,
        automationPreferences.autoNextOnOutro,
        suppressAutoNextForItem,
        goToNextItem,
    ]);

    const togglePlay = useCallback(() => {
        if (!player) return;
        if (player.paused()) {
            player.play();
        } else {
            player.pause();
        }
    }, [player]);

    const togglePiP = useCallback(async () => {
        if (!player) return;
        const videoEl = player.el()?.querySelector('video');
        if (!videoEl) return;

        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else if (document.pictureInPictureEnabled) {
                await videoEl.requestPictureInPicture();
            }
        } catch (error) {
            console.error('Error toggling PiP:', error);
        }
    }, [player]);

    const handleVolumeChange = (values: number[]) => {
        if (!player || values.length === 0) return;
        const newVolume = values[0];
        setVolume(newVolume);
        if (newVolume > 0 && isMuted) player.muted(false);
        if (newVolume === 0 && !isMuted) player.muted(true);
        player.volume(newVolume);
    };

    const toggleMute = useCallback(() => {
        if (!player) return;
        player.muted(!isMuted);
    }, [player, isMuted]);

    const toggleFullscreen = useCallback(() => {
        onFullscreenToggle?.();
    }, [onFullscreenToggle]);

    const handleAudioTrackChange = (value: string) => {
        const index = parseInt(value, 10);
        onAudioTrackChange(index);
        setLastAudioLanguage(item.Id || '', index);
    };

    const handleSubtitleTrackChange = (value: string) => {
        if (value === 'off') {
            onSubtitleTrackChange(null);
            removeLastSubtitleLanguage(item.Id || '');
        } else {
            const index = parseInt(value, 10);
            onSubtitleTrackChange(index);
            setLastSubtitleLanguage(item.Id || '', index);
        }
    };

    const getMediaSegment = useCallback(
        (type: MediaSegmentType) => {
            if (!mediaSegments || mediaSegments.length === 0) return null;
            return mediaSegments.find((segment) => segment.Type === type) || null;
        },
        [mediaSegments]
    );

    const handleSkipSegment = useCallback(
        (type: MediaSegmentType) => {
            const segment = getMediaSegment(type);
            if (segment?.EndTicks) {
                seekTo(ticksToSeconds(segment.EndTicks));
            }
        },
        [getMediaSegment, seekTo]
    );

    const handleSeekBackward = useCallback(() => {
        seekTo((player?.currentTime() || 0) - 10);
    }, [player, seekTo]);

    const handleSeekForward = useCallback(() => {
        seekTo((player?.currentTime() || 0) + 10);
    }, [player, seekTo]);

    usePlayerKeyboardControls({
        togglePlay,
        toggleMute,
        toggleFullscreen,
        togglePiP,
        handleSeekBackward,
        handleSeekForward,
    });

    const introSegment = getMediaSegment('Intro');
    const introActive =
        !!introSegment &&
        introSegment.StartTicks != null &&
        introSegment.EndTicks != null &&
        currentTime >= ticksToSeconds(introSegment.StartTicks) &&
        currentTime < ticksToSeconds(introSegment.EndTicks);

    const outroSegment = getMediaSegment('Outro');
    const outroActive =
        !!outroSegment &&
        outroSegment.StartTicks != null &&
        outroSegment.EndTicks != null &&
        currentTime >= ticksToSeconds(outroSegment.StartTicks) &&
        currentTime < ticksToSeconds(outroSegment.EndTicks);

    const showSkipIntroButton = introActive && !automationPreferences.autoSkipIntro;
    const showManualNextButton =
        !!nextItem &&
        (outroActive || hasEnded) &&
        (!automationPreferences.autoNextOnOutro || suppressAutoNextForItem);

    useEffect(() => {
        if (
            !item.Id ||
            !introActive ||
            !automationPreferences.autoSkipIntro ||
            introAutoSkippedRef.current === item.Id
        ) {
            return;
        }

        introAutoSkippedRef.current = item.Id;
        handleSkipSegment('Intro');
    }, [
        item.Id,
        introActive,
        automationPreferences.autoSkipIntro,
        handleSkipSegment,
    ]);

    useEffect(() => {
        if (
            !item.Id ||
            !nextItem ||
            !outroActive ||
            !automationPreferences.autoNextOnOutro ||
            suppressAutoNextForItem ||
            outroAutoTriggeredRef.current === item.Id
        ) {
            return;
        }

        outroAutoTriggeredRef.current = item.Id;
        setAutoNextCountdown(3);
        resetHideTimeout();
    }, [
        item.Id,
        nextItem,
        outroActive,
        automationPreferences.autoNextOnOutro,
        suppressAutoNextForItem,
    ]);

    useEffect(() => {
        if (autoNextCountdown === null) return;

        if (!outroActive) {
            setAutoNextCountdown(null);
            outroAutoTriggeredRef.current = null;
            return;
        }

        if (autoNextCountdown <= 0) {
            setAutoNextCountdown(null);
            goToNextItem();
            return;
        }

        const timeout = window.setTimeout(() => {
            setAutoNextCountdown((value) => (value === null ? null : value - 1));
        }, 1000);

        return () => window.clearTimeout(timeout);
    }, [autoNextCountdown, goToNextItem, outroActive]);

    const clampedCurrentTime = duration > 0 ? Math.min(currentTime, duration) : currentTime;

    const title =
        item.Type === 'Episode'
            ? `${item.SeriesName} - S${item.ParentIndexNumber}E${item.IndexNumber} - ${item.Name}`
            : item.Name;

    const backButtonImageId = item.Type === 'Episode' ? item.SeriesId : item.Id;
    const backButtonImageTag = item.Type === 'Episode' ? undefined : item.ImageTags?.Logo;

    const isLive = item.Type === 'TvChannel';

    const audioStreams = item.MediaStreams?.filter((s) => s.Type === 'Audio') || [];
    const subtitleStreams = item.MediaStreams?.filter((s) => s.Type === 'Subtitle') || [];

    const timeRemaining = Math.max(0, duration - currentTime);
    const playbackRate = Math.max(0.1, player?.playbackRate?.() || 1);
    const endTimeLabel =
        duration > 0
            ? new Date(
                  wallClockNow + (timeRemaining / playbackRate) * 1000
              ).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
              })
            : null;
    return (
        <>
            <div
                className="absolute top-0 left-0 w-full p-4 bg-linear-to-b from-black/80 to-transparent z-50 text-gray-200 text-lg flex items-center gap-2 transition-opacity duration-300"
                style={{
                    opacity: showControls ? 1 : 0,
                    pointerEvents: showControls ? 'auto' : 'none',
                }}
                onMouseMove={handleMouseMove}
            >
                <Button variant="ghost" onClick={handleBack}>
                    <ArrowLeft />
                </Button>
                {backButtonLogoFailed || (config && !config.showLogoInPlayerControls) ? (
                    <h1>{title}</h1>
                ) : (
                    <img
                        className="h-9 object-contain"
                        src={getLogoUrl(backButtonImageId!, { maxHeight: 40 }, backButtonImageTag)}
                        onError={() => setBackButtonLogoFailed(true)}
                    />
                )}
            </div>
            <div
                className={`absolute inset-0 z-10 p-4 ${showControls ? '' : 'cursor-none'}`}
                onClick={togglePlay}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
            />
            <div className="absolute bottom-28 right-8 z-30 flex items-end gap-2">
                {showSkipIntroButton && (
                    <Button
                        variant={'default'}
                        onClick={() => handleSkipSegment('Intro')}
                        className="cursor-pointer transition-transform duration-150 hover:scale-105 active:scale-95"
                        title={t('skipIntro')}
                    >
                        <SkipForward />
                        {t('skipIntro')}
                    </Button>
                )}

                {showManualNextButton && (
                    <Button
                        variant={'default'}
                        onClick={goToNextItem}
                        className="cursor-pointer transition-transform duration-150 hover:scale-105 active:scale-95"
                        title="Próximo episódio"
                    >
                        <SkipForward />
                        Próximo episódio
                    </Button>
                )}

                {autoNextCountdown !== null && nextItem && (
                    <div className="w-72 rounded-xl border border-white/15 bg-black/85 p-4 text-white shadow-2xl backdrop-blur-md">
                        <div className="text-xs uppercase tracking-[0.18em] text-white/55">
                            Encerramento detectado
                        </div>
                        <div className="mt-1 text-lg font-medium">
                            Próximo episódio em {autoNextCountdown}
                        </div>
                        <div className="mt-3 flex gap-2">
                            <Button
                                variant={'default'}
                                className="flex-1"
                                onClick={goToNextItem}
                            >
                                <SkipForward />
                                Agora
                            </Button>
                            <Button
                                variant={'outline'}
                                className="flex-1"
                                onClick={() => {
                                    setAutoNextCountdown(null);
                                    setSuppressAutoNextForItem(true);
                                }}
                            >
                                Continuar assistindo
                            </Button>
                        </div>
                    </div>
                )}
            </div>
            <div
                className={`absolute top-18 left-8 z-30 p-4 bg-black/70 text-white text-sm rounded-md max-w-sm ${showStats && stats ? '' : 'hidden'}`}
                style={{
                    pointerEvents: showStats && stats ? 'auto' : 'none',
                }}
                onMouseEnter={handleMouseMove}
                onMouseMove={handleMouseMove}
            >
                {stats && (
                    <div>
                        <h4 className="mb-1">Playback Info</h4>
                        <div className="ml-2">
                            <p>
                                <span>Player</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.playbackInfo.player}
                                </span>
                            </p>
                            <p>
                                <span>Play method</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.playbackInfo.transcoding ? 'Transcoded' : 'Direct'}
                                </span>
                            </p>
                            <p>
                                <span>Protocol</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.playbackInfo.protocol}
                                </span>
                            </p>
                            <p>
                                <span>Live</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.playbackInfo.live ? 'Yes' : 'No'}
                                </span>
                            </p>
                        </div>
                        <h4 className="mb-1 mt-3">Video Info</h4>
                        <div className="ml-2">
                            <p>
                                <span>Video Resolution</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.videoInfo.videoResolution.width}x
                                    {stats.videoInfo.videoResolution.height}
                                </span>
                            </p>
                            <p>
                                <span>Player Dimensions</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.videoInfo.playerDimensions.width}x
                                    {stats.videoInfo.playerDimensions.height}
                                </span>
                            </p>
                            <p>
                                <span>Dropped Frames</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.videoInfo.droppedFrames}
                                </span>
                            </p>
                            <p>
                                <span>Corrupted Frames</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.videoInfo.corruptedFrames}
                                </span>
                            </p>
                            <p>
                                <span>Total Frames</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.videoInfo.totalFrames}
                                </span>
                            </p>
                        </div>
                        <h4 className="mb-1 mt-3">Media Info</h4>
                        <div className="ml-2">
                            <p>
                                <span>Video Codec</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.videoCodec}
                                </span>
                            </p>
                            <p>
                                <span>Video Bitrate</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.videoBitrateKbps ?? 'N/A'} kbps
                                </span>
                            </p>
                            <p>
                                <span>Video Range Type</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.videoRangeType || 'N/A'}
                                </span>
                            </p>
                            <p>
                                <span>Audio Codec</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.audioCodec}
                                </span>
                            </p>
                            <p>
                                <span>Audio Bitrate</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.audioBitrateKbps ?? 'N/A'} kbps
                                </span>
                            </p>
                            <p>
                                <span>Audio Channels</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.audioChannels}
                                </span>
                            </p>
                            <p>
                                <span>Audio Sample Rate</span>{' '}
                                <span className="text-muted-foreground">
                                    {stats.mediaInfo.audioSampleRate} Hz
                                </span>
                            </p>
                        </div>
                    </div>
                )}
            </div>
            <div
                className="absolute bottom-0 left-0 right-0 z-20 bg-linear-to-t from-black/80 to-transparent p-4 transition-opacity duration-300"
                style={{
                    opacity: showControls ? 1 : 0,
                    pointerEvents: showControls ? 'auto' : 'none',
                }}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
            >
                {/* Progress bar */}
                {!isLive && (
                    <PlayerTimeline
                        item={item}
                        currentTime={currentTime}
                        duration={duration}
                        bufferedTime={bufferedTime}
                        mediaSourceId={mediaSourceId}
                        onSeek={seekTo}
                    />
                )}

                {/* Controls */}
                <div className="flex items-center justify-between text-white gap-4">
                    <div className="flex items-center gap-2">
                        {previousItem && (
                            <Button
                                variant={'ghost'}
                                size={'icon-lg'}
                                className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                                title={t('previousItem')}
                                asChild
                            >
                                <Link to={buildPlayerUrl(previousItem.Id!, backUrl ?? undefined)}>
                                    <SkipBack size={24} />
                                </Link>
                            </Button>
                        )}
                        <Button
                            variant={'ghost'}
                            size={'icon-lg'}
                            onClick={togglePlay}
                            className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                        >
                            {isPlaying ? <Pause size={24} /> : <Play size={24} />}
                        </Button>
                        {nextItem && (
                            <Button
                                variant={'ghost'}
                                size={'icon-lg'}
                                className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                                title={t('nextItem')}
                                asChild
                            >
                                <Link to={buildPlayerUrl(nextItem.Id!, backUrl ?? undefined)}>
                                    <SkipForward size={24} />
                                </Link>
                            </Button>
                        )}
                        {isLive ? (
                            <div className="flex items-center gap-1.5 text-sm ml-2">
                                <Dot className="text-red-500 -mx-1" size={32} />
                                {t('live')}
                            </div>
                        ) : (
                            <div className="text-sm ml-2 flex items-center gap-2">
                                <span>
                                    {formatPlayTime(clampedCurrentTime)} / {formatPlayTime(duration)}
                                </span>
                                {endTimeLabel && (
                                    <span className="text-white/60">
                                        {'\u00b7 termina \u00e0s '}
                                        {endTimeLabel}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        {seriesId && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant={'ghost'}
                                        size={'icon-lg'}
                                        className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                                        title="Automação desta série"
                                    >
                                        <Settings2 />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    container={container}
                                    align="end"
                                    className="w-72"
                                >
                                    <DropdownMenuLabel>Automação desta série</DropdownMenuLabel>
                                    <div className="px-2 pb-1 text-xs text-muted-foreground">
                                        {item.SeriesName}
                                    </div>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuCheckboxItem
                                        checked={automationPreferences.autoSkipIntro}
                                        onCheckedChange={(checked) =>
                                            updateAutomationPreference(
                                                'autoSkipIntro',
                                                checked === true
                                            )
                                        }
                                        onSelect={(event) => event.preventDefault()}
                                    >
                                        Pular abertura automaticamente
                                    </DropdownMenuCheckboxItem>
                                    <DropdownMenuCheckboxItem
                                        checked={automationPreferences.autoNextOnOutro}
                                        onCheckedChange={(checked) =>
                                            updateAutomationPreference(
                                                'autoNextOnOutro',
                                                checked === true
                                            )
                                        }
                                        onSelect={(event) => event.preventDefault()}
                                    >
                                        Ir para o próximo episódio automaticamente
                                    </DropdownMenuCheckboxItem>
                                    <DropdownMenuSeparator />
                                    <div className="px-2 py-1 text-xs text-muted-foreground">
                                        Preferência salva somente para esta série.
                                    </div>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        <Button
                            variant={'ghost'}
                            size={'icon-lg'}
                            onClick={() => setShowStats(!showStats)}
                            className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                            title="Toggle Stats"
                        >
                            <Info />
                        </Button>
                        {subtitleStreams.length > 0 && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant={'ghost'}
                                        size={'icon-lg'}
                                        className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                                    >
                                        <Subtitles />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent container={container}>
                                    <DropdownMenuLabel>{t('subtitles')}</DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuRadioGroup
                                        value={subtitleTrackIndex?.toString() || 'off'}
                                        onValueChange={handleSubtitleTrackChange}
                                    >
                                        <DropdownMenuRadioItem value="off">
                                            {t('off')}
                                        </DropdownMenuRadioItem>
                                        {subtitleStreams.map((stream, index) => (
                                            <DropdownMenuRadioItem
                                                key={index}
                                                value={index.toString()}
                                            >
                                                {stream.DisplayTitle ||
                                                    stream.Language ||
                                                    'Unknown'}
                                            </DropdownMenuRadioItem>
                                        ))}
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        {audioStreams.length > 1 && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant={'ghost'}
                                        size={'icon-lg'}
                                        className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                                    >
                                        <AudioLines />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent container={container}>
                                    <DropdownMenuLabel>{t('audioTracks')}</DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuRadioGroup
                                        value={audioTrackIndex?.toString() || ''}
                                        onValueChange={handleAudioTrackChange}
                                    >
                                        {audioStreams.map((stream, index) => (
                                            <DropdownMenuRadioItem
                                                key={index}
                                                value={stream.Index!.toString()}
                                            >
                                                {stream.Language || 'Unknown Language'} -{' '}
                                                {stream.Codec}
                                            </DropdownMenuRadioItem>
                                        ))}
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        <Button
                            variant={'ghost'}
                            size={'icon-lg'}
                            onClick={toggleMute}
                            className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                        >
                            {isMuted ? <VolumeX /> : <Volume2 />}
                        </Button>
                        <Slider
                            min={0}
                            max={1}
                            step={0.1}
                            value={isMuted ? [0] : [volume]}
                            onValueChange={handleVolumeChange}
                            className="w-25 cursor-pointer mr-2"
                        />
                        {document.pictureInPictureEnabled && !isDesktopApp() && (
                            <Button
                                variant={'ghost'}
                                size={'icon-lg'}
                                onClick={togglePiP}
                                className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                                title="Picture in Picture"
                            >
                                <PictureInPicture2
                                    size={20}
                                    className={isPiP ? 'text-brand' : ''}
                                />
                            </Button>
                        )}
                        <Button
                            variant={'ghost'}
                            size={'icon-lg'}
                            onClick={toggleFullscreen}
                            className="cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95"
                        >
                            {isFullscreen ? <Minimize /> : <Maximize />}
                        </Button>
                    </div>
                </div>
            </div>
        </>
    );
};

export default PlayerControls;

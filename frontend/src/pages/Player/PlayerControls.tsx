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
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Link } from 'react-router';
import { Slider } from '../../components/ui/slider';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatPlayTime } from '@pelagica/core';
import { isDesktopApp } from '@/utils/desktopApp';
import { useTranslation } from 'react-i18next';
import { usePlayerKeyboardControls } from '@/hooks/usePlayerKeyboardControls';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { RuntimePlaybackStats } from '@/utils/playbackStats';
import type { VideoJsPlayer } from './VideoPlayer';

interface TrackMenu {
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}

interface AdjacentEpisode {
    href: string;
    title: string;
    episodeNumber?: { season?: number | null; episode?: number | null };
    poster?: string;
    runtime?: string;
    onNavigate?: () => void;
}

interface SkipSegment {
    start: number;
    end: number;
}

interface PlayerControlsProps {
    title?: string | null;
    logoUrl?: string;
    player: VideoJsPlayer | null;
    audio?: TrackMenu;
    subtitles?: TrackMenu;
    isFullscreen: boolean;
    onFullscreenToggle?: () => void;
    isLive?: boolean;
    intro?: SkipSegment;
    outro?: SkipSegment;
    previousItem?: AdjacentEpisode;
    nextItem?: AdjacentEpisode;
    onBack: () => void;
    onEnded?: () => void;
    onStartNext?: () => void;
    stats?: RuntimePlaybackStats | null;
    onStatsToggle?: () => void;
    renderPreview?: (time: number, position: number) => React.ReactNode;
    extraControls?: React.ReactNode;
    containerRef: React.RefObject<HTMLDivElement | null>;
}

const PlayerControls = ({
    title,
    logoUrl,
    player,
    audio,
    subtitles,
    isFullscreen,
    onFullscreenToggle,
    isLive,
    intro,
    outro,
    previousItem,
    nextItem,
    onBack,
    onEnded,
    onStartNext,
    stats,
    onStatsToggle,
    renderPreview,
    extraControls,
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
    const [hoverTime, setHoverTime] = useState<number | null>(null);
    const [hoverPosition, setHoverPosition] = useState<number>(0);
    const [showControls, setShowControls] = useState(true);
    const [isPiP, setIsPiP] = useState(false);
    const progressRef = useRef<HTMLDivElement>(null);
    const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [dismissedNextItemPrompt, setDismissedNextItemPrompt] = useState(false);
    const [container, setContainer] = useState<HTMLElement | null>(null);
    const [backButtonLogoFailed, setBackButtonLogoFailed] = useState(false);

    useEffect(() => {
        setContainer(containerRef.current);
    }, [containerRef]);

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
        const updateDuration = () => {
            const runtime = player.duration();
            setDuration(typeof runtime === 'number' && Number.isFinite(runtime) ? runtime : 0);
        };
        const updateMuted = () => setIsMuted(player.muted() || false);
        const updateBuffered = () => {
            const buffered = player.buffered();
            if (buffered && buffered.length > 0) {
                setBufferedTime(buffered.end(buffered.length - 1));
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
        player.on('durationchange', updateDuration);
        updateDuration();
        player.on('progress', updateBuffered);
        player.on('volumechange', updateMuted);
        if (onEnded) player.on('ended', onEnded);

        return () => {
            player.off('play', updatePlayState);
            player.off('pause', updatePlayState);
            player.off('timeupdate', updateTime);
            player.off('timeupdate', updateBuffered);
            player.off('loadedmetadata', updateDuration);
            player.off('durationchange', updateDuration);
            player.off('progress', updateBuffered);
            player.off('volumechange', updateMuted);
            if (onEnded) player.off('ended', onEnded);

            if (videoEl) {
                videoEl.removeEventListener('enterpictureinpicture', handleEnterPiP);
                videoEl.removeEventListener('leavepictureinpicture', handleLeavePiP);
            }
        };
    }, [player, volume, onEnded]);

    const togglePlay = useCallback(() => {
        if (!player) return;
        if (player.paused()) {
            void player.play()?.catch(() => {});
        } else {
            player.pause();
        }
    }, [player]);

    const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!player || !progressRef.current) return;
        const rect = progressRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percentage = x / rect.width;
        player.currentTime(percentage * duration);
    };

    const handleProgressHover = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!progressRef.current || !duration) return;
        const rect = progressRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percentage = Math.max(0, Math.min(1, x / rect.width));
        setHoverTime(percentage * duration);
        setHoverPosition(x);
    };

    const handleProgressLeave = () => {
        setHoverTime(null);
    };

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

    const handleSeekBackward = useCallback(() => {
        if (!player) return;
        const newTime = Math.max(0, (player.currentTime() || 0) - 10);
        player.currentTime(newTime);
    }, [player]);

    const handleSeekForward = useCallback(() => {
        if (!player) return;
        const newTime = Math.min(duration, (player.currentTime() || 0) + 10);
        player.currentTime(newTime);
    }, [player, duration]);

    usePlayerKeyboardControls({
        togglePlay,
        toggleMute,
        toggleFullscreen,
        togglePiP,
        handleSeekBackward,
        handleSeekForward,
    });

    const showSkipIntroButton = intro && currentTime > intro.start && currentTime < intro.end;
    const showSkipOutroButton = outro && currentTime > outro.start && currentTime < outro.end;

    const clampedCurrentTime = duration > 0 ? Math.min(currentTime, duration) : currentTime;
    const progressPercentage = Math.min(
        100,
        duration > 0 ? (clampedCurrentTime / duration) * 100 : 0
    );
    const bufferedPercentage = Math.min(100, duration > 0 ? (bufferedTime / duration) * 100 : 0);

    const timeRemaining = Math.max(0, duration - currentTime);
    const playbackRate = Math.max(0.1, player?.playbackRate?.() || 1);
    const endTimeLabel =
        duration > 0
            ? new Date(wallClockNow + (timeRemaining / playbackRate) * 1000).toLocaleTimeString(
                  [],
                  {
                      hour: '2-digit',
                      minute: '2-digit',
                  }
              )
            : null;
    const showNextItemPrompt =
        nextItem &&
        duration > 0 &&
        !dismissedNextItemPrompt &&
        (timeRemaining <= 30 || // 30 sec remaining
            (duration > 0 && currentTime / duration >= 0.95)); // or 95% complete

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
                <Button variant="ghost" onClick={onBack}>
                    <ArrowLeft />
                </Button>
                {backButtonLogoFailed || !logoUrl ? (
                    <h1>{title}</h1>
                ) : (
                    <img
                        className="h-9 object-contain"
                        src={logoUrl}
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
            <div className="absolute bottom-28 right-8 z-30 flex gap-2">
                {showSkipIntroButton && !showNextItemPrompt && (
                    <Button
                        variant={'default'}
                        onClick={() => player?.currentTime(intro.end)}
                        className="cursor-pointer"
                        title={t('skipIntro')}
                    >
                        <SkipForward />
                        {t('skipIntro')}
                    </Button>
                )}
                {showSkipOutroButton && !showNextItemPrompt && (
                    <Button
                        variant={'default'}
                        onClick={() => player?.currentTime(outro.end)}
                        className="cursor-pointer"
                        title={t('skipOutro')}
                    >
                        <SkipForward />
                        {t('skipOutro')}
                    </Button>
                )}
                {showNextItemPrompt && (
                    <Card className="gap-2 w-60 md:w-80">
                        <CardHeader>
                            <CardTitle className="text-xl sm:text-2xl">
                                {t('upNext', {
                                    seconds: timeRemaining.toFixed(0),
                                })}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="flex flex-col">
                            {nextItem.poster && (
                                <img
                                    src={nextItem.poster}
                                    alt={nextItem.title || 'Next item poster'}
                                    className="w-full h-auto rounded mb-3 hidden sm:block"
                                />
                            )}
                            <div className="flex items-center">
                                <p>
                                    {nextItem.episodeNumber &&
                                        t('seasonEpisode', nextItem.episodeNumber) + ' ⋅ '}
                                    {nextItem.title}
                                </p>
                            </div>
                            {nextItem.runtime && (
                                <div className="flex items-center text-muted-foreground text-xs mb-3">
                                    <p>{nextItem.runtime}</p>
                                </div>
                            )}
                            <div className="flex items-center gap-2 w-full">
                                <Button
                                    variant={'default'}
                                    className="flex-1"
                                    onClick={onStartNext}
                                >
                                    <SkipForward />
                                    {t('startNow')}
                                </Button>
                                <Button
                                    variant={'outline'}
                                    className="flex-1"
                                    onClick={() => {
                                        setDismissedNextItemPrompt(true);
                                    }}
                                >
                                    {t('dismiss')}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                )}
            </div>
            <div
                className={`absolute top-18 left-8 z-30 p-4 bg-black/70 text-white text-sm rounded-md max-w-sm ${stats ? '' : 'hidden'}`}
                style={{
                    pointerEvents: stats ? 'auto' : 'none',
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
                    <div
                        ref={progressRef}
                        className="w-full h-3 rounded cursor-pointer mb-4 transition-all relative"
                        onClick={handleProgressClick}
                        onMouseMove={handleProgressHover}
                        onMouseLeave={handleProgressLeave}
                    >
                        {/* Actually visible bar that's smaller for better asthetics */}
                        <div className="absolute top-1 left-0 w-full h-1 bg-gray-600 rounded pointer-events-none z-0" />
                        {/* buffered progress */}
                        <div
                            className="absolute top-1 left-0 h-1 bg-gray-500 rounded pointer-events-none z-5"
                            style={{ width: `${bufferedPercentage}%` }}
                        />
                        {/** Bar that shows the hovered time */}
                        <div
                            className="absolute top-1 left-0 h-1 bg-white/20 rounded pointer-events-none z-10"
                            style={{
                                width:
                                    hoverTime !== null ? `${(hoverTime / duration) * 100}%` : '0%',
                            }}
                        />
                        {/* current progress */}
                        <div
                            className="absolute top-1 left-0 h-1 bg-brand rounded pointer-events-none z-15 transition-[width] duration-250 ease-linear"
                            style={{ width: `${progressPercentage}%` }}
                        />
                        {/* Hover preview */}
                        {hoverTime !== null && renderPreview?.(hoverTime, hoverPosition)}
                    </div>
                )}

                {/* Controls */}
                <div className="flex items-center justify-between text-white gap-4">
                    <div className="flex items-center gap-2">
                        {previousItem && (
                            <Button
                                variant={'ghost'}
                                size={'icon-lg'}
                                className="cursor-pointer"
                                title={t('previousItem')}
                                asChild
                            >
                                <Link
                                    to={previousItem.href}
                                    onClick={(event) => {
                                        if (
                                            !previousItem.onNavigate ||
                                            event.button !== 0 ||
                                            event.metaKey ||
                                            event.ctrlKey ||
                                            event.shiftKey ||
                                            event.altKey ||
                                            event.defaultPrevented
                                        )
                                            return;
                                        event.preventDefault();
                                        previousItem.onNavigate();
                                    }}
                                >
                                    <SkipBack size={24} />
                                </Link>
                            </Button>
                        )}
                        <Button
                            variant={'ghost'}
                            size={'icon-lg'}
                            onClick={togglePlay}
                            className="cursor-pointer"
                        >
                            {isPlaying ? <Pause size={24} /> : <Play size={24} />}
                        </Button>
                        {nextItem && (
                            <Button
                                variant={'ghost'}
                                size={'icon-lg'}
                                className="cursor-pointer"
                                title={t('nextItem')}
                                asChild
                            >
                                <Link
                                    to={nextItem.href}
                                    onClick={(event) => {
                                        if (
                                            !nextItem.onNavigate ||
                                            event.button !== 0 ||
                                            event.metaKey ||
                                            event.ctrlKey ||
                                            event.shiftKey ||
                                            event.altKey ||
                                            event.defaultPrevented
                                        )
                                            return;
                                        event.preventDefault();
                                        nextItem.onNavigate();
                                    }}
                                >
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
                                    {formatPlayTime(clampedCurrentTime)} /{' '}
                                    {formatPlayTime(duration)}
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
                        {extraControls}
                        {onStatsToggle && (
                            <Button
                                variant={'ghost'}
                                size={'icon-lg'}
                                onClick={onStatsToggle}
                                className="cursor-pointer"
                                title="Toggle Stats"
                            >
                                <Info />
                            </Button>
                        )}
                        {subtitles && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant={'ghost'}
                                        size={'icon-lg'}
                                        className="cursor-pointer"
                                    >
                                        <Subtitles />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent container={container}>
                                    <DropdownMenuLabel>{t('subtitles')}</DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuRadioGroup
                                        value={subtitles.value}
                                        onValueChange={subtitles.onChange}
                                    >
                                        <DropdownMenuRadioItem value="off">
                                            {t('off')}
                                        </DropdownMenuRadioItem>
                                        {subtitles.options.map(({ value, label }) => (
                                            <DropdownMenuRadioItem key={value} value={value}>
                                                {label}
                                            </DropdownMenuRadioItem>
                                        ))}
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        {audio && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant={'ghost'}
                                        size={'icon-lg'}
                                        className="cursor-pointer"
                                    >
                                        <AudioLines />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent container={container}>
                                    <DropdownMenuLabel>{t('audioTracks')}</DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuRadioGroup
                                        value={audio.value}
                                        onValueChange={audio.onChange}
                                    >
                                        {audio.options.map(({ value, label }) => (
                                            <DropdownMenuRadioItem key={value} value={value}>
                                                {label}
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
                            className="cursor-pointer"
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
                                className="cursor-pointer"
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
                            className="cursor-pointer"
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

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PlayerControls from '@/pages/Player/PlayerControls';
import VideoPlayer, { type VideoJsPlayer } from '@/pages/Player/VideoPlayer';
import {
    hideTrafficLights,
    isDesktopApp,
    onNativeFullscreenChange,
    showTrafficLights,
    toggleNativeFullscreen,
} from '@/utils/desktopApp';
import {
    getExternalSource,
    readExternalCatalog,
    readExternalProgress,
    setExternalSource,
    type ExternalEpisode,
    type ExternalSeries,
} from '@/utils/externalPlaybackStorage';
import { buildExternalPlayerUrl } from '@/utils/playerUrl';
import { externalText as text } from './externalText';
import { trackExternalPlayback } from './trackExternalPlayback';

interface EpisodePageProps {
    series: ExternalSeries;
    index: number;
}

function EpisodePage({ series, index }: EpisodePageProps) {
    const episode = series.episodes[index];
    const [source, setSource] = useState(() => getExternalSource(episode.id));
    const [error, setError] = useState<string>();
    const [invalidSource, setInvalidSource] = useState(false);

    const handleSource = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const input = String(new FormData(event.currentTarget).get('source') ?? '');
        try {
            setSource(setExternalSource(episode.id, input));
            setInvalidSource(false);
            setError(undefined);
        } catch {
            setInvalidSource(true);
        }
    };

    if (source && !error) {
        return (
            <ExternalPlayback
                series={series}
                index={index}
                source={source}
                onError={setError}
                onChangeSource={() => setSource(undefined)}
            />
        );
    }

    return (
        <main className="mx-auto max-w-2xl space-y-5 px-5 py-10">
            <Link className="text-sm text-muted-foreground underline" to="/external">
                {text.back}
            </Link>
            <h1 className="text-2xl font-semibold">
                {series.title} · {episode.title}
            </h1>
            {error && <p role="alert">{error}</p>}
            <form className="space-y-3" onSubmit={handleSource}>
                <label className="block space-y-2">
                    <span>{text.source}</span>
                    <Input
                        name="source"
                        type="url"
                        autoComplete="off"
                        required
                        aria-describedby="source-help"
                    />
                </label>
                <p id="source-help" className="text-sm text-muted-foreground">
                    {text.sourceHelp}
                </p>
                {invalidSource && <p role="alert">{text.invalidSource}</p>}
                <Button type="submit">{text.play}</Button>
            </form>
        </main>
    );
}

interface ExternalPlaybackProps extends EpisodePageProps {
    source: string;
    onError: (message: string) => void;
    onChangeSource: () => void;
}

function ExternalPlayback({
    series,
    index,
    source,
    onError,
    onChangeSource,
}: ExternalPlaybackProps) {
    const episode = series.episodes[index];
    const previous = series.episodes[index - 1];
    const next = series.episodes[index + 1];
    const navigate = useNavigate();
    const [player, setPlayer] = useState<VideoJsPlayer | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [storageError, setStorageError] = useState(false);
    const [resumeSeconds] = useState(() => {
        const progress = readExternalProgress(episode.id);
        return progress?.completed ? 0 : (progress?.positionSeconds ?? 0);
    });
    const navigated = useRef(false);
    const tracker = useRef<ReturnType<typeof trackExternalPlayback> | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onFullscreen = () => setIsFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onFullscreen);
        const offNative = onNativeFullscreenChange(setIsFullscreen);
        void hideTrafficLights();
        return () => {
            document.removeEventListener('fullscreenchange', onFullscreen);
            offNative();
            void showTrafficLights();
        };
    }, []);

    const onReady = useCallback(
        (instance: VideoJsPlayer) => {
            tracker.current = trackExternalPlayback(instance, episode.id, () =>
                setStorageError(true)
            );
            setPlayer(instance);
        },
        [episode.id]
    );

    const leave = useCallback(
        (href: string, replace = false) => {
            if (navigated.current) return;
            navigated.current = true;
            tracker.current?.checkpoint();
            void navigate(href, { replace });
        },
        [navigate]
    );

    const onEnded = useCallback(() => {
        if (navigated.current) return;
        tracker.current?.complete();
        if (next) leave(buildExternalPlayerUrl(next.id), true);
    }, [next, leave]);

    const episodeLink = (adjacent: ExternalEpisode | undefined) => {
        if (!adjacent) return;
        const href = buildExternalPlayerUrl(adjacent.id);
        return { title: adjacent.title, href, onNavigate: () => leave(href) };
    };

    return (
        <main ref={containerRef} className="relative flex h-screen w-full overflow-hidden bg-black">
            <VideoPlayer
                src={source}
                resumeSeconds={resumeSeconds}
                onReady={onReady}
                onPlaybackError={() => onError(text.playbackError)}
                onUnsupportedLive={() => onError(text.liveError)}
            />
            <PlayerControls
                player={player}
                title={series.title + ' · ' + episode.title}
                containerRef={containerRef}
                isFullscreen={isFullscreen}
                onFullscreenToggle={() => {
                    if (isDesktopApp()) void toggleNativeFullscreen();
                    else if (document.fullscreenElement)
                        void document.exitFullscreen()?.catch(() => {});
                    else void containerRef.current?.requestFullscreen()?.catch(() => {});
                }}
                onBack={() => leave('/external')}
                previousItem={episodeLink(previous)}
                nextItem={episodeLink(next)}
                onEnded={onEnded}
                onStartNext={next ? () => leave(buildExternalPlayerUrl(next.id), true) : undefined}
                extraControls={
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            tracker.current?.checkpoint();
                            onChangeSource();
                        }}
                    >
                        {text.changeSource}
                    </Button>
                }
            />
            {storageError && (
                <p
                    role="alert"
                    className="absolute left-4 top-20 z-30 rounded bg-black/80 p-2 text-white"
                >
                    {text.storageError}
                </p>
            )}
        </main>
    );
}

export default function ExternalPlayerPage() {
    const { episodeId } = useParams();
    const [catalog] = useState(readExternalCatalog);
    const series = catalog.find(({ episodes }) => episodes.some(({ id }) => id === episodeId));
    if (!series) {
        return (
            <main className="mx-auto max-w-2xl space-y-4 px-5 py-10">
                <h1>{text.missingEpisode}</h1>
                <Link className="underline" to="/external">
                    {text.back}
                </Link>
            </main>
        );
    }
    const index = series.episodes.findIndex(({ id }) => id === episodeId);
    return <EpisodePage key={episodeId} series={series} index={index} />;
}

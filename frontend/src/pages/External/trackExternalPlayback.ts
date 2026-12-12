import type { VideoJsPlayer } from '@/pages/Player/VideoPlayer';
import { saveExternalProgress } from '../../utils/externalPlaybackStorage.ts';

const CHECKPOINT_INTERVAL_MS = 5_000;

export function trackExternalPlayback(
    player: VideoJsPlayer,
    episodeId: string,
    onStorageError: () => void
) {
    let lastPosition: number | undefined;
    let lastDuration: number | undefined;
    let lastSavedPosition: number | undefined;
    let lastSavedDuration: number | undefined;
    let started = false;
    let completed = false;
    let failed = false;

    const capture = () => {
        if (!started || completed || failed) return;
        const position = player.currentTime();
        const duration = player.duration();
        if (
            typeof duration === 'number' &&
            Number.isFinite(duration) &&
            duration > 0 &&
            typeof position === 'number' &&
            Number.isFinite(position) &&
            position >= 0
        ) {
            lastPosition = position;
            lastDuration = duration;
        }
    };

    const save = () => {
        if (
            lastPosition === undefined ||
            (!completed && lastPosition === lastSavedPosition && lastDuration === lastSavedDuration)
        )
            return;
        try {
            saveExternalProgress(episodeId, lastPosition, lastDuration, completed);
            lastSavedPosition = lastPosition;
            lastSavedDuration = lastDuration;
        } catch {
            onStorageError();
        }
    };

    const checkpoint = () => {
        if (completed) return;
        capture();
        save();
    };

    const complete = () => {
        if (!started || failed || completed) return;
        capture();
        if (lastDuration === undefined) return;
        lastPosition = lastDuration;
        completed = true;
        save();
    };

    const handlePlaying = () => {
        if (completed) {
            lastSavedPosition = undefined;
            lastSavedDuration = undefined;
        }
        started = true;
        completed = false;
    };
    const handleError = () => {
        failed = true;
        checkpoint();
    };
    const handleVisibilityChange = () => {
        if (document.visibilityState === 'hidden') checkpoint();
    };
    const interval = window.setInterval(checkpoint, CHECKPOINT_INTERVAL_MS);

    player.on('playing', handlePlaying);
    player.on('timeupdate', capture);
    player.on('pause', checkpoint);
    player.on('seeked', checkpoint);
    player.on('error', handleError);
    window.addEventListener('pagehide', checkpoint);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    player.one('dispose', () => {
        window.clearInterval(interval);
        window.removeEventListener('pagehide', checkpoint);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        if (!completed) save();
    });

    return { checkpoint, complete };
}

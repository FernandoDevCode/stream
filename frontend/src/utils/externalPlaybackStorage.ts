export interface ExternalEpisode {
    id: string;
    title: string;
}

export interface ExternalSeries {
    id: string;
    title: string;
    episodes: ExternalEpisode[];
}

export interface ExternalProgress {
    positionSeconds: number;
    durationSeconds?: number;
    updatedAt: number;
    completed: boolean;
}

const CATALOG_KEY = 'pelagica.external.catalog.v1';
const PROGRESS_PREFIX = 'pelagica.external.progress.v1.';
const sessionSources = new Map<string, string>();

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object';
}

function isEpisode(value: unknown): value is ExternalEpisode {
    return isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string';
}

function isSeries(value: unknown): value is ExternalSeries {
    return (
        isRecord(value) &&
        typeof value.id === 'string' &&
        typeof value.title === 'string' &&
        Array.isArray(value.episodes) &&
        value.episodes.every(isEpisode)
    );
}

function read(key: string): unknown {
    try {
        const json = localStorage.getItem(key);
        return json === null ? undefined : JSON.parse(json);
    } catch {
        return undefined;
    }
}

export function readExternalCatalog(): ExternalSeries[] {
    const value = read(CATALOG_KEY);
    return Array.isArray(value) && value.every(isSeries) ? value : [];
}

export function saveExternalCatalog(catalog: ExternalSeries[]): void {
    const metadata = catalog.map(({ id, title, episodes }) => ({
        id,
        title,
        episodes: episodes.map(({ id, title }) => ({ id, title })),
    }));
    localStorage.setItem(CATALOG_KEY, JSON.stringify(metadata));
}

function isNonnegativeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function readExternalProgress(episodeId: string): ExternalProgress | undefined {
    const value = read(PROGRESS_PREFIX + episodeId);
    if (
        !isRecord(value) ||
        !isNonnegativeNumber(value.positionSeconds) ||
        !isNonnegativeNumber(value.updatedAt) ||
        typeof value.completed !== 'boolean'
    )
        return;
    const { positionSeconds, durationSeconds, updatedAt, completed } = value;
    return {
        positionSeconds,
        durationSeconds: isNonnegativeNumber(durationSeconds) ? durationSeconds : undefined,
        updatedAt,
        completed,
    };
}

export function saveExternalProgress(
    episodeId: string,
    positionSeconds: number,
    durationSeconds: number | undefined,
    completed: boolean
): void {
    if (!isNonnegativeNumber(positionSeconds)) return;
    const duration = isNonnegativeNumber(durationSeconds) ? durationSeconds : undefined;
    const progress: ExternalProgress = {
        positionSeconds:
            duration === undefined ? positionSeconds : Math.min(positionSeconds, duration),
        durationSeconds: duration,
        updatedAt: Date.now(),
        completed,
    };
    localStorage.setItem(PROGRESS_PREFIX + episodeId, JSON.stringify(progress));
}

export function getExternalSource(episodeId: string): string | undefined {
    return sessionSources.get(episodeId);
}

export function parseExternalSource(input: string): string {
    const url = new URL(input.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
        throw new Error('Invalid HLS URL');
    }
    return url.href;
}

export function setExternalSource(episodeId: string, input: string): string {
    const url = parseExternalSource(input);
    sessionSources.set(episodeId, url);
    return url;
}

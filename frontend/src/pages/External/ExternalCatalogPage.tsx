import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { formatPlayTime } from '@pelagica/core';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    parseExternalSource,
    readExternalCatalog,
    readExternalProgress,
    saveExternalCatalog,
    setExternalSource,
    type ExternalSeries,
} from '@/utils/externalPlaybackStorage';
import { generateRandomId } from '@/utils/idGenerator';
import { buildExternalPlayerUrl } from '@/utils/playerUrl';
import { externalText as text } from './externalText';

export default function ExternalCatalogPage() {
    const [catalog, setCatalog] = useState(readExternalCatalog);
    const [storageError, setStorageError] = useState(false);

    const updateCatalog = (update: (current: ExternalSeries[]) => ExternalSeries[]) => {
        const next = update(readExternalCatalog());
        try {
            saveExternalCatalog(next);
            setCatalog(next);
            setStorageError(false);
            return true;
        } catch {
            setStorageError(true);
            return false;
        }
    };

    const handleAdd = (event: FormEvent<HTMLFormElement>, seriesId?: string) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const title = String(fields.get('title') ?? '').trim();
        const sourceInput = form.querySelector<HTMLInputElement>('input[name="source"]');
        const source = sourceInput?.value.trim();
        if (source && sourceInput) {
            try {
                parseExternalSource(source);
            } catch {
                sourceInput.setCustomValidity(text.invalidSource);
                sourceInput.reportValidity();
                return;
            }
        }
        if (!title) return;
        const entry = { id: crypto.randomUUID?.() ?? generateRandomId(), title };
        const saved = updateCatalog((current) =>
            seriesId
                ? current.map((series) =>
                      series.id === seriesId
                          ? { ...series, episodes: [...series.episodes, entry] }
                          : series
                  )
                : [...current, { ...entry, episodes: [] }]
        );
        if (saved) {
            if (source) setExternalSource(entry.id, source);
            form.reset();
        }
    };

    const moveEpisode = (seriesId: string, episodeId: string, direction: -1 | 1) => {
        updateCatalog((current) =>
            current.map((series) => {
                if (series.id !== seriesId) return series;
                const index = series.episodes.findIndex(({ id }) => id === episodeId);
                const target = index + direction;
                if (index < 0 || target < 0 || target >= series.episodes.length) return series;
                const episodes = [...series.episodes];
                [episodes[index], episodes[target]] = [episodes[target], episodes[index]];
                return { ...series, episodes };
            })
        );
    };

    return (
        <main className="mx-auto max-w-3xl space-y-6 px-5 py-10">
            <Link className="text-sm text-muted-foreground underline" to="/">
                Pelagica
            </Link>
            <header className="space-y-2">
                <h1 className="text-3xl font-semibold">{text.heading}</h1>
                <p className="text-muted-foreground">{text.description}</p>
            </header>
            <form className="flex items-end gap-2" onSubmit={handleAdd}>
                <label className="min-w-0 flex-1 space-y-1 text-sm">
                    <span>{text.seriesTitle}</span>
                    <Input name="title" required maxLength={200} />
                </label>
                <Button type="submit">{text.addSeries}</Button>
            </form>
            {storageError && <p role="alert">{text.storageError}</p>}
            {catalog.map((series) => (
                <section key={series.id} className="space-y-4 rounded-lg border p-4">
                    <h2 className="text-xl font-semibold">{series.title}</h2>
                    <ol className="space-y-2">
                        {series.episodes.map((episode, index) => {
                            const progress = readExternalProgress(episode.id);
                            return (
                                <li
                                    key={episode.id}
                                    className="flex flex-wrap items-center gap-2 border-b py-2"
                                >
                                    <div className="min-w-32 flex-1">
                                        <span>
                                            {index + 1}. {episode.title}
                                        </span>
                                        {progress && (
                                            <span className="ml-2 text-sm text-muted-foreground">
                                                {progress.completed
                                                    ? text.finished
                                                    : formatPlayTime(progress.positionSeconds)}
                                            </span>
                                        )}
                                    </div>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={index === 0}
                                        onClick={() => moveEpisode(series.id, episode.id, -1)}
                                    >
                                        {text.earlier}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={index === series.episodes.length - 1}
                                        onClick={() => moveEpisode(series.id, episode.id, 1)}
                                    >
                                        {text.later}
                                    </Button>
                                    <Button asChild size="sm">
                                        <Link to={buildExternalPlayerUrl(episode.id)}>
                                            {progress && !progress.completed
                                                ? text.resume
                                                : text.open}
                                        </Link>
                                    </Button>
                                </li>
                            );
                        })}
                    </ol>
                    <form
                        className="flex flex-wrap items-end gap-2"
                        onSubmit={(event) => handleAdd(event, series.id)}
                    >
                        <label className="min-w-0 flex-1 space-y-1 text-sm">
                            <span>{text.episodeTitle}</span>
                            <Input name="title" required maxLength={200} />
                        </label>
                        <label className="min-w-48 flex-1 space-y-1 text-sm">
                            <span>{text.source}</span>
                            <Input
                                name="source"
                                type="url"
                                autoComplete="off"
                                onInput={(event) => event.currentTarget.setCustomValidity('')}
                            />
                        </label>
                        <Button type="submit" variant="outline">
                            {text.addEpisode}
                        </Button>
                    </form>
                </section>
            ))}
        </main>
    );
}

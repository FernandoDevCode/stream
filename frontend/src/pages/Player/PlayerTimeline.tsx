import { useEffect, useMemo, useRef, useState } from 'react';
import type { BaseItemDto, TrickplayInfoDto } from '@jellyfin/sdk/lib/generated-client/models';
import { formatPlayTime, getTrickplayImageUrl } from '@pelagica/core';

interface PlayerTimelineProps {
    item: BaseItemDto;
    currentTime: number;
    duration: number;
    bufferedTime: number;
    mediaSourceId?: string;
    onSeek: (time: number) => void;
}

interface PrimaryTrickplay {
    info: TrickplayInfoDto;
    mediaSourceId: string;
    width: number;
}

function getPrimaryTrickplayInfo(
    trickplay?: BaseItemDto['Trickplay'],
    preferredMediaSourceId?: string
): PrimaryTrickplay | null {
    if (!trickplay) return null;

    const sourceEntries = Object.entries(trickplay);
    const sourceEntry =
        sourceEntries.find(([mediaSourceId]) => mediaSourceId === preferredMediaSourceId) ??
        sourceEntries[0];

    if (!sourceEntry) return null;

    const [mediaSourceId, widths] = sourceEntry;
    if (!widths) return null;

    const widthEntries = Object.entries(widths)
        .map(([widthKey, info]) => ({
            width: Number(widthKey) || info.Width || 0,
            info,
        }))
        .filter((entry) => entry.width > 0)
        .sort((a, b) => a.width - b.width);

    const selected =
        widthEntries.find((entry) => entry.width >= 240) ??
        widthEntries[widthEntries.length - 1];

    if (!selected) return null;

    return {
        info: selected.info,
        mediaSourceId,
        width: selected.width,
    };
}

function getTrickplayTile(time: number, trickplay: TrickplayInfoDto) {
    const interval = trickplay.Interval ?? 1;
    const tileWidth = trickplay.TileWidth ?? 1;
    const tileHeight = trickplay.TileHeight ?? 1;

    const thumbnailIndex = Math.floor((time * 1000) / interval);
    const tilesPerImage = Math.max(1, tileWidth * tileHeight);
    const imageIndex = Math.floor(thumbnailIndex / tilesPerImage);
    const tileIndex = thumbnailIndex % tilesPerImage;

    return {
        imageIndex,
        x: tileIndex % tileWidth,
        y: Math.floor(tileIndex / tileWidth),
        width: trickplay.Width || 320,
        height: trickplay.Height || 180,
    };
}

export default function PlayerTimeline({
    item,
    currentTime,
    duration,
    bufferedTime,
    mediaSourceId,
    onSeek,
}: PlayerTimelineProps) {
    const progressRef = useRef<HTMLDivElement>(null);
    const [hoverTime, setHoverTime] = useState<number | null>(null);
    const [hoverPosition, setHoverPosition] = useState(0);
    const [scrubTime, setScrubTime] = useState<number | null>(null);
    const [isScrubbing, setIsScrubbing] = useState(false);

    const trickplay = useMemo(
        () => getPrimaryTrickplayInfo(item.Trickplay, mediaSourceId),
        [item.Trickplay, mediaSourceId]
    );

    useEffect(() => {
        if (!trickplay || !item.Id) return;

        const image = new Image();
        image.src = getTrickplayImageUrl(
            item.Id,
            trickplay.width,
            0,
            trickplay.mediaSourceId
        );
    }, [item.Id, trickplay]);

    const timeFromPointer = (clientX: number) => {
        if (!progressRef.current || duration <= 0) return 0;

        const rect = progressRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
        const percentage = rect.width > 0 ? x / rect.width : 0;

        return percentage * duration;
    };

    const positionFromPointer = (clientX: number) => {
        if (!progressRef.current) return 0;

        const rect = progressRef.current.getBoundingClientRect();
        return Math.max(0, Math.min(rect.width, clientX - rect.left));
    };

    const updatePreview = (clientX: number) => {
        setHoverTime(timeFromPointer(clientX));
        setHoverPosition(positionFromPointer(clientX));
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (duration <= 0) return;

        event.currentTarget.setPointerCapture(event.pointerId);
        const target = timeFromPointer(event.clientX);
        setIsScrubbing(true);
        setScrubTime(target);
        updatePreview(event.clientX);
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        updatePreview(event.clientX);

        if (isScrubbing) {
            setScrubTime(timeFromPointer(event.clientX));
        }
    };

    const finishScrub = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!isScrubbing) return;

        const target = timeFromPointer(event.clientX);
        setIsScrubbing(false);
        setScrubTime(null);
        onSeek(target);

        try {
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
            // Pointer capture may already be released by the browser.
        }
    };

    const handlePointerLeave = () => {
        if (!isScrubbing) {
            setHoverTime(null);
        }
    };

    const displayTime = scrubTime ?? currentTime;
    const progressPercentage = Math.min(
        100,
        duration > 0 ? (Math.min(displayTime, duration) / duration) * 100 : 0
    );
    const bufferedPercentage = Math.min(
        100,
        duration > 0 ? (bufferedTime / duration) * 100 : 0
    );

    const preview = hoverTime !== null && trickplay
        ? getTrickplayTile(hoverTime, trickplay.info)
        : null;

    const previewWidth = preview?.width || 224;
    const previewScale = Math.min(1, 224 / previewWidth);
    const renderedPreviewWidth = preview ? preview.width * previewScale : 112;
    const barWidth = progressRef.current?.clientWidth || 0;
    const clampedPreviewPosition = Math.max(
        renderedPreviewWidth / 2,
        Math.min(
            hoverPosition,
            Math.max(renderedPreviewWidth / 2, barWidth - renderedPreviewWidth / 2)
        )
    );

    return (
        <div
            ref={progressRef}
            className="group relative mb-4 h-5 w-full cursor-pointer touch-none select-none"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishScrub}
            onPointerCancel={() => {
                setIsScrubbing(false);
                setScrubTime(null);
            }}
            onPointerLeave={handlePointerLeave}
        >
            <div className="pointer-events-none absolute left-0 top-2 h-1 w-full rounded-full bg-white/25 transition-all duration-150 group-hover:top-[7px] group-hover:h-1.5" />

            <div
                className="pointer-events-none absolute left-0 top-2 h-1 rounded-full bg-white/30 transition-all duration-150 group-hover:top-[7px] group-hover:h-1.5"
                style={{ width: `${bufferedPercentage}%` }}
            />

            {hoverTime !== null && (
                <div
                    className="pointer-events-none absolute left-0 top-2 h-1 rounded-full bg-white/20 transition-all duration-150 group-hover:top-[7px] group-hover:h-1.5"
                    style={{ width: `${(hoverTime / duration) * 100}%` }}
                />
            )}

            <div
                className="pointer-events-none absolute left-0 top-2 h-1 rounded-full bg-brand transition-[width,height,top] duration-100 ease-out group-hover:top-[7px] group-hover:h-1.5"
                style={{ width: `${progressPercentage}%` }}
            />

            <div
                className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-white shadow-lg transition-transform duration-150 group-hover:scale-100"
                style={{ left: `${progressPercentage}%` }}
            />

            {hoverTime !== null && (
                <div
                    className="pointer-events-none absolute bottom-7 z-50 flex -translate-x-1/2 flex-col items-center"
                    style={{ left: `${clampedPreviewPosition}px` }}
                >
                    {preview && item.Id && (
                        <div
                            className="overflow-hidden rounded-lg border border-white/15 bg-black shadow-2xl"
                            style={{
                                width: preview.width * previewScale,
                                height: preview.height * previewScale,
                            }}
                        >
                            <div
                                style={{
                                    position: 'relative',
                                    width: preview.width,
                                    height: preview.height,
                                    transform: `scale(${previewScale})`,
                                    transformOrigin: 'top left',
                                }}
                            >
                                <img
                                    src={getTrickplayImageUrl(
                                        item.Id,
                                        trickplay!.width,
                                        preview.imageIndex,
                                        trickplay!.mediaSourceId
                                    )}
                                    style={{
                                        position: 'absolute',
                                        left: -preview.x * preview.width,
                                        top: -preview.y * preview.height,
                                        maxWidth: 'none',
                                    }}
                                    draggable={false}
                                />
                            </div>
                        </div>
                    )}

                    <div className="mt-1.5 rounded-md bg-black/90 px-2.5 py-1 text-xs font-medium tabular-nums text-white shadow-lg">
                        {formatPlayTime(hoverTime)}
                    </div>
                </div>
            )}
        </div>
    );
}

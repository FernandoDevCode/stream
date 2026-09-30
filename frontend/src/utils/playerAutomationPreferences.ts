export interface SeriesPlayerAutomationPreferences {
    autoSkipIntro: boolean;
    autoNextOnOutro: boolean;
}

const STORAGE_KEY = 'stream:series-player-automation:v1';

export const DEFAULT_SERIES_PLAYER_AUTOMATION: SeriesPlayerAutomationPreferences = {
    autoSkipIntro: true,
    autoNextOnOutro: true,
};

type StoredPreferences = Record<string, SeriesPlayerAutomationPreferences>;

function readStoredPreferences(): StoredPreferences {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as StoredPreferences;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export function getSeriesPlayerAutomationPreferences(
    seriesId: string | null | undefined
): SeriesPlayerAutomationPreferences {
    if (!seriesId) return DEFAULT_SERIES_PLAYER_AUTOMATION;

    const stored = readStoredPreferences()[seriesId];
    return {
        autoSkipIntro: stored?.autoSkipIntro ?? DEFAULT_SERIES_PLAYER_AUTOMATION.autoSkipIntro,
        autoNextOnOutro:
            stored?.autoNextOnOutro ?? DEFAULT_SERIES_PLAYER_AUTOMATION.autoNextOnOutro,
    };
}

export function setSeriesPlayerAutomationPreferences(
    seriesId: string | null | undefined,
    preferences: SeriesPlayerAutomationPreferences
) {
    if (!seriesId) return;

    const stored = readStoredPreferences();
    stored[seriesId] = preferences;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}

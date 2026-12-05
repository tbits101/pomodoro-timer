/**
 * Layer 1: Unified Timer Engine
 * Pure timestamp-based state, countdown/count-up calculations,
 * start/expected-end/routine-finish math, session timeline generation,
 * and localStorage persistence.
 */
(function (global) {
    'use strict';

    const DEFAULT_CATEGORY_VISUALISATIONS = {
        focus: 'circular',
        health: 'hourglass',
        sport: 'segments',
        kitchen: 'digital',
        utility: 'circular',
        family: 'horizontal'
    };

    const VALID_VISUALISATIONS = new Set([
        'circular', 'horizontal', 'digital', 'segments',
        'analog', 'vertical', 'hourglass', 'pie'
    ]);

    const DEFAULT_DISPLAY_PREFS = {
        // null means: fall back to the recommended visualisation for each category
        globalVisualisation: null,
        useDynamicVisualisation: false,
        // Only stores explicit per-category overrides
        categoryVisualisations: {},
        progressDirection: 'remaining', // 'remaining' | 'elapsed'
        size: 'normal', // 'compact' | 'normal' | 'large'
        animation: 'smooth', // 'smooth' | 'stepped' | 'none'
        appearance: 'transparent', // 'transparent' | 'solid' | 'category'
        segmentCount: 12,
        timeFormat: 'auto', // 'auto' | '24h' | '12h'
        info: {
            remaining: true,
            elapsed: false,
            startTime: true,
            endTime: true,
            totalDuration: false,
            routineFinish: true
        }
    };

    const DEFAULT_AUDIO_PREFS = {
        enabled: true,
        volume: 0.7,
        startSound: false,
        pauseSound: false,
        completionSound: true
    };

    function cloneDisplayPrefs(prefs) {
        return {
            ...DEFAULT_DISPLAY_PREFS,
            ...(prefs || {}),
            categoryVisualisations: {
                ...((prefs && prefs.categoryVisualisations) || {})
            },
            info: {
                ...DEFAULT_DISPLAY_PREFS.info,
                ...((prefs && prefs.info) || {})
            }
        };
    }

    function resolveVisualisation(displayPrefs, category, mode) {
        if (!displayPrefs) return DEFAULT_CATEGORY_VISUALISATIONS[category] || 'circular';
        if (displayPrefs.useDynamicVisualisation) {
            if (mode === 'stopwatch' || mode === 'flowtime') return 'digital';
            return DEFAULT_CATEGORY_VISUALISATIONS[category] || 'circular';
        }
        const catPref = displayPrefs.categoryVisualisations?.[category];
        if (catPref && VALID_VISUALISATIONS.has(catPref)) {
            return catPref;
        }
        if (displayPrefs.globalVisualisation && VALID_VISUALISATIONS.has(displayPrefs.globalVisualisation)) {
            return displayPrefs.globalVisualisation;
        }
        return DEFAULT_CATEGORY_VISUALISATIONS[category] || 'circular';
    }

    function formatClockTime(timestamp, timeFormat = 'auto', nowMs = Date.now()) {
        if (!timestamp || !Number.isFinite(timestamp)) return '--:--';
        const target = new Date(timestamp);
        const now = new Date(nowMs);

        const options = { hour: '2-digit', minute: '2-digit' };
        if (timeFormat === '12h') {
            options.hour12 = true;
        } else if (timeFormat === '24h') {
            options.hour12 = false;
        }

        const timeStr = target.toLocaleTimeString([], options);

        // Check if target falls on a different local calendar day (overnight / multi-day)
        const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
        const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const diffDays = Math.round((targetDay - todayDay) / (24 * 60 * 60 * 1000));

        if (diffDays === 0) return timeStr;
        if (diffDays === 1) return `Tomorrow ${timeStr}`;
        if (diffDays === -1) return `Yesterday ${timeStr}`;

        const dateStr = target.toLocaleDateString([], { month: 'short', day: 'numeric' });
        return `${dateStr}, ${timeStr}`;
    }

    /**
     * Compute a normalized view model for any presentation or info bar.
     */
    function buildTimerViewModel(ctx) {
        const {
            category,
            mode,
            status, // 'ready' | 'running' | 'paused' | 'completed'
            timeLeft,
            currentSessionDuration,
            elapsedFlowtime,
            startedAt,
            expectedEndTime,
            isOvertime,
            isIntervalRest,
            currentCycle,
            totalIntervalCycles,
            intervalWorkTime,
            intervalRestTime,
            focusCount,
            longBreakInterval,
            modes,
            deadlineTarget,
            turnsNames,
            currentTurnIndex,
            cookingName,
            taskTitle,
            now = Date.now()
        } = ctx;

        const isCountUp = mode === 'flowtime' || mode === 'stopwatch' || (mode === 'turns' && isOvertime);
        const totalSeconds = Math.max(0, currentSessionDuration || 0);
        const remainingSeconds = isCountUp ? 0 : Math.max(0, timeLeft || 0);
        const elapsedSeconds = mode === 'flowtime'
            ? Math.max(0, elapsedFlowtime || 0)
            : (isCountUp
                ? Math.max(0, timeLeft || 0)
                : Math.max(0, totalSeconds - remainingSeconds));

        let progressRemaining = 100;
        let progressElapsed = 0;

        if (mode === 'flowtime' || mode === 'stopwatch') {
            // Subtle cyclical 60s visual sweep for open-ended count-up timers
            progressElapsed = ((elapsedSeconds % 60) / 60) * 100;
            progressRemaining = 100 - progressElapsed;
        } else if (mode === 'turns' && isOvertime) {
            progressElapsed = 100;
            progressRemaining = 0;
        } else if (totalSeconds > 0) {
            progressRemaining = Math.max(0, Math.min(100, (remainingSeconds / totalSeconds) * 100));
            progressElapsed = Math.max(0, Math.min(100, 100 - progressRemaining));
        }

        // Effective Start & Expected End timestamps
        let effectiveStartAt = startedAt || null;
        let effectiveEndAt = null;
        let isProvisionalEnd = false;

        if (mode === 'deadline') {
            effectiveEndAt = deadlineTarget && deadlineTarget > now ? deadlineTarget : null;
        } else if (mode === 'stopwatch' || mode === 'flowtime') {
            effectiveEndAt = null; // Open-ended
        } else if (mode === 'turns' && isOvertime) {
            effectiveEndAt = null;
        } else if (status === 'running' && expectedEndTime) {
            effectiveEndAt = expectedEndTime;
        } else if (status === 'paused' || status === 'ready') {
            if (remainingSeconds > 0) {
                effectiveEndAt = now + (remainingSeconds * 1000);
                isProvisionalEnd = true;
            }
        }

        // Complete Routine Finish Calculation for sequential activities
        let routineEndAt = null;
        let timeline = null;

        if (category === 'focus' && (mode === 'focus' || mode === 'short' || mode === 'long')) {
            timeline = buildFocusTimeline({
                mode,
                status,
                focusCount,
                longBreakInterval,
                modes,
                remainingSeconds
            });
            if (effectiveEndAt && timeline.remainingRoutineAfterCurrentSeconds > 0) {
                routineEndAt = effectiveEndAt + (timeline.remainingRoutineAfterCurrentSeconds * 1000);
            } else if (effectiveEndAt) {
                routineEndAt = effectiveEndAt;
            }
        } else if (mode === 'interval') {
            timeline = buildIntervalTimeline({
                currentCycle,
                totalIntervalCycles,
                intervalWorkTime,
                intervalRestTime,
                isIntervalRest,
                status,
                remainingSeconds
            });
            if (effectiveEndAt) {
                routineEndAt = effectiveEndAt + (timeline.remainingRoutineAfterCurrentSeconds * 1000);
            }
        }

        // Next scheduled label
        let nextActivityLabel = '';
        if (timeline && timeline.nextLabel) {
            nextActivityLabel = timeline.nextLabel;
        } else if (mode === 'turns' && Array.isArray(turnsNames) && turnsNames.length > 1) {
            const nextIdx = (currentTurnIndex + 1) % turnsNames.length;
            nextActivityLabel = `Next: ${turnsNames[nextIdx]}`;
        }

        // Contextual activity label
        let activityLabel = taskTitle || '';
        if (mode === 'turns' && Array.isArray(turnsNames) && turnsNames.length > 0) {
            activityLabel = turnsNames[currentTurnIndex] || '';
        } else if (mode === 'cooking') {
            activityLabel = cookingName || 'Cooking Timer';
        }

        return {
            category,
            mode,
            status,
            isCountUp,
            isOvertime: Boolean(isOvertime),
            isWorkPhase: mode === 'interval' ? !isIntervalRest : (mode === 'focus' || mode === 'flowtime'),
            isRestPhase: mode === 'interval' ? Boolean(isIntervalRest) : (mode === 'short' || mode === 'long'),
            remainingSeconds,
            elapsedSeconds,
            totalSeconds,
            progressRemaining,
            progressElapsed,
            startedAt: effectiveStartAt,
            expectedEndTime: effectiveEndAt,
            isProvisionalEnd,
            routineEndTime: routineEndAt,
            timeline,
            nextActivityLabel,
            activityLabel
        };
    }

    function buildFocusTimeline({ mode, status, focusCount, longBreakInterval, modes, remainingSeconds }) {
        const safeInterval = Math.max(1, longBreakInterval || 4);
        const focusMins = modes?.focus || 25;
        const shortMins = modes?.short || 5;
        const longMins = modes?.long || 15;

        // Build full set: [Focus #1, Short, Focus #2, Short, ..., Focus #N, Long]
        const items = [];
        for (let i = 0; i < safeInterval; i++) {
            items.push({
                label: `Focus ${i + 1}`,
                type: 'work',
                durationMins: focusMins,
                durationSeconds: focusMins * 60
            });
            const isLast = i === safeInterval - 1;
            items.push({
                label: isLast ? 'Long Break' : 'Short Break',
                type: 'rest',
                durationMins: isLast ? longMins : shortMins,
                durationSeconds: (isLast ? longMins : shortMins) * 60
            });
        }

        const completedCycles = Math.min(
            safeInterval,
            Math.max(0, focusCount % safeInterval)
        );
        let activeIndex = Math.min(items.length - 1, completedCycles * 2);
        if (mode === 'short') {
            // A short break follows the focus session that was just completed
            activeIndex = Math.max(0, Math.min(items.length - 1, completedCycles * 2 - 1));
        } else if (mode === 'long') {
            activeIndex = items.length - 1;
        }

        let remainingAfterCurrent = 0;
        const mapped = items.map((item, idx) => {
            let state = 'upcoming';
            if (idx < activeIndex) state = 'completed';
            else if (idx === activeIndex) state = status === 'completed' ? 'completed' : 'current';
            else remainingAfterCurrent += item.durationSeconds;

            return { ...item, state };
        });

        const nextItem = mapped[activeIndex + 1] || null;
        return {
            items: mapped,
            activeIndex,
            nextLabel: nextItem ? `Next: ${nextItem.label} (${nextItem.durationMins}m)` : 'Set Complete',
            remainingRoutineAfterCurrentSeconds: remainingAfterCurrent
        };
    }

    function buildIntervalTimeline({
        currentCycle,
        totalIntervalCycles,
        intervalWorkTime,
        intervalRestTime,
        isIntervalRest,
        status
    }) {
        const total = Math.max(1, totalIntervalCycles || 8);
        const safeCycle = Math.min(total, Math.max(1, currentCycle || 1));

        // Keep compact visual nodes (up to 16 round markers or cycle steps)
        const items = [];
        for (let c = 1; c <= total; c++) {
            let state = 'upcoming';
            if (c < safeCycle) state = 'completed';
            else if (c === safeCycle) state = status === 'completed' ? 'completed' : 'current';
            items.push({
                label: `R${c}`,
                type: c === safeCycle && isIntervalRest ? 'rest' : 'work',
                durationMins: null,
                durationSeconds: intervalWorkTime + intervalRestTime,
                state
            });
        }

        const remainingFullCycles = Math.max(0, total - safeCycle);
        const currentPhaseFollowupRest = isIntervalRest ? 0 : intervalRestTime;
        const remainingAfterCurrent = currentPhaseFollowupRest + (remainingFullCycles * (intervalWorkTime + intervalRestTime));

        let nextLabel = '';
        if (!isIntervalRest) {
            nextLabel = `Next: Rest (${intervalRestTime}s)`;
        } else if (safeCycle < total) {
            nextLabel = `Next: Round ${safeCycle + 1} (${intervalWorkTime}s)`;
        } else {
            nextLabel = 'Final Rest';
        }

        return {
            items,
            activeIndex: safeCycle - 1,
            nextLabel,
            remainingRoutineAfterCurrentSeconds: remainingAfterCurrent
        };
    }

    global.TimerEngine = {
        DEFAULT_CATEGORY_VISUALISATIONS,
        VALID_VISUALISATIONS,
        DEFAULT_DISPLAY_PREFS,
        DEFAULT_AUDIO_PREFS,
        cloneDisplayPrefs,
        resolveVisualisation,
        formatClockTime,
        buildTimerViewModel
    };
})(window);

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
            intervalPhase,
            currentCycle,
            totalIntervalCycles,
            currentSet,
            intervalSets,
            intervalSetPause,
            intervalWorkTime,
            intervalRestTime,
            intervalExercises,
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
        } else if (mode === 'interval' || mode === 'sets') {
            timeline = buildIntervalTimeline({
                currentCycle,
                totalIntervalCycles,
                currentSet,
                intervalSets,
                intervalSetPause,
                intervalWorkTime,
                intervalRestTime,
                intervalPhase,
                intervalExercises,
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
        const isIntervalLike = mode === 'interval' || mode === 'sets';
        const effectivePhase = isIntervalLike
            ? (intervalPhase || (isIntervalRest ? 'rest' : 'work'))
            : null;
        let activityLabel = taskTitle || '';
        if (mode === 'turns' && Array.isArray(turnsNames) && turnsNames.length > 0) {
            activityLabel = turnsNames[currentTurnIndex] || '';
        } else if (mode === 'cooking') {
            activityLabel = cookingName || 'Cooking Timer';
        } else if (isIntervalLike && effectivePhase === 'work' && Array.isArray(intervalExercises) && intervalExercises.length > 0) {
            const idx = (Math.max(1, currentCycle || 1) - 1) % intervalExercises.length;
            activityLabel = intervalExercises[idx] || '';
        }

        return {
            category,
            mode,
            status,
            isCountUp,
            isOvertime: Boolean(isOvertime),
            isWorkPhase: isIntervalLike ? effectivePhase === 'work' : (mode === 'focus' || mode === 'flowtime'),
            isRestPhase: isIntervalLike ? effectivePhase !== 'work' : (mode === 'short' || mode === 'long'),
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

    function getIntervalTotalDuration({ work, rest, cycles, sets = 1, setPause = 0 }) {
        const safeWork = Math.max(1, Number(work) || 0);
        const safeRest = Math.max(0, Number(rest) || 0);
        const safeCycles = Math.max(1, Number(cycles) || 1);
        const safeSets = Math.max(1, Number(sets) || 1);
        const safePause = Math.max(0, Number(setPause) || 0);
        const singleSet = (safeCycles * safeWork) + (Math.max(0, safeCycles - 1) * safeRest);
        return (safeSets * singleSet) + (Math.max(0, safeSets - 1) * safePause);
    }

    function buildIntervalTimeline({
        currentCycle,
        totalIntervalCycles,
        currentSet,
        intervalSets,
        intervalSetPause,
        intervalWorkTime,
        intervalRestTime,
        intervalPhase,
        intervalExercises,
        isIntervalRest,
        status
    }) {
        const totalCycles = Math.max(1, totalIntervalCycles || 8);
        const totalSets = Math.max(1, intervalSets || 1);
        const safeCycle = Math.min(totalCycles, Math.max(1, currentCycle || 1));
        const safeSet = Math.min(totalSets, Math.max(1, currentSet || 1));
        const work = Math.max(1, Number(intervalWorkTime) || 40);
        const rest = Math.max(0, Number(intervalRestTime) || 0);
        const setPause = Math.max(0, Number(intervalSetPause) || 0);
        const phase = intervalPhase || (isIntervalRest ? 'rest' : 'work');
        const exercises = Array.isArray(intervalExercises) ? intervalExercises : [];

        const getExName = (cycleNum) => {
            if (exercises.length === 0) return null;
            return exercises[(cycleNum - 1) % exercises.length] || null;
        };

        const items = [];
        let activeIndex = 0;

        for (let s = 1; s <= totalSets; s++) {
            for (let c = 1; c <= totalCycles; c++) {
                const exName = getExName(c);
                const prefix = totalSets > 1 ? `S${s}·` : '';
                const label = exName ? (totalSets > 1 ? `S${s} ${exName}` : exName) : `${prefix}R${c}`;
                const isCurrentSlot = s === safeSet && c === safeCycle && phase !== 'set_pause';
                let state = 'upcoming';
                if (s < safeSet || (s === safeSet && c < safeCycle)) {
                    state = 'completed';
                } else if (isCurrentSlot) {
                    state = status === 'completed' ? 'completed' : 'current';
                    activeIndex = items.length;
                }
                items.push({
                    label,
                    type: isCurrentSlot && phase === 'rest' ? 'rest' : 'work',
                    durationMins: null,
                    durationSeconds: work + (c < totalCycles ? rest : 0),
                    state
                });
            }
            if (s < totalSets && setPause > 0) {
                const isCurrentPause = s === safeSet && phase === 'set_pause';
                let state = 'upcoming';
                if (s < safeSet) state = 'completed';
                else if (isCurrentPause) {
                    state = status === 'completed' ? 'completed' : 'current';
                    activeIndex = items.length;
                }
                items.push({
                    label: `Pause ${setPause}s`,
                    type: 'rest',
                    durationMins: null,
                    durationSeconds: setPause,
                    state
                });
            }
        }

        // Exact remaining time after the currently running phase completes (no trailing rest after final work)
        const remainingCyclesInCurrentSet = Math.max(0, totalCycles - safeCycle);
        const remainingSetsAfterCurrent = Math.max(0, totalSets - safeSet);
        const singleSetDuration = (totalCycles * work) + (Math.max(0, totalCycles - 1) * rest);

        let remainingAfterCurrent = 0;
        if (phase === 'work') {
            if (safeCycle < totalCycles) {
                remainingAfterCurrent += rest; // rest right after this work
                remainingAfterCurrent += Math.max(0, remainingCyclesInCurrentSet - 1) * (rest + work) + work;
            }
            if (remainingSetsAfterCurrent > 0) {
                remainingAfterCurrent += setPause;
                remainingAfterCurrent += remainingSetsAfterCurrent * singleSetDuration;
                remainingAfterCurrent += Math.max(0, remainingSetsAfterCurrent - 1) * setPause;
            }
        } else if (phase === 'rest') {
            remainingAfterCurrent += remainingCyclesInCurrentSet * work;
            remainingAfterCurrent += Math.max(0, remainingCyclesInCurrentSet - 1) * rest;
            if (remainingSetsAfterCurrent > 0) {
                remainingAfterCurrent += setPause;
                remainingAfterCurrent += remainingSetsAfterCurrent * singleSetDuration;
                remainingAfterCurrent += Math.max(0, remainingSetsAfterCurrent - 1) * setPause;
            }
        } else if (phase === 'set_pause') {
            remainingAfterCurrent += remainingSetsAfterCurrent * singleSetDuration;
            remainingAfterCurrent += Math.max(0, remainingSetsAfterCurrent - 1) * setPause;
        }

        let nextLabel = '';
        if (phase === 'work') {
            if (safeCycle < totalCycles) {
                if (rest > 0) {
                    const nextEx = getExName(safeCycle + 1);
                    nextLabel = nextEx ? `Next: Rest · then ${nextEx}` : `Next: Rest (${rest}s)`;
                } else {
                    const nextEx = getExName(safeCycle + 1);
                    nextLabel = nextEx ? `Next: ${nextEx} (${work}s)` : `Next: Round ${safeCycle + 1} (${work}s)`;
                }
            } else if (safeSet < totalSets) {
                if (setPause > 0) {
                    nextLabel = `Next: Set Pause (${setPause}s)`;
                } else {
                    const nextEx = getExName(1);
                    nextLabel = nextEx ? `Next: Set ${safeSet + 1} · ${nextEx}` : `Next: Set ${safeSet + 1}`;
                }
            } else {
                nextLabel = 'Final Round';
            }
        } else if (phase === 'rest') {
            if (safeCycle < totalCycles) {
                const nextEx = getExName(safeCycle + 1);
                nextLabel = nextEx ? `Next: ${nextEx} (${work}s)` : `Next: Round ${safeCycle + 1} (${work}s)`;
            } else if (safeSet < totalSets) {
                nextLabel = setPause > 0 ? `Next: Set Pause (${setPause}s)` : `Next: Set ${safeSet + 1}`;
            } else {
                nextLabel = 'Final Rest';
            }
        } else if (phase === 'set_pause') {
            const nextEx = getExName(1);
            nextLabel = nextEx ? `Next: Set ${safeSet + 1} · ${nextEx}` : `Next: Set ${safeSet + 1} (${work}s)`;
        }

        return {
            items,
            activeIndex,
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
        getIntervalTotalDuration,
        buildTimerViewModel
    };
})(window);

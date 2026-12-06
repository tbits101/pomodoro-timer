/**
 * Layer 1: Reusable Routines Engine
 * Pure routine data model, extensible step-type registry, validation,
 * duration estimation, built-in example templates, and execution math.
 */
(function (global) {
    'use strict';

    const ROUTINE_SCHEMA_VERSION = 1;

    const VALID_CATEGORIES = ['focus', 'health', 'sport', 'kitchen', 'utility', 'family'];

    const CATEGORY_LABELS = {
        focus: 'Focus',
        health: 'Health',
        sport: 'Sport',
        kitchen: 'Kitchen',
        utility: 'Utility',
        family: 'Family'
    };

    const ROUTINE_ICONS = ['⏱️', '🌅', '🎯', '💪', '🍳', '🌙', '🧘', '📚', '🏃', '💧', '🧹', '🎨', '🧠', '🫖'];

    const BREATH_PRESET_DURATIONS = {
        micro: 60,
        standard: 180,
        deep: 300,
        box: 120,
        relax: 120,
        custom: 300
    };

    const STEP_TYPES = {
        countdown: {
            id: 'countdown',
            label: 'Countdown',
            group: 'basic',
            defaultName: 'Countdown',
            defaultCategory: 'utility',
            timerMode: 'countdown',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 5 * 60,
            defaultTransition: 'inherit',
            description: 'Fixed-duration countdown timer for any task.'
        },
        break: {
            id: 'break',
            label: 'Break / Recovery',
            group: 'basic',
            defaultName: 'Break',
            defaultCategory: 'focus',
            timerMode: 'short',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 5 * 60,
            defaultTransition: 'inherit',
            description: 'Dedicated rest or recovery period.'
        },
        stopwatch: {
            id: 'stopwatch',
            label: 'Stopwatch (Elapsed)',
            group: 'basic',
            defaultName: 'Open Activity',
            defaultCategory: 'sport',
            timerMode: 'stopwatch',
            timed: true,
            openEnded: true,
            defaultDurationSeconds: 0,
            defaultTransition: 'confirm',
            description: 'Counts elapsed time until you tap Finish Step.'
        },
        manual: {
            id: 'manual',
            label: 'Manual Activity',
            group: 'basic',
            defaultName: 'Manual Check',
            defaultCategory: 'utility',
            timerMode: null,
            timed: false,
            openEnded: true,
            defaultDurationSeconds: 0,
            defaultTransition: 'confirm',
            description: 'No timer needed; confirm when completed.'
        },
        focus: {
            id: 'focus',
            label: 'Pomodoro Focus',
            group: 'specialised',
            defaultName: 'Focus Session',
            defaultCategory: 'focus',
            timerMode: 'focus',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 25 * 60,
            defaultTransition: 'inherit',
            description: 'Deep work block powered by the Focus timer.'
        },
        short: {
            id: 'short',
            label: 'Short Break',
            group: 'specialised',
            defaultName: 'Short Break',
            defaultCategory: 'focus',
            timerMode: 'short',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 5 * 60,
            defaultTransition: 'inherit',
            description: 'Short Pomodoro recovery break.'
        },
        long: {
            id: 'long',
            label: 'Long Break',
            group: 'specialised',
            defaultName: 'Long Break',
            defaultCategory: 'focus',
            timerMode: 'long',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 15 * 60,
            defaultTransition: 'inherit',
            description: 'Extended rest period between deep work sets.'
        },
        breath: {
            id: 'breath',
            label: 'Breathing Exercise',
            group: 'specialised',
            defaultName: 'Breathing',
            defaultCategory: 'health',
            timerMode: 'breath',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 60,
            defaultTransition: 'inherit',
            description: 'Guided inhale, hold and exhale breathing session.'
        },
        grounding: {
            id: 'grounding',
            label: '5-4-3-2-1 Grounding',
            group: 'specialised',
            defaultName: 'Grounding',
            defaultCategory: 'health',
            timerMode: 'grounding',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 5 * 60,
            defaultTransition: 'inherit',
            description: 'Sensory grounding guide across 5 mindfulness prompts.'
        },
        microbreak: {
            id: 'microbreak',
            label: 'Micro-Break',
            group: 'specialised',
            defaultName: 'Micro-Break',
            defaultCategory: 'health',
            timerMode: 'microbreak',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 60,
            defaultTransition: 'inherit',
            description: 'Quick 1-minute posture and eye recovery break.'
        },
        interval: {
            id: 'interval',
            label: 'Interval Training',
            group: 'specialised',
            defaultName: 'Intervals',
            defaultCategory: 'sport',
            timerMode: 'interval',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 4 * (40 + 20),
            defaultTransition: 'inherit',
            description: 'Alternating work and rest rounds.'
        },
        cooking: {
            id: 'cooking',
            label: 'Cooking Timer',
            group: 'specialised',
            defaultName: 'Cooking',
            defaultCategory: 'kitchen',
            timerMode: 'cooking',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 10 * 60,
            defaultTransition: 'inherit',
            description: 'Kitchen cook timer with optional dish name.'
        },
        turns: {
            id: 'turns',
            label: 'Sharing Turns',
            group: 'specialised',
            defaultName: 'Turn Session',
            defaultCategory: 'family',
            timerMode: 'turns',
            timed: true,
            openEnded: false,
            defaultDurationSeconds: 10 * 60,
            defaultTransition: 'inherit',
            description: 'Timed turn-taking session for shared activities.'
        }
    };

    const STEP_TYPE_LIST = Object.values(STEP_TYPES);

    const DEFAULT_ROUTINE_SETTINGS = {
        autoAdvance: true,
        playStepSound: true,
        showStepNotification: true,
        transitionCountdown: 0,
        allowSkip: true,
        allowRestart: true
    };

    function generateId(prefix = 'rt') {
        return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    }

    function getStepTypeMeta(type) {
        return STEP_TYPES[type] || STEP_TYPES.countdown;
    }

    function computeIntervalDurationSeconds(config = {}) {
        const work = Math.max(0, parseInt(config.intervalWorkTime, 10) || 40);
        const rest = Math.max(0, parseInt(config.intervalRestTime, 10) ?? 20);
        const cycles = Math.max(1, parseInt(config.totalIntervalCycles, 10) || 4);
        return (work + rest) * cycles;
    }

    function getDefaultStepConfig(type = 'countdown', categoryOverride = null) {
        const meta = getStepTypeMeta(type);
        const config = {};
        if (meta.id === 'breath') {
            config.breathSession = 'micro';
        } else if (meta.id === 'interval') {
            config.intervalWorkTime = 40;
            config.intervalRestTime = 20;
            config.totalIntervalCycles = 4;
        } else if (meta.id === 'cooking') {
            config.cookingName = '';
        }

        const durationSeconds = meta.id === 'interval'
            ? computeIntervalDurationSeconds(config)
            : meta.defaultDurationSeconds;

        return {
            id: generateId('step'),
            name: meta.defaultName,
            description: '',
            category: VALID_CATEGORIES.includes(categoryOverride) ? categoryOverride : meta.defaultCategory,
            type: meta.id,
            durationSeconds,
            preparationInstructions: '',
            completionInstructions: '',
            sound: true,
            notification: true,
            transitionBehaviour: meta.defaultTransition,
            skippable: true,
            repeatable: false,
            config
        };
    }

    function normalizeStep(raw = {}, index = 0) {
        const rawType = typeof raw.type === 'string' && STEP_TYPES[raw.type] ? raw.type : 'countdown';
        const meta = getStepTypeMeta(rawType);
        const rawConfig = raw.config && typeof raw.config === 'object' ? { ...raw.config } : {};

        if (rawType === 'breath' && !rawConfig.breathSession) {
            rawConfig.breathSession = 'micro';
        }
        if (rawType === 'interval') {
            rawConfig.intervalWorkTime = Math.max(5, parseInt(rawConfig.intervalWorkTime, 10) || 40);
            const parsedRest = parseInt(rawConfig.intervalRestTime, 10);
            rawConfig.intervalRestTime = Number.isFinite(parsedRest) && parsedRest >= 0 ? parsedRest : 20;
            rawConfig.totalIntervalCycles = Math.max(1, parseInt(rawConfig.totalIntervalCycles, 10) || 4);
        }
        if (rawType === 'cooking') {
            rawConfig.cookingName = String(rawConfig.cookingName || '').trim().slice(0, 60);
        }

        let durationSeconds = 0;
        if (!meta.timed || meta.openEnded) {
            durationSeconds = 0;
        } else if (rawType === 'interval') {
            durationSeconds = computeIntervalDurationSeconds(rawConfig);
        } else if (raw.durationSeconds !== undefined && raw.durationSeconds !== null && raw.durationSeconds !== '') {
            durationSeconds = Math.max(0, parseInt(raw.durationSeconds, 10) || 0);
        } else {
            durationSeconds = meta.defaultDurationSeconds;
        }

        const category = VALID_CATEGORIES.includes(raw.category) ? raw.category : meta.defaultCategory;
        const transitionBehaviour = ['inherit', 'auto', 'confirm'].includes(raw.transitionBehaviour)
            ? raw.transitionBehaviour
            : meta.defaultTransition;

        return {
            id: raw.id || generateId('step'),
            name: String(raw.name !== undefined ? raw.name : (meta.defaultName || `Step ${index + 1}`)).trim().slice(0, 60),
            description: String(raw.description || '').trim().slice(0, 200),
            category,
            type: rawType,
            durationSeconds,
            preparationInstructions: String(raw.preparationInstructions || '').trim().slice(0, 300),
            completionInstructions: String(raw.completionInstructions || '').trim().slice(0, 300),
            sound: raw.sound !== false,
            notification: raw.notification !== false,
            transitionBehaviour,
            skippable: raw.skippable !== false,
            repeatable: Boolean(raw.repeatable),
            config: rawConfig
        };
    }

    function computeRoutineDurationSummary(routineOrSteps) {
        const steps = Array.isArray(routineOrSteps)
            ? routineOrSteps
            : (Array.isArray(routineOrSteps?.steps) ? routineOrSteps.steps : []);

        let totalSeconds = 0;
        let hasStopwatch = false;
        let hasManual = false;

        steps.forEach(step => {
            const meta = getStepTypeMeta(step?.type);
            if (step?.type === 'stopwatch') {
                hasStopwatch = true;
            } else if (step?.type === 'manual' || !meta.timed) {
                hasManual = true;
            } else if (step?.type === 'interval') {
                totalSeconds += computeIntervalDurationSeconds(step.config);
            } else {
                totalSeconds += Math.max(0, parseInt(step?.durationSeconds, 10) || 0);
            }
        });

        const hasVariableDuration = hasStopwatch || hasManual;
        return {
            totalSeconds,
            hasVariableDuration,
            hasStopwatch,
            hasManual,
            formattedShort: formatEstimatedDuration(totalSeconds, hasVariableDuration)
        };
    }

    function formatDurationHuman(totalSeconds) {
        const safe = Math.max(0, Math.round(totalSeconds || 0));
        if (safe === 0) return '0s';
        const hours = Math.floor(safe / 3600);
        const mins = Math.floor((safe % 3600) / 60);
        const secs = safe % 60;
        const parts = [];
        if (hours > 0) parts.push(`${hours}h`);
        if (mins > 0) parts.push(`${mins}m`);
        if (secs > 0 && hours === 0) parts.push(`${secs}s`);
        return parts.join(' ') || '0s';
    }

    function formatEstimatedDuration(totalSeconds, hasVariableDuration) {
        if (totalSeconds <= 0 && hasVariableDuration) {
            return 'Variable duration';
        }
        const base = formatDurationHuman(totalSeconds);
        return hasVariableDuration ? `Est. ~${base}+` : base;
    }

    function createRoutine(options = {}) {
        const now = Date.now();
        const steps = Array.isArray(options.steps)
            ? options.steps.map((step, i) => normalizeStep(step, i))
            : [];
        const summary = computeRoutineDurationSummary(steps);

        const rawSettings = options.settings && typeof options.settings === 'object' ? options.settings : {};
        const autoAdvanceMode = ['inherit', 'auto', 'confirm'].includes(rawSettings.autoAdvance)
            ? rawSettings.autoAdvance
            : 'inherit';
        const transitionCountdown = rawSettings.transitionCountdown !== undefined && rawSettings.transitionCountdown !== null && rawSettings.transitionCountdown !== ''
            ? Math.max(0, Math.min(30, parseInt(rawSettings.transitionCountdown, 10) || 0))
            : null;

        const tags = Array.isArray(options.tags)
            ? options.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 8)
            : typeof options.tags === 'string'
                ? options.tags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 8)
                : [];

        return {
            schemaVersion: ROUTINE_SCHEMA_VERSION,
            id: options.id || generateId('routine'),
            name: String(options.name !== undefined ? options.name : 'New Routine').trim().slice(0, 80),
            description: String(options.description || '').trim().slice(0, 300),
            icon: String(options.icon || '⏱️').trim().slice(0, 8) || '⏱️',
            category: VALID_CATEGORIES.includes(options.category) ? options.category : 'focus',
            steps,
            createdAt: Number(options.createdAt) || now,
            updatedAt: Number(options.updatedAt) || now,
            stepCount: steps.length,
            estimatedDurationSeconds: summary.totalSeconds,
            hasVariableDuration: summary.hasVariableDuration,
            hasManualSteps: summary.hasManual,
            hasStopwatchSteps: summary.hasStopwatch,
            tags,
            favorite: Boolean(options.favorite),
            builtIn: Boolean(options.builtIn),
            settings: {
                autoAdvance: autoAdvanceMode,
                transitionCountdown
            }
        };
    }

    function validateRoutine(routine) {
        const errors = [];
        const fieldErrors = {
            name: null,
            steps: null,
            stepErrors: {}
        };

        if (!routine || typeof routine !== 'object') {
            errors.push('Routine configuration is missing.');
            return { valid: false, errors, fieldErrors };
        }

        const name = String(routine.name || '').trim();
        if (!name) {
            const msg = 'Routine name is required.';
            errors.push(msg);
            fieldErrors.name = msg;
        } else if (name.length > 80) {
            const msg = 'Routine name must be 80 characters or fewer.';
            errors.push(msg);
            fieldErrors.name = msg;
        }

        if (!Array.isArray(routine.steps) || routine.steps.length === 0) {
            const msg = 'Add at least one step to the routine.';
            errors.push(msg);
            fieldErrors.steps = msg;
        } else {
            routine.steps.forEach((step, index) => {
                const stepNum = index + 1;
                const stepErrs = [];

                if (!step || typeof step !== 'object') {
                    stepErrs.push(`Step ${stepNum} is invalid.`);
                } else {
                    const stepName = String(step.name || '').trim();
                    if (!stepName) {
                        stepErrs.push(`Step ${stepNum} needs a name.`);
                    }
                    if (!step.type || !STEP_TYPES[step.type]) {
                        stepErrs.push(`Step ${stepNum} has an unsupported activity type.`);
                    } else {
                        const meta = STEP_TYPES[step.type];
                        if (step.category && !VALID_CATEGORIES.includes(step.category)) {
                            stepErrs.push(`Step ${stepNum} has an invalid category.`);
                        }
                        if (step.type === 'interval') {
                            const work = Number(step.config?.intervalWorkTime);
                            const rest = Number(step.config?.intervalRestTime ?? 0);
                            const cycles = Number(step.config?.totalIntervalCycles);
                            if (!Number.isFinite(work) || work < 5) {
                                stepErrs.push(`Step ${stepNum}: interval work time must be at least 5 seconds.`);
                            }
                            if (!Number.isFinite(rest) || rest < 0) {
                                stepErrs.push(`Step ${stepNum}: interval rest time cannot be negative.`);
                            }
                            if (!Number.isFinite(cycles) || cycles < 1) {
                                stepErrs.push(`Step ${stepNum}: interval cycles must be at least 1.`);
                            }
                        } else if (meta.timed && !meta.openEnded) {
                            const dur = Number(step.durationSeconds);
                            if (!Number.isFinite(dur) || dur <= 0) {
                                stepErrs.push(`Step ${stepNum} (${stepName || meta.label}) requires a duration greater than 0.`);
                            } else if (dur > 86400) {
                                stepErrs.push(`Step ${stepNum} duration cannot exceed 24 hours.`);
                            }
                        }
                    }
                }

                if (stepErrs.length > 0) {
                    fieldErrors.stepErrors[index] = stepErrs;
                    errors.push(...stepErrs);
                }
            });
        }

        return {
            valid: errors.length === 0,
            errors,
            fieldErrors
        };
    }

    function computeRemainingEstimate(routine, currentStepIndex, currentStepRemainingSeconds = 0) {
        const steps = Array.isArray(routine?.steps) ? routine.steps : [];
        let remainingKnownSeconds = 0;
        let hasVariableRemaining = false;

        for (let i = Math.max(0, currentStepIndex); i < steps.length; i++) {
            const step = steps[i];
            const meta = getStepTypeMeta(step.type);
            if (!meta.timed || meta.openEnded) {
                hasVariableRemaining = true;
                continue;
            }
            if (i === currentStepIndex) {
                remainingKnownSeconds += Math.max(0, Math.round(currentStepRemainingSeconds || 0));
            } else if (step.type === 'interval') {
                remainingKnownSeconds += computeIntervalDurationSeconds(step.config);
            } else {
                remainingKnownSeconds += Math.max(0, step.durationSeconds || 0);
            }
        }

        return {
            remainingKnownSeconds,
            hasVariableRemaining
        };
    }

    function shouldAutoAdvanceStep(step, routine, globalSettings) {
        const meta = getStepTypeMeta(step?.type);
        // Manual and stopwatch steps always require explicit user completion first.
        if (!meta.timed || meta.openEnded) return false;

        if (step?.transitionBehaviour === 'confirm') return false;
        if (step?.transitionBehaviour === 'auto') return true;

        const routineMode = routine?.settings?.autoAdvance || 'inherit';
        if (routineMode === 'confirm') return false;
        if (routineMode === 'auto') return true;

        return globalSettings ? Boolean(globalSettings.autoAdvance) : true;
    }

    function getTransitionCountdownSeconds(routine, globalSettings) {
        const routineCd = routine?.settings?.transitionCountdown;
        if (routineCd !== undefined && routineCd !== null) {
            return Math.max(0, parseInt(routineCd, 10) || 0);
        }
        return Math.max(0, parseInt(globalSettings?.transitionCountdown, 10) || 0);
    }

    function getBuiltInRoutines() {
        const baseTs = 1700000000000;
        return [
            createRoutine({
                id: 'routine-builtin-morning',
                name: 'Morning Reset',
                description: 'Gentle start: guided breathing, open-ended stretch and breakfast.',
                icon: '🌅',
                category: 'health',
                builtIn: true,
                createdAt: baseTs,
                updatedAt: baseTs,
                tags: ['morning', 'wellness'],
                steps: [
                    {
                        id: 'builtin-morning-1',
                        name: 'Morning Breathing',
                        category: 'health',
                        type: 'breath',
                        durationSeconds: 180,
                        description: 'Calm, guided breathing to start the day.',
                        preparationInstructions: 'Sit upright, relax your shoulders and follow the rhythm.',
                        config: { breathSession: 'standard' }
                    },
                    {
                        id: 'builtin-morning-2',
                        name: 'Mobility & Stretch',
                        category: 'sport',
                        type: 'stopwatch',
                        durationSeconds: 0,
                        description: 'Light stretching at your own pace.',
                        preparationInstructions: 'Stretch neck, shoulders, back and legs. Tap Finish Step when ready.'
                    },
                    {
                        id: 'builtin-morning-3',
                        name: 'Hydrate & Breakfast',
                        category: 'family',
                        type: 'manual',
                        durationSeconds: 0,
                        description: 'Drink water and eat a nourishing breakfast.',
                        preparationInstructions: 'Enjoy breakfast away from distractions, then mark complete.'
                    }
                ]
            }),
            createRoutine({
                id: 'routine-builtin-deep-work',
                name: 'Deep Work Session',
                description: 'Two structured focus sprints separated by a short and long break.',
                icon: '🎯',
                category: 'focus',
                builtIn: true,
                createdAt: baseTs + 1,
                updatedAt: baseTs + 1,
                tags: ['work', 'pomodoro'],
                steps: [
                    {
                        id: 'builtin-dw-1',
                        name: 'Focus Sprint 1',
                        category: 'focus',
                        type: 'focus',
                        durationSeconds: 25 * 60,
                        description: 'Single-task deep work block.',
                        preparationInstructions: 'Silence notifications and pick one clear objective.'
                    },
                    {
                        id: 'builtin-dw-2',
                        name: 'Short Recovery Break',
                        category: 'focus',
                        type: 'break',
                        durationSeconds: 5 * 60,
                        description: 'Stand up, rest your eyes and hydrate.'
                    },
                    {
                        id: 'builtin-dw-3',
                        name: 'Focus Sprint 2',
                        category: 'focus',
                        type: 'focus',
                        durationSeconds: 25 * 60,
                        description: 'Second uninterrupted work block.'
                    },
                    {
                        id: 'builtin-dw-4',
                        name: 'Long Break',
                        category: 'focus',
                        type: 'long',
                        durationSeconds: 15 * 60,
                        description: 'Extended reset before your next session.'
                    }
                ]
            }),
            createRoutine({
                id: 'routine-builtin-workout',
                name: 'Quick Workout',
                description: 'Warm-up, interval training, open finisher and cooldown.',
                icon: '💪',
                category: 'sport',
                builtIn: true,
                createdAt: baseTs + 2,
                updatedAt: baseTs + 2,
                tags: ['fitness', 'intervals'],
                steps: [
                    {
                        id: 'builtin-wo-1',
                        name: 'Dynamic Warm-up',
                        category: 'sport',
                        type: 'countdown',
                        durationSeconds: 3 * 60,
                        description: 'Raise heart rate and loosen joints.'
                    },
                    {
                        id: 'builtin-wo-2',
                        name: 'Main Intervals',
                        category: 'sport',
                        type: 'interval',
                        durationSeconds: 4 * (40 + 20),
                        description: '4 rounds of 40s work / 20s rest.',
                        config: { intervalWorkTime: 40, intervalRestTime: 20, totalIntervalCycles: 4 }
                    },
                    {
                        id: 'builtin-wo-3',
                        name: 'Recovery Walk',
                        category: 'sport',
                        type: 'break',
                        durationSeconds: 2 * 60,
                        description: 'Bring heart rate down steadily.'
                    },
                    {
                        id: 'builtin-wo-4',
                        name: 'Cooldown Breathing',
                        category: 'health',
                        type: 'breath',
                        durationSeconds: 60,
                        description: 'Micro-reset breathing to settle down.',
                        config: { breathSession: 'micro' }
                    }
                ]
            }),
            createRoutine({
                id: 'routine-builtin-cooking',
                name: 'Cooking Dinner',
                description: 'Step-by-step kitchen flow: prep, preheat, cook and rest.',
                icon: '🍳',
                category: 'kitchen',
                builtIn: true,
                createdAt: baseTs + 3,
                updatedAt: baseTs + 3,
                tags: ['kitchen', 'dinner'],
                steps: [
                    {
                        id: 'builtin-cook-1',
                        name: 'Prep Ingredients',
                        category: 'kitchen',
                        type: 'manual',
                        durationSeconds: 0,
                        description: 'Wash, chop and measure everything.',
                        preparationInstructions: 'Gather utensils and prep ingredients before turning on heat.'
                    },
                    {
                        id: 'builtin-cook-2',
                        name: 'Preheat Oven',
                        category: 'kitchen',
                        type: 'countdown',
                        durationSeconds: 10 * 60,
                        description: 'Wait for oven to reach cooking temperature.'
                    },
                    {
                        id: 'builtin-cook-3',
                        name: 'Cook Main Dish',
                        category: 'kitchen',
                        type: 'cooking',
                        durationSeconds: 25 * 60,
                        description: 'Bake or roast until golden.',
                        config: { cookingName: 'Main Dish' }
                    },
                    {
                        id: 'builtin-cook-4',
                        name: 'Rest Before Serving',
                        category: 'kitchen',
                        type: 'countdown',
                        durationSeconds: 5 * 60,
                        description: 'Let flavours settle before plating.'
                    }
                ]
            }),
            createRoutine({
                id: 'routine-builtin-evening',
                name: 'Evening Wind Down',
                description: 'Sensory grounding, reading and screen-free bedtime prep.',
                icon: '🌙',
                category: 'health',
                builtIn: true,
                createdAt: baseTs + 4,
                updatedAt: baseTs + 4,
                tags: ['evening', 'sleep'],
                steps: [
                    {
                        id: 'builtin-eve-1',
                        name: '5-4-3-2-1 Grounding',
                        category: 'health',
                        type: 'grounding',
                        durationSeconds: 5 * 60,
                        description: 'Slow sensory check-in to release the day.'
                    },
                    {
                        id: 'builtin-eve-2',
                        name: 'Evening Reading',
                        category: 'family',
                        type: 'stopwatch',
                        durationSeconds: 0,
                        description: 'Read a book at your own pace.',
                        preparationInstructions: 'Put devices aside and read until ready for bed.'
                    },
                    {
                        id: 'builtin-eve-3',
                        name: 'Bedtime Prep',
                        category: 'family',
                        type: 'manual',
                        durationSeconds: 0,
                        description: 'Dim lights and prepare for sleep.',
                        preparationInstructions: 'Brush teeth, set tomorrow’s clothes and dim lights.'
                    }
                ]
            })
        ];
    }

    function exportRoutineTemplate(routine) {
        const normalized = createRoutine(routine);
        return JSON.stringify({
            schemaVersion: ROUTINE_SCHEMA_VERSION,
            type: 'pomodoro-routine-template',
            exportedAt: Date.now(),
            routine: {
                name: normalized.name,
                description: normalized.description,
                icon: normalized.icon,
                category: normalized.category,
                tags: normalized.tags,
                settings: normalized.settings,
                steps: normalized.steps.map(({ id, ...rest }) => rest)
            }
        }, null, 2);
    }

    function importRoutineTemplate(jsonOrObject) {
        const parsed = typeof jsonOrObject === 'string' ? JSON.parse(jsonOrObject) : jsonOrObject;
        const candidate = parsed?.routine ? parsed.routine : parsed;
        const routine = createRoutine({
            ...candidate,
            id: generateId('routine'),
            builtIn: false,
            favorite: false,
            createdAt: Date.now(),
            updatedAt: Date.now()
        });
        const validation = validateRoutine(routine);
        return { routine, validation };
    }

    global.RoutineEngine = {
        ROUTINE_SCHEMA_VERSION,
        VALID_CATEGORIES,
        CATEGORY_LABELS,
        ROUTINE_ICONS,
        BREATH_PRESET_DURATIONS,
        STEP_TYPES,
        STEP_TYPE_LIST,
        DEFAULT_ROUTINE_SETTINGS,
        generateId,
        getStepTypeMeta,
        computeIntervalDurationSeconds,
        getDefaultStepConfig,
        normalizeStep,
        computeRoutineDurationSummary,
        formatDurationHuman,
        formatEstimatedDuration,
        createRoutine,
        validateRoutine,
        computeRemainingEstimate,
        shouldAutoAdvanceStep,
        getTransitionCountdownSeconds,
        getBuiltInRoutines,
        exportRoutineTemplate,
        importRoutineTemplate
    };
})(window);

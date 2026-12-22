// Config & State
const DEFAULT_MODES = {
    focus: 25,
    short: 5,
    long: 15
};

const CATEGORY_META = {
    focus: { label: 'Focus', subtitle: 'Deep work, structured breaks & task queue' },
    health: { label: 'Health', subtitle: 'Guided breathing, grounding & micro-recovery' },
    sport: { label: 'Sport', subtitle: 'HIIT presets, multi-set circuits & stopwatch' },
    kitchen: { label: 'Kitchen', subtitle: 'Multi-dish timers & grill presets' },
    utility: { label: 'Utility', subtitle: 'General countdown & target deadlines' },
    family: { label: 'Family', subtitle: 'Turn sharing & overtime tracking' }
};

const MODE_TO_CATEGORY = {
    focus: 'focus', flowtime: 'focus', short: 'focus', long: 'focus',
    breath: 'health', grounding: 'health', microbreak: 'health',
    interval: 'sport', sets: 'sport', stopwatch: 'sport',
    multi: 'kitchen', grill: 'kitchen', cooking: 'kitchen',
    countdown: 'utility', deadline: 'utility',
    turns: 'family'
};

const MODE_NAME_MAP = {
    focus: 'Focus',
    flowtime: 'Flowtime Focus',
    short: 'Short Break',
    long: 'Long Break',
    breath: 'Breathing',
    grounding: 'Grounding',
    microbreak: 'Micro-Break',
    interval: 'Interval',
    sets: 'Sets',
    stopwatch: 'Stopwatch',
    multi: 'Kitchen',
    grill: 'Grill Master',
    cooking: 'Cook Timer',
    countdown: 'Timer',
    deadline: 'Deadline',
    turns: 'Sharing Turns',
    routine: 'Routine'
};

function isIntervalMode(mode) {
    return mode === 'interval' || mode === 'sets';
}

const EDITABLE_TIME_MODES = new Set(['focus', 'short', 'long', 'countdown', 'cooking', 'microbreak', 'turns']);

let modes = { ...DEFAULT_MODES };
let history = []; // [{ id, task, date, duration }]
let currentCategory = 'focus';
let currentSubMode = 'focus';
let currentMode = 'focus';
let timeLeft = modes[currentMode] * 60;
let timerId = null;
let isRunning = false;
let currentSessionDuration = modes[currentMode] * 60;
let expectedEndTime = null;
let expectedStartTime = null;
let sessionStartedAt = null;

// Layer 2/3 preferences (visualisation is independent from timer state)
let displayPrefs = window.TimerEngine
    ? window.TimerEngine.cloneDisplayPrefs(readStoredJson('pomodoroTimerDisplay'))
    : null;
let audioPrefs = {
    ...(window.TimerEngine ? window.TimerEngine.DEFAULT_AUDIO_PREFS : {
        enabled: true, volume: 0.7, startSound: false, pauseSound: false, completionSound: true
    }),
    ...readStoredJson('pomodoroAudioPreferences')
};
let completionState = null;
let isFullscreenFocus = false;
let audioContext = null;

// Global Active Timers dashboard state
let currentView = 'category';
let recentCompletions = [];
let activeTimersIntervalId = null;
let activeTimersLastSignature = '';

function readStoredJson(key) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch (error) {
        return null;
    }
}

function writeStoredJson(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        console.log('Storage save error', error);
    }
}

// Single active background/foreground main timer state
// { category, mode, expectedEndTime, expectedStartTime, breathPhaseStartTime }
let activeRun = null;

// Per-category state snapshots so switching categories preserves timer progress.
// The state object below always mirrors the currently selected timer instance.
const categoryStates = {
    focus: { lastMode: 'focus', timeLeft: 25 * 60, currentSessionDuration: 25 * 60, elapsedFlowtime: 0, sessionInterruptions: 0, sessionPausedTime: 0, pauseStartTime: null, sessionStartedAt: null },
    health: { lastMode: 'breath', timeLeft: 60, currentSessionDuration: 60, breathSession: 'micro', breathPhaseIndex: 0, breathTimeInPhase: 0, groundingStepIndex: -1, sessionStartedAt: null },
    sport: { lastMode: 'interval', timeLeft: 40, currentSessionDuration: 40, currentCycle: 1, currentSet: 1, intervalPhase: 'work', isIntervalRest: false, intervalSets: 1, intervalSetPause: 60, intervalExercises: [], activeSportPresetId: null, sessionStartedAt: null },
    kitchen: { lastMode: 'multi', timeLeft: 0, currentSessionDuration: 0, sessionStartedAt: null },
    utility: { lastMode: 'countdown', timeLeft: 10 * 60, currentSessionDuration: 10 * 60, countdownPresetMins: 10, sessionStartedAt: null },
    family: { lastMode: 'turns', timeLeft: 10 * 60, currentSessionDuration: 10 * 60, isOvertime: false, sessionStartedAt: null }
};

// Multiple independent timer instances per category.
// { id, name, category, state, run }
// `run` is null when idle/paused, otherwise a timestamp-based run record.
let categoryTimers = {};
let activeTimerIds = {};
let categoryLastMode = {
    focus: 'focus',
    health: 'breath',
    sport: 'interval',
    kitchen: 'multi',
    utility: 'countdown',
    family: 'turns'
};
let currentTimerId = null;
let bannerTimerId = null;
const MAX_TIMERS_PER_CATEGORY = 6;
const BOARD_MODES = new Set(['multi', 'grill']);

function getDefaultTurnsConfig() {
    return {
        names: [],
        autoAdvance: false,
        autoStart: false,
        duration: turnDuration
    };
}

function createDefaultTimerState(category, lastMode = null) {
    const seeded = { ...(categoryStates[category] || {}) };
    const mode = lastMode || seeded.lastMode || 'focus';
    return {
        ...seeded,
        lastMode: mode,
        breathSession: seeded.breathSession || 'micro',
        breathPhaseIndex: seeded.breathPhaseIndex || 0,
        breathTimeInPhase: seeded.breathTimeInPhase || 0,
        groundingStepIndex: seeded.groundingStepIndex ?? -1,
        intervalWorkTime: seeded.intervalWorkTime ?? intervalWorkTime,
        intervalRestTime: seeded.intervalRestTime ?? intervalRestTime,
        totalIntervalCycles: seeded.totalIntervalCycles ?? totalIntervalCycles,
        intervalSets: seeded.intervalSets ?? intervalSets,
        intervalSetPause: seeded.intervalSetPause ?? intervalSetPause,
        currentCycle: seeded.currentCycle || 1,
        currentSet: seeded.currentSet || 1,
        intervalPhase: seeded.intervalPhase || (seeded.isIntervalRest ? 'rest' : 'work'),
        isIntervalRest: Boolean(seeded.isIntervalRest),
        intervalExercises: Array.isArray(seeded.intervalExercises) ? [...seeded.intervalExercises] : [],
        activeSportPresetId: seeded.activeSportPresetId || null,
        countdownPresetMins: seeded.countdownPresetMins || countdownPresetMins,
        deadlineTarget: seeded.deadlineTarget ?? null,
        isOvertime: Boolean(seeded.isOvertime),
        currentTurnIndex: seeded.currentTurnIndex || 0,
        turnDuration: seeded.turnDuration || turnDuration,
        cookingName: seeded.cookingName || '',
        cookingDurationMins: seeded.cookingDurationMins || cookingDurationMins,
        taskTitle: seeded.taskTitle || ''
    };
}

function defaultTimerName(category, mode) {
    if (category === 'focus' && mode === 'focus') return 'Focus';
    if (category === 'health' && mode === 'breath') return 'Breathing';
    if (category === 'sport' && mode === 'interval') return 'Interval';
    if (category === 'sport' && mode === 'sets') return 'Sets';
    if (category === 'utility' && mode === 'countdown') return 'Countdown';
    if (category === 'family') return 'Sharing Turns';
    if (category === 'kitchen') return 'Cook Timer';
    return MODE_NAME_MAP[mode] || CATEGORY_META[category]?.label || 'Timer';
}

function initializeCategoryTimers() {
    Object.keys(CATEGORY_META).forEach(category => {
        if (Array.isArray(categoryTimers[category]) && categoryTimers[category].length > 0) return;
        const seeded = categoryStates[category] || {};
        let mode = seeded.lastMode || 'focus';
        if (category === 'kitchen' && BOARD_MODES.has(mode)) mode = 'cooking';
        const state = createDefaultTimerState(category, mode);
        if (category === 'kitchen') {
            state.timeLeft = cookingDurationMins * 60;
            state.currentSessionDuration = cookingDurationMins * 60;
            state.cookingName = cookingName;
            state.cookingDurationMins = cookingDurationMins;
        }
        const timer = {
            id: `timer-${category}-1`,
            name: defaultTimerName(category, mode),
            category,
            state,
            run: null
        };
        categoryTimers[category] = [timer];
        activeTimerIds[category] = timer.id;
    });
    if (!currentTimerId) currentTimerId = activeTimerIds.focus || null;
}

function getIndependentTimers() {
    return Object.keys(categoryTimers).flatMap(category => categoryTimers[category] || []);
}

function getAllTimers() {
    const timers = getIndependentTimers();
    if (routineStepTimer) timers.push(routineStepTimer);
    return timers;
}

function getTimerById(id) {
    if (!id) return null;
    return getAllTimers().find(timer => timer.id === id) || null;
}

function getSelectedTimer() {
    const timers = categoryTimers[currentCategory] || [];
    return timers.find(timer => timer.id === activeTimerIds[currentCategory])
        || timers.find(timer => timer.id === currentTimerId)
        || timers[0]
        || null;
}

function isBoardMode(mode) {
    return BOARD_MODES.has(mode);
}

function createTimerId(category) {
    return `timer-${category}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;
}

function uniqueTimerName(baseName, excludeId = null) {
    const existing = new Set(
        getIndependentTimers()
            .filter(timer => timer.id !== excludeId)
            .map(timer => timer.name)
    );
    if (!existing.has(baseName)) return baseName;
    let index = 2;
    while (existing.has(`${baseName} ${index}`)) index++;
    return `${baseName} ${index}`;
}

function getTimerMode(timer) {
    return timer?.state?.lastMode || 'focus';
}

function getTimerDisplaySeconds(timer, now = Date.now()) {
    if (!timer) return 0;
    const state = timer.state || {};
    const mode = getTimerMode(timer);
    if (timer.run) {
        if (mode === 'flowtime') {
            return Math.max(0, Math.floor((now - timer.run.expectedStartTime) / 1000));
        }
        if (mode === 'stopwatch') {
            return Math.max(0, Math.floor((now - timer.run.expectedStartTime) / 1000));
        }
        if (mode === 'deadline') {
            return state.deadlineTarget ? Math.max(0, Math.floor((state.deadlineTarget - now) / 1000)) : 0;
        }
        if (mode === 'turns' && state.isOvertime) {
            return Math.max(0, Math.floor((now - timer.run.expectedStartTime) / 1000));
        }
        return Math.max(0, Math.ceil((timer.run.expectedEndTime - now) / 1000));
    }
    if (mode === 'flowtime') return Math.max(0, state.elapsedFlowtime || 0);
    if (mode === 'deadline') {
        return state.deadlineTarget ? Math.max(0, Math.floor((state.deadlineTarget - now) / 1000)) : 0;
    }
    return Math.max(0, state.timeLeft || 0);
}

function getTimerDefaultDuration(timer, mode = getTimerMode(timer)) {
    const state = timer?.state || {};
    if (mode === 'focus') return modes.focus * 60;
    if (mode === 'short') return modes.short * 60;
    if (mode === 'long') return modes.long * 60;
    if (mode === 'flowtime' || mode === 'stopwatch' || mode === 'deadline') return 0;
    if (mode === 'breath') {
        const session = BREATH_SESSIONS[state.breathSession || currentBreathSession];
        return (session?.duration || 1) * 60;
    }
    if (mode === 'grounding') return 5 * 60;
    if (mode === 'microbreak') return 60;
    if (isIntervalMode(mode)) return state.intervalWorkTime || intervalWorkTime;
    if (mode === 'countdown') return (state.countdownPresetMins || countdownPresetMins) * 60;
    if (mode === 'cooking') return (state.cookingDurationMins || cookingDurationMins) * 60;
    if (mode === 'turns') return (state.turnDuration || turnDuration) * 60;
    return 0;
}

function isTimerSelected(timer) {
    return Boolean(timer && timer.category === currentCategory && timer.id === activeTimerIds[currentCategory]);
}

function getAllRunningTimers() {
    return getIndependentTimers().filter(timer => Boolean(timer.run));
}

function anyMainTimerRunning() {
    return getAllRunningTimers().length > 0;
}

function timerHasProgress(timer, now = Date.now()) {
    if (!timer || timer.run) return false;
    const state = timer.state || {};
    const mode = getTimerMode(timer);

    if (mode === 'deadline') {
        return Boolean(state.deadlineTarget && state.deadlineTarget > now && (state.timeLeft || 0) > 0);
    }

    const totalSeconds = Math.max(0, state.currentSessionDuration || 0);
    const timeValue = mode === 'flowtime'
        ? Math.max(0, state.elapsedFlowtime || 0)
        : Math.max(0, state.timeLeft || 0);

    if (mode === 'turns' && state.isOvertime) return true;
    if (mode === 'flowtime' || mode === 'stopwatch') return timeValue > 0;
    if (!state.sessionStartedAt && timeValue >= totalSeconds) return false;
    if (totalSeconds > 0) return timeValue < totalSeconds;
    return timeValue > 0;
}

function getTimerActivityStatus(timer, now = Date.now()) {
    if (!timer) return null;
    if (timer.run) return 'running';
    return timerHasProgress(timer, now) ? 'paused' : null;
}

function getTimerDisplayName(timer) {
    if (!timer) return 'Timer';
    const state = timer.state || {};
    const mode = getTimerMode(timer);
    if (mode === 'cooking') return state.cookingName || timer.name;
    if (mode === 'focus') return state.taskTitle || timer.name;
    if (mode === 'turns' && Array.isArray(turnsNames) && turnsNames.length > 0) {
        return turnsNames[state.currentTurnIndex || 0] || timer.name;
    }
    if (isIntervalMode(mode)) {
        const phase = getIntervalPhase(state);
        if (phase === 'set_pause') return `${timer.name} · Set Pause`;
        if (phase === 'rest') return `${timer.name} · Rest`;
        const ex = getIntervalExerciseName(state);
        if (ex) return `${timer.name} · ${ex}`;
    }
    return timer.name || MODE_NAME_MAP[mode] || 'Timer';
}

function getTimerCompletionName(timer) {
    return getTimerDisplayName(timer);
}

const DEFAULT_GOALS = {
    daily: 4,
    weekly: 20
};
let goals = { ...DEFAULT_GOALS };

// Session Flow State
let longBreakInterval = 4;
let focusCount = 0;
let flowtimeRatio = 5;
let elapsedFlowtime = 0;
let theme = 'system';
let autoStartBreaks = true;
let autoStartWork = true;

// Pause & Interruption Tracking
let sessionInterruptions = 0;
let sessionPausedTime = 0;
let pauseStartTime = null;

// Breathing State
const BREATH_SESSIONS = {
    micro: {
        duration: 1,
        phases: [
            { type: 'Inhale', duration: 2 },
            { type: 'Hold', duration: 1 },
            { type: 'Exhale', duration: 4 }
        ]
    },
    standard: {
        duration: 3,
        phases: [
            { type: 'Inhale', duration: 5 },
            { type: 'Exhale', duration: 5 }
        ]
    },
    deep: {
        duration: 5,
        phases: [
            { type: 'Inhale', duration: 6 },
            { type: 'Hold', duration: 4 },
            { type: 'Exhale', duration: 6 }
        ]
    },
    box: {
        duration: 2,
        phases: [
            { type: 'Inhale', duration: 4 },
            { type: 'Hold', duration: 4 },
            { type: 'Exhale', duration: 4 },
            { type: 'Hold', duration: 4, empty: true }
        ]
    },
    relax: {
        duration: 2,
        phases: [
            { type: 'Inhale', duration: 4 },
            { type: 'Hold', duration: 7 },
            { type: 'Exhale', duration: 8 }
        ]
    },
    custom: {
        duration: 5,
        phases: []
    }
};

let currentBreathSession = 'micro';
let breathPhaseIndex = 0;
let breathTimeInPhase = 0;
let breathPhaseStartTime = null;

// Sport Interval & Multi-Set State
let intervalWorkTime = 40;
let intervalRestTime = 20;
let totalIntervalCycles = 8;
let intervalSets = 1;
let intervalSetPause = 60;
let currentCycle = 1;
let currentSet = 1;
let intervalPhase = 'work'; // 'work' | 'rest' | 'set_pause'
let isIntervalRest = false;
let intervalExercises = [];
let activeSportPresetGroup = 'interval';
let activeSportPresetId = null;

const SPORT_PRESETS = {
    interval: [
        { id: 'int-30-30-10', label: '30 / 30', badge: 'Beginner', work: 30, rest: 30, cycles: 10, sets: 1, setPause: 0, exercises: [] },
        { id: 'int-40-20-8', label: '40 / 20', badge: 'Classic', work: 40, rest: 20, cycles: 8, sets: 1, setPause: 0, exercises: [] },
        { id: 'int-15-45-10', label: '15 / 45', badge: 'Sprints', work: 15, rest: 45, cycles: 10, sets: 1, setPause: 0, exercises: [] },
        { id: 'int-60-30-10', label: '60 / 30', badge: 'Conditioning', work: 60, rest: 30, cycles: 10, sets: 1, setPause: 0, exercises: [] },
        { id: 'int-60-60-10', label: '1m / 1m', badge: 'Endurance', work: 60, rest: 60, cycles: 10, sets: 1, setPause: 0, exercises: [] },
        { id: 'int-60-120-8', label: '1m / 2m', badge: 'Running', work: 60, rest: 120, cycles: 8, sets: 1, setPause: 0, exercises: [] }
    ],
    workout: [
        { id: 'wo-45-15-10', label: '45 / 15 ×10', badge: 'Bootcamp', work: 45, rest: 15, cycles: 10, sets: 1, setPause: 0, exercises: [] },
        { id: 'wo-30-30-12', label: '30 / 30 ×12', badge: 'Balanced', work: 30, rest: 30, cycles: 12, sets: 1, setPause: 0, exercises: [] },
        { id: 'wo-50-10-10', label: '50 / 10 ×10', badge: 'Intense', work: 50, rest: 10, cycles: 10, sets: 1, setPause: 0, exercises: [] }
    ],
    tabata: [
        { id: 'tab-8', label: 'Classic Tabata', badge: '4 min', work: 20, rest: 10, cycles: 8, sets: 1, setPause: 0, exercises: [] },
        { id: 'tab-16', label: 'Double Tabata', badge: '8 min', work: 20, rest: 10, cycles: 16, sets: 1, setPause: 0, exercises: [] },
        { id: 'tab-24', label: 'Triple Tabata', badge: '12 min', work: 20, rest: 10, cycles: 24, sets: 1, setPause: 0, exercises: [] }
    ],
    fullbody: [
        {
            id: 'fb-5m',
            label: '5 Min Full Body',
            badge: '5 min',
            work: 30, rest: 15, cycles: 7, sets: 1, setPause: 0,
            exercises: ['Jumping Jacks', 'Push-ups', 'Bodyweight Squats', 'Alternating Lunges', 'Plank Hold', 'Mountain Climbers', 'Glute Bridges']
        },
        {
            id: 'fb-7m',
            label: '7 Min Full Body',
            badge: '7 min',
            work: 35, rest: 20, cycles: 8, sets: 1, setPause: 0,
            exercises: ['Jumping Jacks', 'Push-ups', 'Bodyweight Squats', 'Reverse Lunges', 'Plank Hold', 'Tricep Dips', 'High Knees', 'Burpees']
        },
        {
            id: 'fb-10m',
            label: '10 Min Full Body',
            badge: '10 min',
            work: 40, rest: 20, cycles: 5, sets: 2, setPause: 40,
            exercises: ['Push-ups', 'Bodyweight Squats', 'Plank Hold', 'Alternating Lunges', 'Mountain Climbers']
        },
        {
            id: 'fb-15m',
            label: '15 Min Full Body',
            badge: '15 min',
            work: 40, rest: 15, cycles: 5, sets: 3, setPause: 60,
            exercises: ['Push-ups', 'Bodyweight Squats', 'Alternating Lunges', 'Plank Hold', 'Burpees']
        }
    ],
    sets: [
        { id: 'sets-5-30-15-60', label: '5× 30/15 · 3 Sets', badge: '60s pause', work: 30, rest: 15, cycles: 5, sets: 3, setPause: 60, exercises: [] },
        { id: 'sets-5-40-20-60', label: '5× 40/20 · 3 Sets', badge: '60s pause', work: 40, rest: 20, cycles: 5, sets: 3, setPause: 60, exercises: [] },
        { id: 'sets-5-20-10-45', label: '5× 20/10 · 4 Sets', badge: '45s pause', work: 20, rest: 10, cycles: 5, sets: 4, setPause: 45, exercises: [] },
        { id: 'sets-4-45-15-90', label: '4× 45/15 · 3 Sets', badge: '90s pause', work: 45, rest: 15, cycles: 4, sets: 3, setPause: 90, exercises: [] }
    ]
};

function getIntervalPhase(state) {
    if (!state) return 'work';
    if (state.intervalPhase === 'work' || state.intervalPhase === 'rest' || state.intervalPhase === 'set_pause') {
        return state.intervalPhase;
    }
    return state.isIntervalRest ? 'rest' : 'work';
}

function getIntervalExerciseName(state, cycleOverride = null) {
    const list = Array.isArray(state?.intervalExercises) ? state.intervalExercises : [];
    if (list.length === 0) return '';
    const cycle = Math.max(1, cycleOverride ?? state?.currentCycle ?? 1);
    return list[(cycle - 1) % list.length] || '';
}

function calcIntervalTotalSeconds(config) {
    if (window.TimerEngine && typeof window.TimerEngine.getIntervalTotalDuration === 'function') {
        return window.TimerEngine.getIntervalTotalDuration(config);
    }
    const work = Math.max(1, Number(config.work) || 0);
    const rest = Math.max(0, Number(config.rest) || 0);
    const cycles = Math.max(1, Number(config.cycles) || 1);
    const sets = Math.max(1, Number(config.sets) || 1);
    const setPause = Math.max(0, Number(config.setPause) || 0);
    const singleSet = (cycles * work) + (Math.max(0, cycles - 1) * rest);
    return (sets * singleSet) + (Math.max(0, sets - 1) * setPause);
}

function formatCompactDuration(totalSeconds) {
    const sec = Math.max(0, Math.round(totalSeconds));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return `${s}s`;
    if (s === 0) return `${m}m`;
    return `${m}m ${s}s`;
}

// Grounding State
const GROUNDING_STEPS = [
    { count: 5, prompt: 'Things you see' },
    { count: 4, prompt: 'Things you can touch' },
    { count: 3, prompt: 'Things you hear' },
    { count: 2, prompt: 'Things you can smell' },
    { count: 1, prompt: 'Thing you can taste' }
];
let groundingStepIndex = 0;

// Deadline Timer State
let deadlineTarget = null;

// Multi-Timer State
let multiTimers = [];
let multiTimerIntervalId = null;

// Grill Master State
let grillTimers = [];
let grillTimerIntervalId = null;

// Turns State
let turnsNames = [];
let currentTurnIndex = 0;
let autoAdvanceTurns = false;
let autoStartTurns = false;
let turnDuration = 10;
let isOvertime = false;

// Utility Countdown State
let countdownPresetMins = 10;

// Kitchen Cook Timer State
let cookingName = '';
let cookingDurationMins = 10;
try {
    const savedCooking = JSON.parse(localStorage.getItem('pomodoroCookingTimer') || 'null');
    if (savedCooking) {
        cookingName = savedCooking.name || '';
        cookingDurationMins = Math.max(1, parseInt(savedCooking.durationMins, 10) || 10);
    }
} catch (error) {
    cookingName = '';
    cookingDurationMins = 10;
}

// ==================== Reusable Routines State ====================
// Routines: reusable sequences of timer steps.
// { id, name, description, icon, category, steps, createdAt, updatedAt, stepCount, estimatedDurationSeconds, tags, favorite, builtIn }
let routines = [];
// Active routine execution state. The routine snapshot is frozen at start so edits
// or deletion of the library routine cannot corrupt a running execution.
let activeRoutine = null;
// Dedicated transient timer owned by the active routine step. It is excluded from
// categoryTimers and timer-session persistence, but is exposed through getAllTimers()
// so the shared timestamp engine, ticker, and Active Timers model process it.
let routineStepTimer = null;
// Execution behaviour defaults (configurable per routine or globally).
let routineSettings = {
    autoAdvance: true,
    playStepSound: true,
    showStepNotification: true,
    transitionCountdown: 0,
    allowSkip: true,
    allowRestart: true
};
const STORAGE_KEY_ROUTINES = 'pomodoroRoutines';
const STORAGE_KEY_ROUTINE_SETTINGS = 'pomodoroRoutineSettings';
const STORAGE_KEY_ACTIVE_ROUTINE = 'pomodoroActiveRoutine';
const ROUTINE_STEP_TYPE_COUNTDOWN = 'countdown';
const ROUTINE_STEP_TYPE_STOPWATCH = 'stopwatch';
const ROUTINE_STEP_TYPE_MANUAL = 'manual';
const ROUTINE_STEP_TYPE_BREATH = 'breath';
const ROUTINE_STEP_TYPE_GROUNDING = 'grounding';
const ROUTINE_STEP_TYPE_MICROBREAK = 'microbreak';
const ROUTINE_STEP_TYPE_INTERVAL = 'interval';
const ROUTINE_STEP_TYPE_COOKING = 'cooking';
const ROUTINE_STEP_TYPE_TURNS = 'turns';
const ROUTINE_STEP_TYPE_FOCUS = 'focus';
const ROUTINE_STEP_TYPE_SHORT = 'short';
const ROUTINE_STEP_TYPE_LONG = 'long';

const ROUTINE_STEP_TYPES = [
    { value: ROUTINE_STEP_TYPE_COUNTDOWN, label: 'Countdown', mode: 'countdown' },
    { value: ROUTINE_STEP_TYPE_STOPWATCH, label: 'Stopwatch', mode: 'stopwatch' },
    { value: ROUTINE_STEP_TYPE_MANUAL, label: 'Manual step', mode: 'manual' },
    { value: ROUTINE_STEP_TYPE_BREATH, label: 'Breathing', mode: 'breath' },
    { value: ROUTINE_STEP_TYPE_GROUNDING, label: 'Grounding', mode: 'grounding' },
    { value: ROUTINE_STEP_TYPE_MICROBREAK, label: 'Micro-Break', mode: 'microbreak' },
    { value: ROUTINE_STEP_TYPE_INTERVAL, label: 'Interval', mode: 'interval' },
    { value: ROUTINE_STEP_TYPE_COOKING, label: 'Cooking', mode: 'cooking' },
    { value: ROUTINE_STEP_TYPE_TURNS, label: 'Sharing Turns', mode: 'turns' },
    { value: ROUTINE_STEP_TYPE_FOCUS, label: 'Focus', mode: 'focus' },
    { value: ROUTINE_STEP_TYPE_SHORT, label: 'Short Break', mode: 'short' },
    { value: ROUTINE_STEP_TYPE_LONG, label: 'Long Break', mode: 'long' }
];

const ROUTINE_STEP_TYPE_LOOKUP = Object.fromEntries(ROUTINE_STEP_TYPES.map(item => [item.value, item]));

const ROUTINE_STEP_TYPE_CATEGORY = {
    [ROUTINE_STEP_TYPE_COUNTDOWN]: 'utility',
    [ROUTINE_STEP_TYPE_STOPWATCH]: 'sport',
    [ROUTINE_STEP_TYPE_MANUAL]: 'utility',
    [ROUTINE_STEP_TYPE_BREATH]: 'health',
    [ROUTINE_STEP_TYPE_GROUNDING]: 'health',
    [ROUTINE_STEP_TYPE_MICROBREAK]: 'health',
    [ROUTINE_STEP_TYPE_INTERVAL]: 'sport',
    [ROUTINE_STEP_TYPE_COOKING]: 'kitchen',
    [ROUTINE_STEP_TYPE_TURNS]: 'family',
    [ROUTINE_STEP_TYPE_FOCUS]: 'focus',
    [ROUTINE_STEP_TYPE_SHORT]: 'focus',
    [ROUTINE_STEP_TYPE_LONG]: 'focus'
};

const ROUTINE_STEP_TYPE_DEFAULTS = {
    [ROUTINE_STEP_TYPE_COUNTDOWN]: { durationSeconds: 5 * 60, name: 'Countdown', description: 'A focused countdown block.' },
    [ROUTINE_STEP_TYPE_STOPWATCH]: { durationSeconds: 0, name: 'Stopwatch', description: 'Open-ended step. Finish when you are ready.' },
    [ROUTINE_STEP_TYPE_MANUAL]: { durationSeconds: 0, name: 'Manual Step', description: 'Complete this step manually when you are done.' },
    [ROUTINE_STEP_TYPE_BREATH]: { durationSeconds: 60, name: 'Breathing', description: 'Calm breathing to reset.' },
    [ROUTINE_STEP_TYPE_GROUNDING]: { durationSeconds: 5 * 60, name: 'Grounding', description: 'Sensory grounding exercise.' },
    [ROUTINE_STEP_TYPE_MICROBREAK]: { durationSeconds: 60, name: 'Micro-Break', description: 'A quick recovery break.' },
    [ROUTINE_STEP_TYPE_INTERVAL]: { durationSeconds: 40, name: 'Interval', description: 'Timed interval block.' },
    [ROUTINE_STEP_TYPE_COOKING]: { durationSeconds: 10 * 60, name: 'Cooking', description: 'Timed cooking step.' },
    [ROUTINE_STEP_TYPE_TURNS]: { durationSeconds: 10 * 60, name: 'Sharing Turns', description: 'Timed sharing turn.' },
    [ROUTINE_STEP_TYPE_FOCUS]: { durationSeconds: 25 * 60, name: 'Focus', description: 'Focused work block.' },
    [ROUTINE_STEP_TYPE_SHORT]: { durationSeconds: 5 * 60, name: 'Short Break', description: 'Short break.' },
    [ROUTINE_STEP_TYPE_LONG]: { durationSeconds: 15 * 60, name: 'Long Break', description: 'Long break.' }
};

const ROUTINE_VARIABLE_DURATION_TYPES = new Set([
    ROUTINE_STEP_TYPE_STOPWATCH,
    ROUTINE_STEP_TYPE_MANUAL
]);

function generateId() {
    return Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36).padStart(3, '0');
}

function isRoutineStepType(type) {
    return Boolean(type && ROUTINE_STEP_TYPE_LOOKUP[type]);
}

function isVariableDurationStep(step) {
    return Boolean(step && ROUTINE_VARIABLE_DURATION_TYPES.has(step.type));
}

function isRoutineOwnedTimer(timer) {
    return Boolean(timer && timer.isRoutineTimer);
}

function isRoutineLive(execution = activeRoutine) {
    return Boolean(execution && execution.status !== 'completed');
}

// ==================== Routine Data Model ====================

function getStepTypeLabel(type) {
    return ROUTINE_STEP_TYPE_LOOKUP[type]?.label || type || 'Countdown';
}

function getStepCategoryForType(type) {
    return ROUTINE_STEP_TYPE_CATEGORY[type] || 'utility';
}

function getStepModeForType(type) {
    return ROUTINE_STEP_TYPE_LOOKUP[type]?.mode || 'countdown';
}

function getDefaultStepConfig(type = ROUTINE_STEP_TYPE_COUNTDOWN) {
    const stepType = isRoutineStepType(type) ? type : ROUTINE_STEP_TYPE_COUNTDOWN;
    const defaults = ROUTINE_STEP_TYPE_DEFAULTS[stepType];
    return {
        id: generateId(),
        name: defaults.name,
        description: defaults.description,
        category: getStepCategoryForType(stepType),
        type: stepType,
        durationSeconds: isVariableDurationStep({ type: stepType }) ? 0 : defaults.durationSeconds,
        preparationInstructions: '',
        completionInstructions: '',
        sound: true,
        notification: true,
        transitionBehaviour: 'auto',
        skippable: true,
        repeatable: false,
        config: {}
    };
}

function normalizeRoutineStep(step, index = 0) {
    const type = isRoutineStepType(step?.type) ? step.type : ROUTINE_STEP_TYPE_COUNTDOWN;
    const category = CATEGORY_META[step?.category] ? step.category : getStepCategoryForType(type);
    const variable = ROUTINE_VARIABLE_DURATION_TYPES.has(type);
    let durationSeconds = variable ? 0 : parseInt(step?.durationSeconds, 10);
    if (!variable && (!Number.isFinite(durationSeconds) || durationSeconds < 1)) {
        durationSeconds = ROUTINE_STEP_TYPE_DEFAULTS[type].durationSeconds;
    }
    if (!variable) durationSeconds = Math.min(durationSeconds, 24 * 60 * 60);

    return {
        id: step?.id ? String(step.id) : generateId(),
        name: String(step?.name || `Step ${index + 1}`).trim().slice(0, 60) || `Step ${index + 1}`,
        description: String(step?.description || '').slice(0, 300),
        category,
        type,
        durationSeconds,
        preparationInstructions: String(step?.preparationInstructions || '').slice(0, 500),
        completionInstructions: String(step?.completionInstructions || '').slice(0, 500),
        sound: step?.sound !== false,
        notification: step?.notification !== false,
        transitionBehaviour: step?.transitionBehaviour === 'confirm' ? 'confirm' : 'auto',
        skippable: step?.skippable !== false,
        repeatable: Boolean(step?.repeatable),
        config: step?.config && typeof step.config === 'object' && !Array.isArray(step.config)
            ? { ...step.config }
            : {}
    };
}

function computeRoutineDuration(routine) {
    if (!routine || !Array.isArray(routine.steps)) return 0;
    return routine.steps.reduce((total, step) => {
        if (isVariableDurationStep(step)) return total;
        const seconds = Number(step.durationSeconds);
        return total + (Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0);
    }, 0);
}

function countVariableDurationSteps(routine) {
    if (!routine || !Array.isArray(routine.steps)) return 0;
    return routine.steps.filter(step => isVariableDurationStep(step)).length;
}

function validateRoutine(routine) {
    const errors = [];
    if (!routine || typeof routine !== 'object') {
        return ['Routine is invalid.'];
    }
    const name = String(routine.name || '').trim();
    if (!name) errors.push('Routine name is required.');
    if (name.length > 80) errors.push('Routine name must be 80 characters or fewer.');
    if (routine.category !== undefined && !CATEGORY_META[routine.category]) {
        errors.push('Routine category is invalid.');
    }
    if (!Array.isArray(routine.steps) || routine.steps.length === 0) {
        errors.push('A routine must have at least one step.');
        return errors;
    }
    if (routine.steps.length > 50) {
        errors.push('A routine can have at most 50 steps.');
    }
    routine.steps.forEach((step, index) => {
        const stepNum = index + 1;
        const stepName = String(step?.name || '').trim();
        if (!stepName) errors.push(`Step ${stepNum} needs a name.`);
        if (stepName.length > 60) errors.push(`Step ${stepNum} name must be 60 characters or fewer.`);
        if (!step?.category || !CATEGORY_META[step.category]) {
            errors.push(`Step ${stepNum} needs a valid category.`);
        }
        if (!isRoutineStepType(step?.type)) {
            errors.push(`Step ${stepNum} has an invalid activity type.`);
        }
        if (step?.transitionBehaviour && !['auto', 'confirm'].includes(step.transitionBehaviour)) {
            errors.push(`Step ${stepNum} has an invalid transition behaviour.`);
        }
        const variable = ROUTINE_VARIABLE_DURATION_TYPES.has(step?.type);
        if (!variable) {
            const raw = step?.durationSeconds;
            const parsed = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
            if (!Number.isFinite(parsed) || parsed < 1) {
                errors.push(`Step ${stepNum} duration must be at least 1 second.`);
            } else if (parsed > 24 * 60 * 60) {
                errors.push(`Step ${stepNum} duration cannot exceed 24 hours.`);
            } else if (!Number.isInteger(parsed)) {
                errors.push(`Step ${stepNum} duration must be a whole number of seconds.`);
            }
        }
    });
    return errors;
}

function createRoutine(options = {}) {
    const now = Date.now();
    const sourceSteps = Array.isArray(options.steps) ? options.steps : [];
    const steps = sourceSteps.map((step, index) => normalizeRoutineStep(step, index));
    const category = CATEGORY_META[options.category] ? options.category : 'focus';
    return {
        id: options.id ? String(options.id) : generateId(),
        name: (String(options.name || 'New Routine').trim() || 'New Routine').slice(0, 80),
        description: String(options.description || '').slice(0, 300),
        icon: String(options.icon || '⏱️').slice(0, 8),
        category,
        steps,
        createdAt: Number(options.createdAt) || now,
        updatedAt: Number(options.updatedAt) || now,
        stepCount: steps.length,
        estimatedDurationSeconds: computeRoutineDuration({ steps }),
        tags: Array.isArray(options.tags) ? options.tags.map(tag => String(tag)).slice(0, 12) : [],
        favorite: Boolean(options.favorite),
        builtIn: Boolean(options.builtIn)
    };
}

function getRoutineById(id) {
    return routines.find(routine => routine.id === id) || null;
}

function getUniqueRoutineName(baseName) {
    const base = String(baseName || 'Routine').trim().slice(0, 80) || 'Routine';
    let candidate = base;
    let counter = 2;
    while (routines.some(routine => routine.name === candidate)) {
        const suffix = ` (${counter})`;
        candidate = `${base.slice(0, 80 - suffix.length)}${suffix}`;
        counter += 1;
    }
    return candidate;
}

function addRoutine(routine) {
    const errors = validateRoutine(routine);
    if (errors.length > 0) {
        return { ok: false, errors, routine: null };
    }
    const normalized = createRoutine({ ...routine, updatedAt: Date.now() });
    if (routines.some(existing => existing.id === normalized.id)) {
        normalized.id = generateId();
    }
    routines.push(normalized);
    saveRoutines();
    return { ok: true, errors: [], routine: normalized };
}

function updateRoutine(id, changes) {
    const index = routines.findIndex(routine => routine.id === id);
    if (index === -1) {
        return { ok: false, errors: ['Routine not found.'], routine: null };
    }
    const existing = routines[index];
    const merged = {
        ...existing,
        ...changes,
        id,
        createdAt: existing.createdAt,
        builtIn: existing.builtIn,
        updatedAt: Date.now()
    };
    const errors = validateRoutine(merged);
    if (errors.length > 0) {
        return { ok: false, errors, routine: null };
    }
    const normalized = createRoutine(merged);
    routines[index] = normalized;
    saveRoutines();
    return { ok: true, errors: [], routine: normalized };
}

function duplicateRoutine(id) {
    const existing = getRoutineById(id);
    if (!existing) return null;
    const baseName = `${existing.name} (Copy)`;
    const copy = createRoutine({
        ...JSON.parse(JSON.stringify(existing)),
        id: generateId(),
        name: getUniqueRoutineName(baseName),
        steps: existing.steps.map(step => ({ ...JSON.parse(JSON.stringify(step)), id: generateId() })),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        builtIn: false
    });
    routines.push(copy);
    saveRoutines();
    return copy;
}

function deleteRoutine(id) {
    const index = routines.findIndex(routine => routine.id === id);
    if (index === -1) return false;
    // A running execution keeps its own snapshot, so deleting the library routine
    // never corrupts the active execution.
    routines.splice(index, 1);
    saveRoutines();
    return true;
}

function toggleFavorite(id) {
    const routine = getRoutineById(id);
    if (!routine) return false;
    routine.favorite = !routine.favorite;
    routine.updatedAt = Date.now();
    saveRoutines();
    return routine.favorite;
}

function reorderRoutineSteps(routineId, fromIndex, toIndex) {
    const routine = getRoutineById(routineId);
    if (!routine) return false;
    const steps = routine.steps;
    if (fromIndex < 0 || fromIndex >= steps.length || toIndex < 0 || toIndex >= steps.length) return false;
    const [moved] = steps.splice(fromIndex, 1);
    steps.splice(toIndex, 0, moved);
    routine.updatedAt = Date.now();
    routine.stepCount = routine.steps.length;
    routine.estimatedDurationSeconds = computeRoutineDuration(routine);
    saveRoutines();
    return true;
}

function saveRoutines() {
    try {
        localStorage.setItem(STORAGE_KEY_ROUTINES, JSON.stringify(routines));
    } catch (error) {
        console.log('Routines storage save error', error);
    }
}

function loadRoutines() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_ROUTINES);
        if (raw === null) {
            routines = getBuiltInRoutines();
            saveRoutines();
            return;
        }
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
            routines = getBuiltInRoutines();
            saveRoutines();
            return;
        }
        // Preserve an intentionally empty library. Built-in examples are only
        // seeded when storage is absent; deleted examples stay deleted.
        routines = parsed
            .filter(item => item && typeof item === 'object')
            .map(item => createRoutine(item));
    } catch (error) {
        console.log('Routines storage load error', error);
        routines = getBuiltInRoutines();
    }
}

function loadRoutineSettings() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_ROUTINE_SETTINGS);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                routineSettings = { ...routineSettings, ...parsed };
            }
        }
    } catch (error) {
        console.log('Routine settings load error', error);
    }
}

function saveRoutineSettings() {
    try {
        localStorage.setItem(STORAGE_KEY_ROUTINE_SETTINGS, JSON.stringify(routineSettings));
    } catch (error) {
        console.log('Routine settings save error', error);
    }
}

function getBuiltInRoutines() {
    const now = Date.now();
    return [
        createRoutine({
            id: 'routine-builtin-morning',
            name: 'Morning Reset',
            description: 'A gentle start: breathing, movement, and nourishment.',
            icon: '🌅',
            category: 'health',
            builtIn: true,
            createdAt: now,
            updatedAt: now,
            tags: ['morning', 'wellness'],
            steps: [
                {
                    id: 'routine-morning-breath', name: 'Breathing', category: 'health', type: ROUTINE_STEP_TYPE_BREATH,
                    durationSeconds: 5 * 60, description: 'Calm, guided breathing to start the day.',
                    preparationInstructions: 'Sit comfortably and follow the breathing guide.',
                    skippable: true, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-morning-stretch', name: 'Stretch', category: 'sport', type: ROUTINE_STEP_TYPE_STOPWATCH,
                    durationSeconds: 0, description: 'Light stretching to wake up the body.',
                    preparationInstructions: 'Stand and stretch your arms, legs and back. Finish when ready.',
                    skippable: true, transitionBehaviour: 'confirm'
                },
                {
                    id: 'routine-morning-breakfast', name: 'Breakfast', category: 'family', type: ROUTINE_STEP_TYPE_MANUAL,
                    durationSeconds: 0, description: 'Eat a nourishing breakfast.',
                    preparationInstructions: 'Prepare and eat breakfast without screens, then mark the step complete.',
                    skippable: false, transitionBehaviour: 'confirm'
                }
            ]
        }),
        createRoutine({
            id: 'routine-builtin-deep-work',
            name: 'Deep Work Session',
            description: 'Focus, break, focus, long break. The classic rhythm.',
            icon: '🎯',
            category: 'focus',
            builtIn: true,
            createdAt: now,
            updatedAt: now,
            tags: ['work', 'focus'],
            steps: [
                {
                    id: 'routine-deep-focus-1', name: 'Focus 25 min', category: 'focus', type: ROUTINE_STEP_TYPE_FOCUS,
                    durationSeconds: 25 * 60, description: 'Deep work block.',
                    skippable: false, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-deep-short', name: 'Short Break', category: 'focus', type: ROUTINE_STEP_TYPE_SHORT,
                    durationSeconds: 5 * 60, description: 'Step away from the screen.',
                    skippable: true, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-deep-focus-2', name: 'Focus 25 min', category: 'focus', type: ROUTINE_STEP_TYPE_FOCUS,
                    durationSeconds: 25 * 60, description: 'Second deep work block.',
                    skippable: false, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-deep-long', name: 'Long Break', category: 'focus', type: ROUTINE_STEP_TYPE_LONG,
                    durationSeconds: 15 * 60, description: 'Extended rest before continuing.',
                    skippable: true, transitionBehaviour: 'confirm'
                }
            ]
        }),
        createRoutine({
            id: 'routine-builtin-workout',
            name: 'Quick Workout',
            description: 'Warm-up, exercise, recovery and cooldown.',
            icon: '💪',
            category: 'sport',
            builtIn: true,
            createdAt: now,
            updatedAt: now,
            tags: ['sport', 'exercise'],
            steps: [
                {
                    id: 'routine-workout-warmup', name: 'Warm-up', category: 'sport', type: ROUTINE_STEP_TYPE_COUNTDOWN,
                    durationSeconds: 5 * 60, description: 'Light cardio to warm up.',
                    skippable: false, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-workout-exercise', name: 'Exercise', category: 'sport', type: ROUTINE_STEP_TYPE_STOPWATCH,
                    durationSeconds: 0, description: 'Main exercise block. Finish when done.',
                    skippable: true, transitionBehaviour: 'confirm'
                },
                {
                    id: 'routine-workout-recovery', name: 'Recovery', category: 'sport', type: ROUTINE_STEP_TYPE_COUNTDOWN,
                    durationSeconds: 3 * 60, description: 'Active recovery.',
                    skippable: true, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-workout-cooldown', name: 'Cooldown', category: 'health', type: ROUTINE_STEP_TYPE_BREATH,
                    durationSeconds: 3 * 60, description: 'Calm breathing to finish.',
                    skippable: true, transitionBehaviour: 'auto'
                }
            ]
        }),
        createRoutine({
            id: 'routine-builtin-cooking',
            name: 'Cooking Dinner',
            description: 'Prep, oven, cook and rest.',
            icon: '🍳',
            category: 'kitchen',
            builtIn: true,
            createdAt: now,
            updatedAt: now,
            tags: ['kitchen', 'cooking'],
            steps: [
                {
                    id: 'routine-cooking-prep', name: 'Preparation', category: 'kitchen', type: ROUTINE_STEP_TYPE_MANUAL,
                    durationSeconds: 0, description: 'Chop and prep ingredients.',
                    preparationInstructions: 'Gather and prep all ingredients before cooking.',
                    skippable: false, transitionBehaviour: 'confirm'
                },
                {
                    id: 'routine-cooking-preheat', name: 'Oven Preheat', category: 'kitchen', type: ROUTINE_STEP_TYPE_COUNTDOWN,
                    durationSeconds: 10 * 60, description: 'Preheat the oven.',
                    skippable: false, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-cooking-cook', name: 'Cooking', category: 'kitchen', type: ROUTINE_STEP_TYPE_COOKING,
                    durationSeconds: 30 * 60, description: 'Cook the main dish.',
                    preparationInstructions: 'Place dish in oven and set cook timer.',
                    skippable: true, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-cooking-rest', name: 'Resting', category: 'kitchen', type: ROUTINE_STEP_TYPE_COUNTDOWN,
                    durationSeconds: 10 * 60, description: 'Let the food rest before serving.',
                    skippable: true, transitionBehaviour: 'auto'
                }
            ]
        }),
        createRoutine({
            id: 'routine-builtin-evening',
            name: 'Evening Wind Down',
            description: 'Grounding, reading and bedtime prep.',
            icon: '🌙',
            category: 'health',
            builtIn: true,
            createdAt: now,
            updatedAt: now,
            tags: ['evening', 'sleep'],
            steps: [
                {
                    id: 'routine-evening-grounding', name: 'Grounding', category: 'health', type: ROUTINE_STEP_TYPE_GROUNDING,
                    durationSeconds: 5 * 60, description: '5-4-3-2-1 sensory grounding.',
                    skippable: true, transitionBehaviour: 'auto'
                },
                {
                    id: 'routine-evening-reading', name: 'Reading', category: 'family', type: ROUTINE_STEP_TYPE_STOPWATCH,
                    durationSeconds: 0, description: 'Read before bed.',
                    skippable: true, transitionBehaviour: 'confirm'
                },
                {
                    id: 'routine-evening-bedtime', name: 'Bedtime Prep', category: 'family', type: ROUTINE_STEP_TYPE_MANUAL,
                    durationSeconds: 0, description: 'Prepare for sleep.',
                    preparationInstructions: 'Dim lights and get ready for bed.',
                    skippable: false, transitionBehaviour: 'confirm'
                }
            ]
        })
    ];
}

// ==================== Routine Execution Engine ====================

function getActiveRoutineTimer() {
    if (!activeRoutine || !routineStepTimer) return null;
    if (routineStepTimer.routineExecutionId !== activeRoutine.executionId) return null;
    return routineStepTimer;
}

function getCurrentRoutineStep(execution = activeRoutine) {
    if (!execution || !execution.routineSnapshot) return null;
    return execution.routineSnapshot.steps?.[execution.currentStepIndex] || null;
}

function getRoutineStepElapsedSeconds(execution = activeRoutine, now = Date.now()) {
    if (!execution) return 0;
    const pausedMs = Number(execution.stepPausedDuration) || 0;
    const referenceNow = execution.isPaused && execution.stepPausedAt
        ? Math.min(now, Number(execution.stepPausedAt))
        : now;
    const start = Number(execution.stepStartTime) || referenceNow;
    const elapsedMs = Math.max(0, referenceNow - start - pausedMs);
    return Math.floor(elapsedMs / 1000);
}

function getRoutineOverallElapsedSeconds(execution = activeRoutine, now = Date.now()) {
    if (!execution) return 0;
    const recorded = (execution.stepResults || []).reduce((sum, item) => sum + (Number(item.durationSeconds) || 0), 0);
    if (execution.status === 'completed' || execution.awaitingTransition || execution.status === 'awaiting-transition') {
        return recorded;
    }
    const current = getCurrentRoutineStep(execution);
    if (!current) return recorded;
    return recorded + getRoutineStepElapsedSeconds(execution, now);
}

function syncRoutineStepCollections(execution = activeRoutine) {
    if (!execution) return;
    const results = Array.isArray(execution.stepResults) ? execution.stepResults : [];
    execution.stepResults = results;
    execution.completedSteps = results.filter(item => item.status === 'completed').map(item => item.stepId);
    execution.skippedSteps = results.filter(item => item.status === 'skipped').map(item => item.stepId);
    execution.stepDurations = results.map(item => ({ stepId: item.stepId, durationSeconds: item.durationSeconds }));
}

function buildRoutineStepTimerState(step, elapsedSeconds = 0) {
    const category = step.category || getStepCategoryForType(step.type);
    const mode = getStepModeForType(step.type);
    const state = createDefaultTimerState(category, mode);
    const variable = isVariableDurationStep(step);
    const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
    const elapsed = Math.max(0, Math.floor(elapsedSeconds));

    state.lastMode = mode;
    state.currentSessionDuration = planned;
    if (step.type === ROUTINE_STEP_TYPE_STOPWATCH) {
        state.timeLeft = elapsed;
    } else if (step.type === ROUTINE_STEP_TYPE_MANUAL) {
        state.timeLeft = 0;
    } else {
        state.timeLeft = Math.max(0, planned - elapsed);
    }
    state.sessionStartedAt = elapsed > 0 ? Date.now() - (elapsed * 1000) : null;
    state.elapsedFlowtime = 0;
    state.sessionInterruptions = 0;
    state.sessionPausedTime = 0;
    state.pauseStartTime = null;
    state.deadlineTarget = null;
    state.isOvertime = false;
    state.isIntervalRest = false;
    state.intervalPhase = 'work';
    state.currentCycle = 1;
    state.currentSet = 1;
    state.breathPhaseIndex = 0;
    state.breathTimeInPhase = 0;
    state.groundingStepIndex = 0;
    state.taskTitle = step.name || '';

    if (mode === 'countdown') {
        state.countdownPresetMins = Math.max(1, Math.ceil(planned / 60));
    } else if (mode === 'cooking') {
        state.cookingName = step.name || 'Routine Step';
        state.cookingDurationMins = Math.max(1, Math.ceil(planned / 60));
    } else if (mode === 'turns') {
        state.turnDuration = Math.max(1, Math.ceil(planned / 60));
    } else if (isIntervalMode(mode)) {
        state.intervalWorkTime = planned;
        state.intervalRestTime = 0;
        state.totalIntervalCycles = 1;
        state.intervalSets = 1;
        state.intervalSetPause = 0;
        state.currentCycle = 1;
        state.currentSet = 1;
        state.intervalPhase = 'work';
        state.isIntervalRest = false;
        state.intervalExercises = [];
    } else if (mode === 'breath') {
        state.breathSession = step.config?.breathSession || 'micro';
    }
    return state;
}

function createRoutineStepTimer(step, elapsedSeconds = 0) {
    if (!activeRoutine) return null;
    if (routineStepTimer && routineStepTimer.run) routineStepTimer.run = null;
    const category = step.category || getStepCategoryForType(step.type);
    const timer = {
        id: `routine-step-${activeRoutine.executionId}`,
        name: step.name || 'Routine Step',
        category,
        state: buildRoutineStepTimerState(step, elapsedSeconds),
        run: null,
        isRoutineTimer: true,
        routineId: activeRoutine.routineId,
        routineExecutionId: activeRoutine.executionId,
        routineStepId: step.id,
        routineStepType: step.type
    };
    routineStepTimer = timer;
    activeRoutine.timerId = timer.id;
    return timer;
}

function startRoutineStepTimer(step, elapsedSeconds = 0) {
    if (!activeRoutine) return null;
    const timer = createRoutineStepTimer(step, elapsedSeconds);
    if (!timer) return null;
    if (step.type !== ROUTINE_STEP_TYPE_MANUAL) {
        startTimerRun(timer, {
            silent: true,
            routineId: activeRoutine.routineId,
            executionId: activeRoutine.executionId
        });
    }
    return timer;
}

function beginRoutineStep(stepIndex, options = {}) {
    if (!activeRoutine) return false;
    const routine = activeRoutine.routineSnapshot;
    const step = routine.steps?.[stepIndex];
    if (!step) return false;
    const now = Date.now();
    const startTime = Number(options.startTime) || now;

    activeRoutine.currentStepIndex = stepIndex;
    activeRoutine.stepStartTime = startTime;
    activeRoutine.stepPausedAt = null;
    activeRoutine.stepPausedDuration = Number(options.pausedDuration) || 0;
    activeRoutine.isPaused = false;
    activeRoutine.isRunning = true;
    activeRoutine.status = 'running';
    activeRoutine.awaitingTransition = false;
    activeRoutine.stepResults = (activeRoutine.stepResults || []).slice(0, stepIndex);
    syncRoutineStepCollections(activeRoutine);

    if (routineStepTimer) {
        routineStepTimer.run = null;
        routineStepTimer = null;
    }
    startRoutineStepTimer(step, Number(options.elapsedSeconds) || 0);

    saveRoutineExecutionState();
    updateRoutineExecutionUI();
    updateActiveTimerBanner();
    updateActiveTimersBadge();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    startTickerLoop();
    if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();

    if (options.silent !== true && step.sound !== false && routineSettings.playStepSound) {
        playFeedback('start');
    }
    return true;
}

function startRoutineStep(stepIndex, options = {}) {
    return beginRoutineStep(stepIndex, options);
}

function startRoutine(routineOrId) {
    const source = typeof routineOrId === 'string'
        ? getRoutineById(routineOrId)
        : routineOrId;
    if (!source) return { ok: false, errors: ['Routine not found.'] };
    const errors = validateRoutine(source);
    if (errors.length > 0) return { ok: false, errors };

    if (activeRoutine && activeRoutine.status !== 'completed') {
        stopRoutine({ skipConfirm: true, fromStart: true });
    } else if (activeRoutine) {
        clearCompletedRoutineState();
    }

    const snapshot = createRoutine(JSON.parse(JSON.stringify(source)));
    const now = Date.now();
    activeRoutine = {
        executionId: `exec-${generateId()}`,
        routineId: source.id || snapshot.id,
        routineSnapshot: snapshot,
        currentStepIndex: 0,
        stepStartTime: now,
        stepPausedAt: null,
        stepPausedDuration: 0,
        isPaused: false,
        isRunning: true,
        status: 'running',
        awaitingTransition: false,
        startedAt: now,
        completedAt: null,
        timerId: null,
        stepResults: [],
        completedSteps: [],
        skippedSteps: [],
        stepDurations: [],
        executionRecorded: false
    };
    syncRoutineStepCollections(activeRoutine);
    startRoutineStep(0);
    return { ok: true, errors: [], routine: snapshot };
}

function pauseRoutine() {
    if (!activeRoutine || activeRoutine.status !== 'running' || activeRoutine.isPaused || activeRoutine.awaitingTransition) {
        return false;
    }
    const now = Date.now();
    const timer = getActiveRoutineTimer();
    if (timer && timer.run) {
        syncTimerClock(timer, now);
        pauseTimerRun(timer, { silent: true });
    }
    activeRoutine.isPaused = true;
    activeRoutine.isRunning = false;
    activeRoutine.status = 'paused';
    activeRoutine.stepPausedAt = now;
    saveRoutineExecutionState();
    updateRoutineExecutionUI();
    updateActiveTimerBanner();
    updateActiveTimersBadge();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
    return true;
}

function resumeRoutine() {
    if (!activeRoutine || activeRoutine.status !== 'paused' || !activeRoutine.isPaused) return false;
    const step = getCurrentRoutineStep();
    if (!step) return false;
    const now = Date.now();
    if (activeRoutine.stepPausedAt) {
        activeRoutine.stepPausedDuration = (Number(activeRoutine.stepPausedDuration) || 0) + Math.max(0, now - activeRoutine.stepPausedAt);
        activeRoutine.stepPausedAt = null;
    }
    activeRoutine.isPaused = false;
    activeRoutine.isRunning = true;
    activeRoutine.status = 'running';
    activeRoutine.awaitingTransition = false;

    const variable = isVariableDurationStep(step);
    const elapsed = getRoutineStepElapsedSeconds(activeRoutine, now);
    if (!routineStepTimer) {
        if (variable && step.type === ROUTINE_STEP_TYPE_STOPWATCH) {
            startRoutineStepTimer(step, elapsed);
        } else if (step.type !== ROUTINE_STEP_TYPE_MANUAL) {
            startRoutineStepTimer(step, elapsed);
        } else {
            createRoutineStepTimer(step, 0);
        }
    } else if (step.type !== ROUTINE_STEP_TYPE_MANUAL) {
        // Paused timers keep their remaining (or elapsed) seconds in state.timeLeft.
        startTimerRun(routineStepTimer, {
            silent: true,
            routineId: activeRoutine.routineId,
            executionId: activeRoutine.executionId
        });
    }

    saveRoutineExecutionState();
    updateRoutineExecutionUI();
    updateActiveTimerBanner();
    updateActiveTimersBadge();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    startTickerLoop();
    if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
    return true;
}

function clearCompletedRoutineState() {
    if (routineStepTimer) {
        routineStepTimer.run = null;
        routineStepTimer = null;
    }
    activeRoutine = null;
    saveRoutineExecutionState();
    updateRoutineExecutionUI();
    updateActiveTimerBanner();
    updateActiveTimersBadge();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
}

function stopRoutine(options = {}) {
    if (!activeRoutine) return false;
    if (activeRoutine.status === 'completed') {
        clearCompletedRoutineState();
        return true;
    }
    if (!options.skipConfirm && !options.fromStart && typeof window !== 'undefined' && typeof window.confirm === 'function') {
        if (!window.confirm('Stop this routine? Any in-progress step will be cancelled.')) {
            return false;
        }
    }
    const execution = activeRoutine;
    execution.completedAt = Date.now();
    if (routineStepTimer) {
        if (routineStepTimer.run) syncTimerClock(routineStepTimer, execution.completedAt);
        routineStepTimer.run = null;
    }
    recordRoutineExecution(execution, 'interrupted');
    activeRoutine = null;
    routineStepTimer = null;
    saveRoutineExecutionState();
    updateRoutineExecutionUI();
    updateActiveTimerBanner();
    updateActiveTimersBadge();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
    return true;
}

function shouldWaitForConfirmationAfterStep(step) {
    return step?.transitionBehaviour === 'confirm' || routineSettings.autoAdvance === false;
}

function advanceRoutineAfterStep() {
    if (!activeRoutine) return false;
    const routine = activeRoutine.routineSnapshot;
    const nextIndex = activeRoutine.currentStepIndex + 1;
    activeRoutine.awaitingTransition = false;
    if (nextIndex >= routine.steps.length) {
        completeRoutine();
        return true;
    }
    return beginRoutineStep(nextIndex);
}

function completeCurrentRoutineStep(options = {}) {
    if (!activeRoutine || activeRoutine.status === 'completed' || activeRoutine.awaitingTransition) return false;
    const step = getCurrentRoutineStep();
    if (!step) return false;

    const now = Date.now();
    const elapsed = getRoutineStepElapsedSeconds(activeRoutine, now);
    const variable = isVariableDurationStep(step);
    const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
    const durationSeconds = variable ? Math.max(0, elapsed) : planned;

    if (routineStepTimer) {
        if (routineStepTimer.run) syncTimerClock(routineStepTimer, now);
        routineStepTimer.run = null;
    }

    activeRoutine.stepResults.push({
        stepIndex: activeRoutine.currentStepIndex,
        stepId: step.id,
        name: step.name,
        type: step.type,
        category: step.category || activeRoutine.routineSnapshot.category || 'focus',
        plannedDurationSeconds: planned,
        durationSeconds,
        status: 'completed',
        completedAt: now
    });
    syncRoutineStepCollections(activeRoutine);

    if (options.silent !== true) {
        if (step.sound !== false && routineSettings.playStepSound) playFeedback('completion');
        if (step.notification !== false && routineSettings.showStepNotification) {
            showNotification(`Step complete: ${step.name}`);
        }
    }

    const nextIndex = activeRoutine.currentStepIndex + 1;
    if (nextIndex >= activeRoutine.routineSnapshot.steps.length) {
        activeRoutine.isRunning = false;
        completeRoutine();
        return true;
    }

    if (shouldWaitForConfirmationAfterStep(step)) {
        activeRoutine.awaitingTransition = true;
        activeRoutine.isRunning = false;
        activeRoutine.isPaused = false;
        activeRoutine.status = 'awaiting-transition';
        activeRoutine.stepPausedAt = null;
        saveRoutineExecutionState();
        updateRoutineExecutionUI();
        updateActiveTimerBanner();
        updateActiveTimersBadge();
        if (currentView === 'timers') renderActiveTimersDashboard(true);
        if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
        return true;
    }

    advanceRoutineAfterStep();
    return true;
}

function continueRoutine() {
    if (!activeRoutine) return false;
    if (activeRoutine.awaitingTransition) {
        return advanceRoutineAfterStep();
    }
    const step = getCurrentRoutineStep();
    if (step && isVariableDurationStep(step)) {
        return completeCurrentRoutineStep();
    }
    return false;
}

function skipCurrentRoutineStep() {
    if (!activeRoutine || activeRoutine.status === 'completed' || activeRoutine.awaitingTransition) return false;
    if (!routineSettings.allowSkip) return false;
    const step = getCurrentRoutineStep();
    if (!step || !step.skippable) return false;

    const now = Date.now();
    const elapsed = getRoutineStepElapsedSeconds(activeRoutine, now);
    const variable = isVariableDurationStep(step);
    const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
    if (routineStepTimer) {
        if (routineStepTimer.run) syncTimerClock(routineStepTimer, now);
        routineStepTimer.run = null;
    }
    activeRoutine.stepResults.push({
        stepIndex: activeRoutine.currentStepIndex,
        stepId: step.id,
        name: step.name,
        type: step.type,
        category: step.category || activeRoutine.routineSnapshot.category || 'focus',
        plannedDurationSeconds: planned,
        durationSeconds: variable ? Math.max(0, elapsed) : Math.min(planned, Math.max(0, elapsed)),
        status: 'skipped',
        completedAt: now
    });
    syncRoutineStepCollections(activeRoutine);
    activeRoutine.isPaused = false;
    activeRoutine.isRunning = false;
    activeRoutine.stepPausedAt = null;

    const nextIndex = activeRoutine.currentStepIndex + 1;
    activeRoutine.awaitingTransition = false;
    if (nextIndex >= activeRoutine.routineSnapshot.steps.length) {
        completeRoutine();
        return true;
    }
    return beginRoutineStep(nextIndex);
}

function restartCurrentRoutineStep() {
    if (!activeRoutine || activeRoutine.status === 'completed') return false;
    if (!routineSettings.allowRestart) return false;
    return beginRoutineStep(activeRoutine.currentStepIndex, { silent: true });
}

function previousRoutineStep() {
    if (!activeRoutine || activeRoutine.status === 'completed') return false;
    if (activeRoutine.currentStepIndex <= 0) return false;
    const targetIndex = activeRoutine.currentStepIndex - 1;
    return beginRoutineStep(targetIndex, { silent: true });
}

function completeRoutine() {
    if (!activeRoutine || activeRoutine.status === 'completed') return false;
    const execution = activeRoutine;
    execution.completedAt = execution.completedAt || Date.now();
    execution.isRunning = false;
    execution.isPaused = false;
    execution.awaitingTransition = false;
    execution.status = 'completed';
    execution.stepPausedAt = null;
    if (routineStepTimer) {
        routineStepTimer.run = null;
        routineStepTimer = null;
    }
    recordRoutineExecution(execution, 'completed');
    saveRoutineExecutionState();
    updateRoutineExecutionUI();
    updateActiveTimerBanner();
    updateActiveTimersBadge();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
    return true;
}

function recordRoutineExecution(execution, status) {
    if (!execution) return null;
    if (execution.executionRecorded) return null;
    if (history.some(entry => entry && entry.type === 'routine' && entry.executionId === execution.executionId)) {
        execution.executionRecorded = true;
        return null;
    }
    const routine = execution.routineSnapshot;
    if (!routine) return null;

    const steps = (execution.stepResults || []).map((item, index) => ({
        stepIndex: Number.isInteger(item.stepIndex) ? item.stepIndex : index,
        stepId: item.stepId,
        name: item.name,
        type: item.type,
        category: item.category,
        plannedDurationSeconds: Math.max(0, Number(item.plannedDurationSeconds) || 0),
        durationSeconds: Math.max(0, Number(item.durationSeconds) || 0),
        status: item.status || 'completed',
        completedAt: item.completedAt || execution.completedAt || Date.now()
    }));

    if (status !== 'completed' && !execution.awaitingTransition) {
        const currentStep = getCurrentRoutineStep(execution);
        const alreadyRecorded = steps.some(item => item.stepIndex === execution.currentStepIndex);
        if (currentStep && !alreadyRecorded) {
            const variable = isVariableDurationStep(currentStep);
            steps.push({
                stepIndex: execution.currentStepIndex,
                stepId: currentStep.id,
                name: currentStep.name,
                type: currentStep.type,
                category: currentStep.category || routine.category || 'focus',
                plannedDurationSeconds: variable ? 0 : Math.max(1, parseInt(currentStep.durationSeconds, 10) || 1),
                durationSeconds: Math.max(0, getRoutineStepElapsedSeconds(execution, execution.completedAt || Date.now())),
                status: 'interrupted',
                completedAt: execution.completedAt || Date.now()
            });
        }
    }

    const totalSeconds = steps.reduce((sum, item) => sum + (Number(item.durationSeconds) || 0), 0);
    let entryId = Date.now();
    while (history.some(item => Number(item.id) === entryId)) entryId += 1;
    const completedAt = execution.completedAt || Date.now();

    const entry = {
        id: entryId,
        task: `Routine: ${routine.name}`,
        date: new Date(completedAt).toLocaleString(),
        duration: Math.round(totalSeconds / 60),
        durationSeconds: Math.max(0, totalSeconds),
        interruptions: 0,
        pausedTime: 0,
        type: 'routine',
        executionId: execution.executionId,
        routineId: routine.id,
        routineName: routine.name,
        routineIcon: routine.icon || '⏱️',
        routineCategory: routine.category || 'focus',
        status,
        startedAt: execution.startedAt,
        completedAt,
        steps
    };

    execution.executionRecorded = true;
    history.unshift(entry);
    localStorage.setItem('pomodoroHistory', JSON.stringify(history));
    renderHistory();

    recordTimerCompletion({
        source: 'routine',
        category: routine.category || 'focus',
        mode: 'routine',
        name: `Routine: ${routine.name}`,
        durationSeconds: totalSeconds
    });
    return entry;
}

// ==================== Routine Execution UI ====================

function updateRoutineExecutionUI() {
    const panel = document.getElementById('routines-execution-panel');
    if (!panel) return;
    if (!activeRoutine || !activeRoutine.routineSnapshot) {
        panel.classList.add('hidden');
        const completeMessage = document.getElementById('exec-complete-message');
        if (completeMessage) completeMessage.classList.add('hidden');
        return;
    }

    const routine = activeRoutine.routineSnapshot;
    const totalSteps = routine.steps.length;
    const step = getCurrentRoutineStep();
    const now = Date.now();
    const completed = activeRoutine.status === 'completed';
    const awaiting = Boolean(activeRoutine.awaitingTransition) || activeRoutine.status === 'awaiting-transition';
    const paused = Boolean(activeRoutine.isPaused) || activeRoutine.status === 'paused';
    const variable = isVariableDurationStep(step);

    const stepElapsed = awaiting || completed ? 0 : getRoutineStepElapsedSeconds(activeRoutine, now);
    const planned = variable ? 0 : Math.max(1, parseInt(step?.durationSeconds, 10) || 1);
    const stepRemaining = completed ? 0 : awaiting ? 0 : (variable ? stepElapsed : Math.max(0, planned - stepElapsed));
    let stepFraction = 0;
    if (completed) {
        stepFraction = 1;
    } else if (awaiting) {
        stepFraction = 1;
    } else if (!variable && planned > 0) {
        stepFraction = Math.min(1, Math.max(0, (planned - stepRemaining) / planned));
    }
    const overallElapsed = getRoutineOverallElapsedSeconds(activeRoutine, now);

    let finishedSteps = (activeRoutine.stepResults || []).length;
    if (completed) finishedSteps = totalSteps;
    const currentFraction = (completed || awaiting) ? 0 : stepFraction;
    const overallFraction = totalSteps > 0
        ? Math.min(1, Math.max(0, (finishedSteps + currentFraction) / totalSteps))
        : 0;

    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    const setWidth = (id, pct) => {
        const el = document.getElementById(id);
        if (el) el.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    };

    setText('exec-routine-name', routine.name);
    setText('exec-routine-desc', routine.description || '');
    setText('exec-step-number', `${Math.min(activeRoutine.currentStepIndex + 1, totalSteps)} / ${totalSteps}`);
    setText('exec-progress-pct', `${Math.round(overallFraction * 100)}%`);
    setWidth('exec-progress-fill', overallFraction * 100);
    const overallBar = panel.querySelector('.routines-exec-progress .routines-exec-bar');
    if (overallBar) overallBar.setAttribute('aria-valuenow', String(Math.round(overallFraction * 100)));
    setText('exec-step-progress-pct', `${Math.round(stepFraction * 100)}%`);
    setWidth('exec-step-progress-fill', stepFraction * 100);
    const stepBar = panel.querySelector('.routines-exec-step-progress .routines-exec-bar');
    if (stepBar) stepBar.setAttribute('aria-valuenow', String(Math.round(stepFraction * 100)));

    const categoryLabel = CATEGORY_META[step?.category]?.label || step?.category || '';
    const typeLabel = getStepTypeLabel(step?.type || '');
    setText('exec-current-step-category', `${categoryLabel} · ${typeLabel}`);
    setText('exec-current-step-name', step?.name || '');
    setText('exec-current-step-description', step?.description || '');
    const instructionText = awaiting
        ? (step?.completionInstructions || step?.preparationInstructions || '')
        : (step?.preparationInstructions || '');
    const instructionsEl = document.getElementById('exec-current-step-instructions');
    if (instructionsEl) {
        instructionsEl.textContent = instructionText;
        instructionsEl.classList.toggle('hidden', !instructionText);
    }

    const timerEl = document.getElementById('exec-step-timer-display');
    if (timerEl) {
        let displaySeconds = stepRemaining;
        if (awaiting) {
            if (variable) {
                const result = (activeRoutine.stepResults || []).find(item => item.stepIndex === activeRoutine.currentStepIndex);
                displaySeconds = result ? Math.max(0, Number(result.durationSeconds) || 0) : 0;
            } else {
                displaySeconds = 0;
            }
        } else if (completed) {
            displaySeconds = variable ? overallElapsed : 0;
        }
        timerEl.textContent = formatTime(displaySeconds);
        timerEl.classList.toggle('awaiting', awaiting);
        timerEl.classList.toggle('paused', paused);
    }
    setText('exec-timer-mode-label', completed ? 'Routine complete' : awaiting ? 'Step complete' : variable ? 'Elapsed (open-ended)' : 'Remaining');

    const statusBadge = document.getElementById('exec-status-badge');
    if (statusBadge) {
        let statusLabel = 'Running';
        let statusClass = 'running';
        if (completed) {
            statusLabel = 'Completed';
            statusClass = 'completed';
        } else if (awaiting) {
            statusLabel = 'Step complete';
            statusClass = 'awaiting';
        } else if (paused) {
            statusLabel = 'Paused';
            statusClass = 'paused';
        }
        statusBadge.textContent = statusLabel;
        statusBadge.className = `routines-exec-status ${statusClass}`;
    }

    const transitionNotice = document.getElementById('exec-transition-notice');
    if (transitionNotice) {
        const nextStepForNotice = routine.steps[activeRoutine.currentStepIndex + 1];
        const showNotice = awaiting && !completed && Boolean(nextStepForNotice);
        transitionNotice.classList.toggle('hidden', !showNotice);
        if (showNotice) {
            transitionNotice.textContent = `Step complete. Continue when you are ready for "${nextStepForNotice.name}".`;
        }
    }

    const nextStep = routine.steps[activeRoutine.currentStepIndex + 1];
    const nextWrap = document.getElementById('exec-next-step');
    if (nextWrap) {
        if (nextStep && !completed) {
            nextWrap.classList.remove('hidden');
            setText('exec-next-step-name', nextStep.name);
            const nextDuration = isVariableDurationStep(nextStep)
                ? 'open-ended'
                : formatDurationSeconds(nextStep.durationSeconds);
            setText('exec-next-step-meta', `${getStepTypeLabel(nextStep.type)} · ${nextDuration}`);
        } else {
            nextWrap.classList.add('hidden');
        }
    }

    let remainingEstimate = 0;
    let openEndedCount = 0;
    if (!completed && !awaiting) {
        if (step) {
            if (variable) openEndedCount += 1;
            else remainingEstimate += stepRemaining;
        }
        for (let index = activeRoutine.currentStepIndex + 1; index < totalSteps; index += 1) {
            const futureStep = routine.steps[index];
            if (isVariableDurationStep(futureStep)) openEndedCount += 1;
            else remainingEstimate += Math.max(0, parseInt(futureStep.durationSeconds, 10) || 0);
        }
    } else if (!completed && awaiting) {
        for (let index = activeRoutine.currentStepIndex + 1; index < totalSteps; index += 1) {
            const futureStep = routine.steps[index];
            if (isVariableDurationStep(futureStep)) openEndedCount += 1;
            else remainingEstimate += Math.max(0, parseInt(futureStep.durationSeconds, 10) || 0);
        }
    }
    const estimateEl = document.getElementById('exec-estimated-remaining');
    if (estimateEl) {
        if (completed) {
            estimateEl.textContent = 'Estimated remaining: 00:00';
        } else if (remainingEstimate > 0 && openEndedCount > 0) {
            estimateEl.textContent = `Estimated remaining: ~${formatDurationSeconds(remainingEstimate)} plus ${openEndedCount} open-ended step${openEndedCount === 1 ? '' : 's'}`;
        } else if (remainingEstimate > 0) {
            estimateEl.textContent = `Estimated remaining: ~${formatDurationSeconds(remainingEstimate)}`;
        } else if (openEndedCount > 0) {
            estimateEl.textContent = `Estimated remaining: ${openEndedCount} open-ended step${openEndedCount === 1 ? '' : 's'}`;
        } else {
            estimateEl.textContent = 'Estimated remaining: 00:00';
        }
    }
    setText('exec-overall-elapsed', `Elapsed: ${formatDurationSeconds(overallElapsed)}`);

    const actionsEl = document.getElementById('exec-actions');
    const completeMessage = document.getElementById('exec-complete-message');
    if (actionsEl) actionsEl.classList.toggle('hidden', completed);
    if (completeMessage) completeMessage.classList.toggle('hidden', !completed);

    if (completed) {
        const totalSeconds = overallElapsed;
        const completedCount = (activeRoutine.stepResults || []).filter(item => item.status === 'completed').length;
        const skippedCount = (activeRoutine.stepResults || []).filter(item => item.status === 'skipped').length;
        setText('exec-complete-detail', `You finished "${routine.name}" in ${formatDurationSeconds(totalSeconds)}.`);
        const statsEl = document.getElementById('exec-complete-stats');
        if (statsEl) {
            statsEl.innerHTML = `
                <span class="routine-complete-stat"><strong>${completedCount}</strong> completed</span>
                <span class="routine-complete-stat"><strong>${skippedCount}</strong> skipped</span>
                <span class="routine-complete-stat"><strong>${formatDurationSeconds(totalSeconds)}</strong> total</span>
            `;
        }
    }

    const toggleBtn = document.getElementById('exec-toggle-btn');
    if (toggleBtn) {
        const hideToggle = completed || awaiting;
        toggleBtn.classList.toggle('hidden', hideToggle);
        toggleBtn.textContent = paused ? 'Resume' : 'Pause';
        toggleBtn.disabled = hideToggle;
    }
    const completeBtn = document.getElementById('exec-complete-btn');
    if (completeBtn) {
        let label = '';
        if (awaiting) label = 'Continue';
        else if (!completed && step?.type === ROUTINE_STEP_TYPE_STOPWATCH) label = 'Finish Step';
        else if (!completed && step?.type === ROUTINE_STEP_TYPE_MANUAL) label = 'Complete Step';
        completeBtn.classList.toggle('hidden', !label);
        completeBtn.textContent = label;
        completeBtn.disabled = !label;
    }
    const skipBtn = document.getElementById('exec-skip-btn');
    if (skipBtn) {
        const canSkip = !completed && !awaiting && Boolean(step?.skippable) && routineSettings.allowSkip;
        skipBtn.disabled = !canSkip;
        skipBtn.classList.toggle('hidden', completed);
        skipBtn.title = !routineSettings.allowSkip
            ? 'Skipping is disabled in routine settings'
            : (step && !step.skippable ? 'This step is not skippable' : 'Skip this step');
    }
    const restartBtn = document.getElementById('exec-restart-btn');
    if (restartBtn) {
        restartBtn.disabled = completed || !routineSettings.allowRestart;
        restartBtn.classList.toggle('hidden', completed);
    }
    const prevBtn = document.getElementById('exec-prev-btn');
    if (prevBtn) {
        prevBtn.disabled = completed || activeRoutine.currentStepIndex <= 0;
        prevBtn.classList.toggle('hidden', completed);
    }
    const stopBtn = document.getElementById('exec-stop-btn');
    if (stopBtn) stopBtn.classList.toggle('hidden', completed);
}

function showRoutineCompletionScreen() {
    updateRoutineExecutionUI();
}

function hideRoutineCompletionScreen() {
    updateRoutineExecutionUI();
}

// ==================== Persistence: Routine Execution State ====================

function saveRoutineExecutionState() {
    try {
        if (!activeRoutine || activeRoutine.status === 'completed') {
            localStorage.removeItem(STORAGE_KEY_ACTIVE_ROUTINE);
            return;
        }
        localStorage.setItem(STORAGE_KEY_ACTIVE_ROUTINE, JSON.stringify(activeRoutine));
    } catch (error) {
        console.log('Routine execution storage save error', error);
    }
}

function restoreRoutineExecutionState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_ACTIVE_ROUTINE);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.routineSnapshot || !Array.isArray(parsed.routineSnapshot.steps) || parsed.routineSnapshot.steps.length === 0) {
            localStorage.removeItem(STORAGE_KEY_ACTIVE_ROUTINE);
            activeRoutine = null;
            routineStepTimer = null;
            return;
        }
        if (parsed.status === 'completed') {
            localStorage.removeItem(STORAGE_KEY_ACTIVE_ROUTINE);
            activeRoutine = null;
            routineStepTimer = null;
            return;
        }

        // The snapshot is authoritative, even if the library routine was edited or deleted.
        const snapshot = createRoutine(parsed.routineSnapshot);
        parsed.routineSnapshot = snapshot;
        parsed.executionId = parsed.executionId || `exec-${generateId()}`;
        parsed.routineId = parsed.routineId || snapshot.id;
        parsed.currentStepIndex = Math.max(0, Math.min(snapshot.steps.length - 1, parseInt(parsed.currentStepIndex, 10) || 0));
        parsed.stepStartTime = Number(parsed.stepStartTime) || Date.now();
        parsed.stepPausedAt = parsed.stepPausedAt ? Number(parsed.stepPausedAt) : null;
        parsed.stepPausedDuration = Number(parsed.stepPausedDuration) || 0;
        parsed.stepResults = Array.isArray(parsed.stepResults) ? parsed.stepResults : [];
        parsed.completedSteps = Array.isArray(parsed.completedSteps) ? parsed.completedSteps : [];
        parsed.skippedSteps = Array.isArray(parsed.skippedSteps) ? parsed.skippedSteps : [];
        parsed.stepDurations = Array.isArray(parsed.stepDurations) ? parsed.stepDurations : [];
        parsed.executionRecorded = Boolean(parsed.executionRecorded);
        parsed.startedAt = Number(parsed.startedAt) || parsed.stepStartTime;
        parsed.completedAt = parsed.completedAt ? Number(parsed.completedAt) : null;
        syncRoutineStepCollections(parsed);
        activeRoutine = parsed;
        routineStepTimer = null;

        const now = Date.now();
        const awaiting = Boolean(parsed.awaitingTransition) || parsed.status === 'awaiting-transition';
        const paused = Boolean(parsed.isPaused) || parsed.status === 'paused';

        if (awaiting) {
            const step = snapshot.steps[parsed.currentStepIndex];
            const existing = parsed.stepResults.find(item => item.stepIndex === parsed.currentStepIndex)
                || parsed.stepResults.find(item => item.stepId === step.id);
            if (!existing) {
                const variable = isVariableDurationStep(step);
                const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
                parsed.stepResults.push({
                    stepIndex: parsed.currentStepIndex,
                    stepId: step.id,
                    name: step.name,
                    type: step.type,
                    category: step.category || snapshot.category || 'focus',
                    plannedDurationSeconds: planned,
                    durationSeconds: variable ? 0 : planned,
                    status: 'completed',
                    completedAt: parsed.stepStartTime + (Number(parsed.stepPausedDuration) || 0) + (planned * 1000)
                });
                syncRoutineStepCollections(parsed);
            }
            parsed.awaitingTransition = true;
            parsed.isRunning = false;
            parsed.isPaused = false;
            parsed.status = 'awaiting-transition';
            parsed.stepPausedAt = null;
            createRoutineStepTimer(step, isVariableDurationStep(step) ? (existing?.durationSeconds || 0) : (parseInt(step.durationSeconds, 10) || 0));
            if (routineStepTimer) routineStepTimer.run = null;
            saveRoutineExecutionState();
            updateRoutineExecutionUI();
            updateActiveTimerBanner();
            updateActiveTimersBadge();
            if (currentView === 'timers') renderActiveTimersDashboard(true);
            if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
            return;
        }

        if (paused) {
            const step = snapshot.steps[parsed.currentStepIndex];
            const variable = isVariableDurationStep(step);
            const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
            if (!parsed.stepPausedAt) parsed.stepPausedAt = now;
            parsed.isPaused = true;
            parsed.isRunning = false;
            parsed.status = 'paused';
            const elapsed = getRoutineStepElapsedSeconds(parsed, now);
            const safeElapsed = variable ? elapsed : Math.min(elapsed, Math.max(0, planned - 1));
            createRoutineStepTimer(step, safeElapsed);
            if (routineStepTimer) routineStepTimer.run = null;
            saveRoutineExecutionState();
            updateRoutineExecutionUI();
            updateActiveTimerBanner();
            updateActiveTimersBadge();
            if (currentView === 'timers') renderActiveTimersDashboard(true);
            if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
            return;
        }

        // Running execution: advance through any timed steps that expired while the
        // page was closed, respecting auto-advance and confirm transitions.
        let index = parsed.currentStepIndex;
        let cursorTime = parsed.stepStartTime;
        let finalState = 'running';
        while (index < snapshot.steps.length) {
            const step = snapshot.steps[index];
            const variable = isVariableDurationStep(step);
            const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
            const stepStart = index === parsed.currentStepIndex ? parsed.stepStartTime : cursorTime;
            const pausedDuration = index === parsed.currentStepIndex ? parsed.stepPausedDuration : 0;

            if (variable) {
                parsed.currentStepIndex = index;
                parsed.stepStartTime = stepStart;
                parsed.stepPausedDuration = pausedDuration;
                parsed.stepPausedAt = null;
                parsed.isPaused = false;
                parsed.isRunning = true;
                parsed.status = 'running';
                parsed.awaitingTransition = false;
                parsed.stepResults = parsed.stepResults.slice(0, index);
                syncRoutineStepCollections(parsed);
                const elapsed = Math.max(0, Math.floor((now - stepStart - pausedDuration) / 1000));
                startRoutineStepTimer(step, elapsed);
                finalState = 'running';
                break;
            }

            const endTime = stepStart + pausedDuration + (planned * 1000);
            if (endTime <= now) {
                parsed.currentStepIndex = index;
                const existingIndex = parsed.stepResults.findIndex(item => item.stepIndex === index);
                const result = {
                    stepIndex: index,
                    stepId: step.id,
                    name: step.name,
                    type: step.type,
                    category: step.category || snapshot.category || 'focus',
                    plannedDurationSeconds: planned,
                    durationSeconds: planned,
                    status: 'completed',
                    completedAt: endTime
                };
                if (existingIndex >= 0) parsed.stepResults[existingIndex] = result;
                else parsed.stepResults.push(result);
                syncRoutineStepCollections(parsed);
                cursorTime = endTime;

                if (shouldWaitForConfirmationAfterStep(step) && index + 1 < snapshot.steps.length) {
                    parsed.awaitingTransition = true;
                    parsed.isRunning = false;
                    parsed.isPaused = false;
                    parsed.status = 'awaiting-transition';
                    parsed.stepPausedAt = null;
                    createRoutineStepTimer(step, planned);
                    if (routineStepTimer) routineStepTimer.run = null;
                    finalState = 'awaiting';
                    break;
                }

                index += 1;
                if (index >= snapshot.steps.length) {
                    parsed.currentStepIndex = snapshot.steps.length - 1;
                    parsed.status = 'completed';
                    parsed.isRunning = false;
                    parsed.awaitingTransition = false;
                    parsed.completedAt = endTime;
                    finalState = 'completed';
                    break;
                }
                continue;
            }

            parsed.currentStepIndex = index;
            parsed.stepStartTime = stepStart;
            parsed.stepPausedDuration = pausedDuration;
            parsed.stepPausedAt = null;
            parsed.isPaused = false;
            parsed.isRunning = true;
            parsed.status = 'running';
            parsed.awaitingTransition = false;
            parsed.stepResults = parsed.stepResults.slice(0, index);
            syncRoutineStepCollections(parsed);
            const elapsed = Math.max(0, Math.floor((now - stepStart - pausedDuration) / 1000));
            startRoutineStepTimer(step, elapsed);
            finalState = 'running';
            break;
        }

        if (finalState === 'completed') {
            activeRoutine = parsed;
            completeRoutine();
            return;
        }

        activeRoutine = parsed;
        if (finalState === 'awaiting') {
            saveRoutineExecutionState();
            updateRoutineExecutionUI();
            updateActiveTimerBanner();
            updateActiveTimersBadge();
            if (currentView === 'timers') renderActiveTimersDashboard(true);
            if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
            return;
        }

        saveRoutineExecutionState();
        updateRoutineExecutionUI();
        updateActiveTimerBanner();
        updateActiveTimersBadge();
        if (currentView === 'timers') renderActiveTimersDashboard(true);
        if (typeof updateRoutineNavIndicator === 'function') updateRoutineNavIndicator();
        startTickerLoop();
    } catch (error) {
        console.log('Routine execution restore error', error);
        activeRoutine = null;
        routineStepTimer = null;
    }
}

// Advance a routine-owned timer without independent-timer side effects.
function advanceRoutineStepTimer(timer, now = Date.now()) {
    if (!timer || !timer.run) return;
    const mode = timer.run.mode;
    const state = timer.state || {};

    if (mode === 'stopwatch') {
        syncTimerClock(timer, now);
        return;
    }

    if (mode === 'breath') {
        syncTimerClock(timer, now);
        const session = BREATH_SESSIONS[state.breathSession || currentBreathSession];
        if (session && session.phases.length > 0) {
            let phaseIdx = state.breathPhaseIndex || 0;
            let phase = session.phases[phaseIdx] || session.phases[0];
            if (!timer.run.breathPhaseStartTime) {
                timer.run.breathPhaseStartTime = now - ((state.breathTimeInPhase || 0) * 1000);
            }
            let timeInPhase = Math.max(0, Math.floor((now - timer.run.breathPhaseStartTime) / 1000));
            if (timeInPhase >= phase.duration) {
                phaseIdx = (phaseIdx + 1) % session.phases.length;
                timeInPhase = 0;
                timer.run.breathPhaseStartTime = now;
                phase = session.phases[phaseIdx];
            }
            state.breathPhaseIndex = phaseIdx;
            state.breathTimeInPhase = timeInPhase;
        }
        if ((state.timeLeft || 0) <= 0) completeBackgroundTimer(timer, now);
        return;
    }

    syncTimerClock(timer, now);
    if (mode === 'grounding') {
        const sessionDur = state.currentSessionDuration || (5 * 60);
        state.groundingStepIndex = Math.min(4, Math.max(0, Math.floor((sessionDur - (state.timeLeft || 0)) / 60)));
    }
    if ((state.timeLeft || 0) <= 0) {
        completeBackgroundTimer(timer, now);
    }
}

// Hook routine completion into background timer completion.
function completeBackgroundTimer(timer, now = Date.now()) {
    if (!timer || !timer.run) return;

    // Routine-owned step timers delegate to the routine orchestrator instead of
    // running independent-timer focus/auto-transition side effects.
    if (timer.isRoutineTimer || timer.run.routineId) {
        const executionId = timer.routineExecutionId || timer.run.routineExecutionId || null;
        timer.run = null;
        if (
            activeRoutine &&
            activeRoutine.status !== 'completed' &&
            !activeRoutine.awaitingTransition &&
            (!executionId || activeRoutine.executionId === executionId)
        ) {
            completeCurrentRoutineStep();
        }
        return;
    }

    const state = timer.state;
    const mode = timer.run.mode;
    const durationSeconds = Math.max(0, state.currentSessionDuration || 0);
    const completionName = getTimerCompletionName(timer);

    timer.run = null;
    state.sessionStartedAt = null;
    state.pauseStartTime = null;

    recordTimerCompletion({
        source: 'main',
        category: timer.category,
        mode,
        name: completionName,
        durationSeconds
    });

    if (mode === 'focus') {
        addToHistory(
            state.taskTitle || timer.name || 'Focus',
            Math.round(durationSeconds / 60),
            state.sessionInterruptions || 0,
            state.sessionPausedTime || 0
        );
        focusCount++;
        state.sessionInterruptions = 0;
        state.sessionPausedTime = 0;
        state.timeLeft = getTimerDefaultDuration(timer, 'focus');
        state.currentSessionDuration = state.timeLeft;
        persistSessionSettings();
    } else if (isIntervalMode(mode)) {
        state.currentCycle = 1;
        state.currentSet = 1;
        state.intervalPhase = 'work';
        state.isIntervalRest = false;
        state.timeLeft = state.intervalWorkTime || intervalWorkTime;
        state.currentSessionDuration = state.timeLeft;
    } else {
        state.timeLeft = getTimerDefaultDuration(timer, mode);
        state.currentSessionDuration = state.timeLeft;
        if (mode === 'breath') {
            state.breathPhaseIndex = 0;
            state.breathTimeInPhase = 0;
        }
        if (mode === 'turns') state.isOvertime = false;
    }

    playFeedback('completion');
    showNotification(mode === 'focus' ? 'Focus complete! Take a break.' : 'Timer complete!');

    if (mode === 'focus') {
        autoTransitionBackgroundTimer(timer);
    }

    saveTimerSessionState();
    updateCategoryTimerTabs();
    updateCategoryRunningIndicators();
    updateActiveTimerBanner();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
}

// Expose internal helpers used inline by HTML.
window.addCategoryTimerInternal = addCategoryTimer;

// DOM Elements
const timeDisplay = document.getElementById('time-display');
const startBtn = document.getElementById('start-btn');
const nextTurnBtn = document.getElementById('next-turn-btn');
const resetBtn = document.getElementById('reset-btn');
const alarmSound = document.getElementById('alarm-sound');
const categoryBtns = document.querySelectorAll('.category-btn');
const submodeSwitchers = document.querySelectorAll('.mode-switcher');
const modeBtns = document.querySelectorAll('.mode-btn');
const titleDisplay = document.getElementById('title-display');
const categoryBadge = document.getElementById('category-badge');
const categorySubtitle = document.getElementById('category-subtitle');
const timerContainer = document.querySelector('.timer-container');
const mainControls = document.querySelector('.controls');
const categoryTimerTabs = document.getElementById('category-timer-tabs');
const categoryTimerTabList = document.getElementById('category-timer-tab-list');
const addCategoryTimerBtn = document.getElementById('add-category-timer-btn');

// Central Timer Visualisation & Time Information Elements
const timerVisualShell = document.getElementById('timer-visual-shell');
const timeInfoBar = document.getElementById('time-info-bar');
const sessionTimelineEl = document.getElementById('session-timeline');
const timerStatusBadge = document.getElementById('timer-status-badge');
const stageActivityTag = document.getElementById('stage-activity-tag');
const srTimerStatus = document.getElementById('sr-timer-status');
const completionBanner = document.getElementById('completion-banner');
const completionTitle = document.getElementById('completion-title');
const completionSubtitle = document.getElementById('completion-subtitle');
const completionActions = document.getElementById('completion-actions');
const skipBtn = document.getElementById('skip-btn');
const quickAdjustControls = document.getElementById('quick-adjust-controls');
const fullscreenBtn = document.getElementById('fullscreen-btn');
const exitFullscreenBtn = document.getElementById('exit-fullscreen-btn');
const fullscreenTopbar = document.getElementById('fullscreen-topbar');
const fullscreenActivityLabel = document.getElementById('fullscreen-activity-label');
const customizeTimerBtn = document.getElementById('customize-timer-btn');
const cookingOptions = document.getElementById('cooking-options');
const cookingNameInput = document.getElementById('cooking-name-input');

// Timer presentation refs (all fed from the same view model)
const timerPresentationRefs = timerVisualShell && window.TimerPresentations ? {
    shell: timerVisualShell,
    progressRingCircle: document.querySelector('.progress-ring__circle'),
    progressCircumference: null,
    horizontalFill: document.getElementById('viz-horizontal-fill'),
    horizontalStartLabel: document.getElementById('viz-horizontal-start'),
    horizontalEndLabel: document.getElementById('viz-horizontal-end'),
    verticalFill: document.getElementById('viz-vertical-fill'),
    segmentsSvg: document.getElementById('viz-segments-svg'),
    analogRefs: {
        analogProgressArc: document.getElementById('analog-progress-arc'),
        analogProgressHand: document.getElementById('analog-progress-hand'),
        analogSecondHand: document.getElementById('analog-second-hand')
    },
    hourglassRefs: {
        hourglassTopSand: document.getElementById('hourglass-top-sand'),
        hourglassBottomSand: document.getElementById('hourglass-bottom-sand'),
        hourglassStream: document.getElementById('hourglass-stream')
    },
    pieRefs: {
        pieSector: document.getElementById('viz-pie-sector')
    },
    timeInfoBar,
    srStatusEl: srTimerStatus
} : null;

// Background Banner Elements
const activeTimerBanner = document.getElementById('active-timer-banner');
const activeBannerText = document.getElementById('active-banner-text');
const returnActiveBtn = document.getElementById('return-active-btn');
const bannerPauseBtn = document.getElementById('banner-pause-btn');

// Active Timers Dashboard Elements
const activeTimersBtn = document.getElementById('active-timers-btn');
const activeTimersNavCount = document.getElementById('active-timers-nav-count');
const mobileActiveTimersBtn = document.getElementById('mobile-active-timers-btn');
const mobileActiveTimersCount = document.getElementById('mobile-active-timers-count');
const activeTimersDashboard = document.getElementById('active-timers-dashboard');
const activeTimersList = document.getElementById('active-timers-list');
const activeTimersEmpty = document.getElementById('active-timers-empty');
const activeTimersSummary = document.getElementById('active-timers-summary');
const summaryRunningCount = document.getElementById('summary-running-count');
const summaryPausedCount = document.getElementById('summary-paused-count');
const summaryCompletedCount = document.getElementById('summary-completed-count');
const completedTimersSection = document.getElementById('completed-timers-section');
const completedTimersList = document.getElementById('completed-timers-list');
const closeActiveTimersBtn = document.getElementById('close-active-timers-btn');
const clearCompletedTimersBtn = document.getElementById('clear-completed-timers-btn');
const emptyStateStartBtn = document.getElementById('empty-state-start-btn');

// Progress Ring Elements
const circle = document.querySelector('.progress-ring__circle');
const phaseCircle = document.querySelector('.phase-ring__circle');
const radius = circle.r.baseVal.value;
const circumference = radius * 2 * Math.PI;
const phaseRadius = phaseCircle.r.baseVal.value;
const phaseCircumference = phaseRadius * 2 * Math.PI;

if (timerPresentationRefs) {
    timerPresentationRefs.progressCircumference = circumference;
}

// Task Elements
const taskInput = document.getElementById('task-input');
const currentTaskText = document.getElementById('current-task-text');

// History Elements
const historyBtn = document.getElementById('history-btn');
const mobileHistoryBtn = document.getElementById('mobile-history-btn');
const historyModal = document.getElementById('history-modal');
const historyList = document.getElementById('history-list');
const closeHistoryBtn = document.getElementById('close-history-btn');
const clearHistoryBtn = document.getElementById('clear-history-btn');
const statsToday = document.getElementById('stats-today');
const statsWeek = document.getElementById('stats-week');
const statsTotal = document.getElementById('stats-total');

// Help & Guide Elements
const helpBtn = document.getElementById('help-btn');
const dashboardGuideBtn = document.getElementById('dashboard-guide-btn');
const guideOpenTimersBtn = document.getElementById('guide-open-timers-btn');

// Settings Elements
const settingsBtn = document.getElementById('settings-btn');
const mobileSettingsBtn = document.getElementById('mobile-settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeModalBtn = document.getElementById('close-modal-btn');
const inputs = {
    focus: document.getElementById('focus-time-input'),
    short: document.getElementById('short-time-input'),
    long: document.getElementById('long-time-input'),
    longBreakInterval: document.getElementById('long-break-interval-input'),
    autoStartBreaks: document.getElementById('auto-start-breaks-toggle'),
    autoStartWork: document.getElementById('auto-start-work-toggle'),
    preset: document.getElementById('preset-select'),
    flowtimeRatio: document.getElementById('flowtime-ratio-input'),
    dailyGoal: document.getElementById('daily-goal-input'),
    weeklyGoal: document.getElementById('weekly-goal-input'),
    theme: document.getElementById('theme-select')
};

// Routines Elements
const routinesBtn = document.getElementById('routines-btn');
const mobileRoutinesBtn = document.getElementById('mobile-routines-btn');
const routinesNavDot = document.getElementById('routines-nav-dot');
const mobileRoutinesActiveDot = document.getElementById('mobile-routines-active-dot');
const routinesModal = document.getElementById('routines-modal');
const closeRoutinesBtn = document.getElementById('close-routines-btn');
const routinesToolbar = document.getElementById('routines-toolbar');
const routinesNewBtn = document.getElementById('routines-new-btn');
const routinesEmptyNewBtn = document.getElementById('routines-empty-new-btn');
const routinesLibraryPanel = document.getElementById('routines-library-panel');
const routinesEditorPanel = document.getElementById('routines-editor-panel');
const routinesExecutionPanel = document.getElementById('routines-execution-panel');
const routinesList = document.getElementById('routines-list');
const routinesEmpty = document.getElementById('routines-empty');
const routinesSearch = document.getElementById('routines-search');
const routinesCategoryFilter = document.getElementById('routines-category-filter');
const routinesFavoritesToggle = document.getElementById('routines-favorites-toggle');
const routinesActiveBanner = document.getElementById('routines-active-banner');
const routinesActiveBannerText = document.getElementById('routines-active-banner-text');
const routinesOpenActiveBtn = document.getElementById('routines-open-active-btn');
const routinesEditorBack = document.getElementById('routines-editor-back');
const routinesExecBack = document.getElementById('routines-exec-back');
const routineNameInput = document.getElementById('routine-name-input');
const routineDescriptionInput = document.getElementById('routine-description-input');
const routineIconInput = document.getElementById('routine-icon-input');
const routineCategoryInput = document.getElementById('routine-category-input');
const routineEditorErrors = document.getElementById('routine-editor-errors');
const routineEditorSummary = document.getElementById('routine-editor-summary');
const routineAddStepBtn = document.getElementById('routine-add-step-btn');
const routineStepsList = document.getElementById('routine-steps-list');
const routineFavoriteToggle = document.getElementById('routine-favorite-toggle');
const routineDeleteBtn = document.getElementById('routine-delete-btn');
const routineDuplicateBtn = document.getElementById('routine-duplicate-btn');
const routineCancelBtn = document.getElementById('routine-cancel-btn');
const routineSaveBtn = document.getElementById('routine-save-btn');
const execPrevBtn = document.getElementById('exec-prev-btn');
const execToggleBtn = document.getElementById('exec-toggle-btn');
const execCompleteBtn = document.getElementById('exec-complete-btn');
const execSkipBtn = document.getElementById('exec-skip-btn');
const execRestartBtn = document.getElementById('exec-restart-btn');
const execStopBtn = document.getElementById('exec-stop-btn');
const execRepeatBtn = document.getElementById('exec-repeat-btn');
const execLibraryBtn = document.getElementById('exec-library-btn');

// Timer Display / Time Info / Audio settings controls
const settingsTabs = document.querySelectorAll('.settings-tab-btn');
const settingsTabPanels = document.querySelectorAll('.settings-tab-panel');
const vizScopeSelect = document.getElementById('viz-scope-select');
const vizStyleGrid = document.getElementById('viz-style-grid');
const vizPreviewBox = document.getElementById('viz-preview-box');
const vizPreviewName = document.getElementById('viz-preview-name');
const segmentCountGroup = document.getElementById('segment-count-group');
const segmentCountSelect = document.getElementById('segment-count-select');
const dynamicVizToggle = document.getElementById('dynamic-viz-toggle');
const progressDirectionSelect = document.getElementById('progress-direction-select');
const timerSizeSelect = document.getElementById('timer-size-select');
const timerAnimationSelect = document.getElementById('timer-animation-select');
const timerAppearanceSelect = document.getElementById('timer-appearance-select');
const timeFormatSelect = document.getElementById('time-format-select');
const closeSettingsX = document.getElementById('close-settings-x');
const infoToggles = {
    remaining: document.getElementById('info-remaining-toggle'),
    elapsed: document.getElementById('info-elapsed-toggle'),
    startTime: document.getElementById('info-start-toggle'),
    endTime: document.getElementById('info-end-toggle'),
    totalDuration: document.getElementById('info-total-toggle'),
    routineFinish: document.getElementById('info-routine-toggle')
};
const soundVolumeInput = document.getElementById('sound-volume-input');
const soundVolumeLabel = document.getElementById('sound-volume-label');
const startSoundToggle = document.getElementById('start-sound-toggle');
const pauseSoundToggle = document.getElementById('pause-sound-toggle');
const completionSoundToggle = document.getElementById('completion-sound-toggle');

// Goal Display Elements
const goalProgressToday = document.getElementById('goal-progress-today');
const goalProgressWeek = document.getElementById('goal-progress-week');
const goalTextToday = document.getElementById('goal-text-today');
const goalTextWeek = document.getElementById('goal-text-week');

// Breathing Elements
const breathOptions = document.getElementById('breath-options');
const breathInstruction = document.getElementById('breath-instruction');
const groundingInstruction = document.getElementById('grounding-instruction');
const phaseCountdown = document.getElementById('phase-countdown');
const breathSessionBtns = document.querySelectorAll('.breath-session-btn');
const sessionCounter = document.getElementById('session-counter');
const customBreathConfig = document.getElementById('custom-breath-config');
const customInputs = {
    inhale: document.getElementById('custom-inhale'),
    hold: document.getElementById('custom-hold'),
    exhale: document.getElementById('custom-exhale'),
    holdEmpty: document.getElementById('custom-hold-empty'),
    duration: document.getElementById('custom-duration')
};

// Grill Elements
const grillDashboard = document.getElementById('grill-dashboard');
const grillTimerGrid = document.getElementById('grill-timer-grid');
const addGrillTimerBtn = document.getElementById('add-grill-timer-btn');
const emojiPresetBtns = document.querySelectorAll('.emoji-preset-btn');

// Sport Elements
const sportPresets = document.getElementById('sport-presets');
const sportPresetTabs = document.querySelectorAll('[data-sport-group]');
const sportPresetsGrid = document.getElementById('sport-presets-grid');
const intervalExerciseDisplay = document.getElementById('interval-exercise-display');
const intervalOptions = document.getElementById('interval-options');
const intervalTotalSummary = document.getElementById('interval-total-summary');
const intervalCyclesLabel = document.getElementById('interval-cycles-label');
const intervalWorkInput = document.getElementById('interval-work');
const intervalRestInput = document.getElementById('interval-rest');
const intervalCyclesInput = document.getElementById('interval-cycles');
const intervalSetsRow = document.getElementById('interval-sets-row');
const intervalSetsInput = document.getElementById('interval-sets');
const intervalSetPauseInput = document.getElementById('interval-set-pause');
const intervalExercisesDetails = document.getElementById('interval-exercises-details');
const intervalExercisesCount = document.getElementById('interval-exercises-count');
const intervalExerciseInput = document.getElementById('interval-exercise-input');
const addIntervalExerciseBtn = document.getElementById('add-interval-exercise-btn');
const intervalExercisesList = document.getElementById('interval-exercises-list');
const clearIntervalExercisesBtn = document.getElementById('clear-interval-exercises-btn');

// Utility Elements
const countdownPresets = document.getElementById('countdown-presets');
const countdownPresetChips = document.querySelectorAll('#countdown-presets .preset-chip');
const deadlineOptions = document.getElementById('deadline-options');
const deadlineInput = document.getElementById('deadline-input');

// Multi-Timer Elements
const multiTimerDashboard = document.getElementById('multi-timer-dashboard');
const timerGrid = document.getElementById('timer-grid');
const addTimerBtn = document.getElementById('add-timer-btn');
const presetTimeBtns = document.querySelectorAll('.preset-time-btn');

// Turns Elements
const turnsOptions = document.getElementById('turns-options');
const childNameInput = document.getElementById('child-name-input');
const addChildBtn = document.getElementById('add-child-btn');
const childrenList = document.getElementById('children-list');
const turnDurationInput = document.getElementById('turn-duration-input');
const autoAdvanceTurnsToggle = document.getElementById('auto-advance-turns-toggle');
const autoStartTurnsToggle = document.getElementById('auto-start-turns-toggle');
const activeChildDisplay = document.getElementById('active-child-display');
const activeChildName = document.getElementById('active-child-name');
const turnExtensionControls = document.getElementById('turn-extension-controls');
const extendBtns = document.querySelectorAll('.extend-btn');
const turnsProgressContainer = document.getElementById('turns-progress-container');
const turnsProgressBar = document.getElementById('turns-progress-bar');

// --- Persistence Helpers for Timer & Category State ---

function getDefaultDurationForMode(mode) {
    if (mode === 'focus') return modes.focus * 60;
    if (mode === 'short') return modes.short * 60;
    if (mode === 'long') return modes.long * 60;
    if (mode === 'flowtime') return 0;
    if (mode === 'breath') return BREATH_SESSIONS[currentBreathSession].duration * 60;
    if (mode === 'grounding') return 5 * 60;
    if (mode === 'microbreak') return 60;
    if (isIntervalMode(mode)) return intervalWorkTime;
    if (mode === 'stopwatch') return 0;
    if (mode === 'countdown') return countdownPresetMins * 60;
    if (mode === 'cooking') return cookingDurationMins * 60;
    if (mode === 'turns') return turnDuration * 60;
    return 0;
}

function snapshotCurrentCategoryState() {
    const state = categoryStates[currentCategory] || {};
    if (!isBoardMode(currentMode)) {
        state.lastMode = currentMode;
    }
    state.timeLeft = timeLeft;
    state.currentSessionDuration = currentSessionDuration;
    state.elapsedFlowtime = elapsedFlowtime;
    state.sessionStartedAt = sessionStartedAt;

    if (currentCategory === 'focus') {
        state.sessionInterruptions = sessionInterruptions;
        state.sessionPausedTime = sessionPausedTime;
        state.pauseStartTime = pauseStartTime;
    } else if (currentCategory === 'health') {
        state.breathSession = currentBreathSession;
        state.breathPhaseIndex = breathPhaseIndex;
        state.breathTimeInPhase = breathTimeInPhase;
        state.groundingStepIndex = groundingStepIndex;
    } else if (currentCategory === 'sport') {
        state.currentCycle = currentCycle;
        state.currentSet = currentSet;
        state.intervalPhase = intervalPhase;
        state.isIntervalRest = intervalPhase !== 'work';
    } else if (currentCategory === 'utility') {
        state.countdownPresetMins = countdownPresetMins;
    } else if (currentCategory === 'family') {
        state.isOvertime = isOvertime;
    }

    // Per-timer settings that used to be category-level globals.
    state.intervalWorkTime = intervalWorkTime;
    state.intervalRestTime = intervalRestTime;
    state.totalIntervalCycles = totalIntervalCycles;
    state.intervalSets = intervalSets;
    state.intervalSetPause = intervalSetPause;
    state.intervalExercises = Array.isArray(intervalExercises) ? [...intervalExercises] : [];
    state.activeSportPresetId = activeSportPresetId;
    state.deadlineTarget = deadlineTarget;
    state.currentTurnIndex = currentTurnIndex;
    state.turnDuration = turnDuration;
    state.cookingName = cookingName;
    state.cookingDurationMins = cookingDurationMins;
    if (currentTaskText) {
        state.taskTitle = currentTaskText.textContent.trim();
    }

    categoryStates[currentCategory] = state;

    const timer = getSelectedTimer();
    if (timer) {
        timer.state = state;
        if (activeRun && activeRun.timerId === timer.id) {
            timer.run = activeRun;
        } else if (activeRun && !activeRun.timerId && activeRun.category === currentCategory) {
            timer.run = activeRun;
        }
        if (!timer.category) timer.category = currentCategory;
    }
}

function applyCategoryState(category, mode) {
    const state = categoryStates[category] || {};
    currentSessionDuration = state.currentSessionDuration ?? getDefaultDurationForMode(mode);
    timeLeft = state.timeLeft ?? currentSessionDuration;
    elapsedFlowtime = state.elapsedFlowtime ?? 0;
    sessionStartedAt = state.sessionStartedAt ?? null;

    if (category === 'focus') {
        sessionInterruptions = state.sessionInterruptions ?? 0;
        sessionPausedTime = state.sessionPausedTime ?? 0;
        pauseStartTime = state.pauseStartTime ?? null;
    } else if (category === 'health') {
        currentBreathSession = state.breathSession ?? currentBreathSession;
        breathPhaseIndex = state.breathPhaseIndex ?? 0;
        breathTimeInPhase = state.breathTimeInPhase ?? 0;
        groundingStepIndex = state.groundingStepIndex ?? -1;
    } else if (category === 'sport') {
        currentCycle = state.currentCycle ?? 1;
        currentSet = state.currentSet ?? 1;
        intervalPhase = getIntervalPhase(state);
        isIntervalRest = intervalPhase !== 'work';
    } else if (category === 'utility') {
        countdownPresetMins = state.countdownPresetMins ?? 10;
    } else if (category === 'family') {
        isOvertime = state.isOvertime ?? false;
    }

    // Per-timer settings that used to be category-level globals.
    intervalWorkTime = state.intervalWorkTime ?? intervalWorkTime;
    intervalRestTime = state.intervalRestTime ?? intervalRestTime;
    totalIntervalCycles = state.totalIntervalCycles ?? totalIntervalCycles;
    intervalSets = Math.max(1, state.intervalSets ?? intervalSets);
    intervalSetPause = Math.max(0, state.intervalSetPause ?? intervalSetPause);
    intervalExercises = Array.isArray(state.intervalExercises) ? [...state.intervalExercises] : [];
    activeSportPresetId = state.activeSportPresetId ?? null;
    deadlineTarget = state.deadlineTarget ?? null;
    currentTurnIndex = state.currentTurnIndex ?? 0;
    cookingName = state.cookingName ?? cookingName;
    cookingDurationMins = state.cookingDurationMins ?? cookingDurationMins;
    turnDuration = state.turnDuration ?? turnDuration;
    syncTimerSettingsControls();
}

function syncTimerSettingsControls() {
    if (intervalWorkInput) intervalWorkInput.value = intervalWorkTime;
    if (intervalRestInput) intervalRestInput.value = intervalRestTime;
    if (intervalCyclesInput) intervalCyclesInput.value = totalIntervalCycles;
    if (intervalSetsInput) intervalSetsInput.value = intervalSets;
    if (intervalSetPauseInput) intervalSetPauseInput.value = intervalSetPause;
    if (intervalCyclesLabel) intervalCyclesLabel.textContent = (currentMode === 'sets' || intervalSets > 1) ? 'Cycles / Set' : 'Cycles';
    updateIntervalSummary();
    renderIntervalExercisesList();
    renderSportPresets();
    if (turnDurationInput) turnDurationInput.value = turnDuration;
    if (cookingNameInput) cookingNameInput.value = cookingName;

    if (deadlineInput) {
        if (deadlineTarget && deadlineTarget > Date.now()) {
            const date = new Date(deadlineTarget);
            deadlineInput.value = new Date(date.getTime() - (date.getTimezoneOffset() * 60000))
                .toISOString()
                .slice(0, 16);
        } else {
            deadlineInput.value = '';
        }
    }

    countdownPresetChips.forEach(chip => {
        chip.classList.toggle('active', parseInt(chip.dataset.countdownMins, 10) === countdownPresetMins);
    });
    breathSessionBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.session === currentBreathSession);
    });
}

function saveTimerSessionState() {
    snapshotCurrentCategoryState();
    try {
        localStorage.setItem('pomodoroActiveCategory', currentCategory);
        localStorage.setItem('pomodoroTimerSession', JSON.stringify({
            version: 2,
            timers: categoryTimers,
            activeTimerIds,
            categoryLastMode
        }));
    } catch (e) {
        console.log('Storage save error', e);
    }
}

function sanitizeRestoredTimer(timer, category, now = Date.now()) {
    if (!timer || !timer.id) return null;
    const state = {
        ...createDefaultTimerState(category),
        ...(timer.state || {})
    };
    if (!MODE_TO_CATEGORY[state.lastMode] || MODE_TO_CATEGORY[state.lastMode] !== category || isBoardMode(state.lastMode)) {
        let fallbackMode = categoryLastMode[category];
        if (!MODE_TO_CATEGORY[fallbackMode] || MODE_TO_CATEGORY[fallbackMode] !== category || isBoardMode(fallbackMode)) {
            fallbackMode = category === 'kitchen' ? 'cooking' : createDefaultTimerState(category).lastMode;
        }
        state.lastMode = fallbackMode;
    }
    const restored = {
        id: timer.id,
        name: timer.name || defaultTimerName(category, state.lastMode),
        category,
        state,
        run: timer.run || null
    };

    const run = restored.run;
    if (!run) return restored;

    const mode = run.mode || state.lastMode;
    if (!MODE_TO_CATEGORY[mode] || MODE_TO_CATEGORY[mode] !== category || isBoardMode(mode)) {
        restored.run = null;
        return restored;
    }
    run.timerId = restored.id;
    run.category = category;
    state.lastMode = mode;
    if (mode === 'flowtime' || mode === 'stopwatch') {
        run.expectedEndTime = null;
        state.elapsedFlowtime = Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
        if (mode === 'stopwatch') state.timeLeft = state.elapsedFlowtime;
    } else if (mode === 'deadline') {
        run.expectedStartTime = null;
        run.expectedEndTime = null;
        state.timeLeft = state.deadlineTarget
            ? Math.max(0, Math.floor((state.deadlineTarget - now) / 1000))
            : 0;
    } else if (mode === 'turns' && state.isOvertime) {
        run.expectedEndTime = null;
        state.timeLeft = Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
    } else if (run.expectedEndTime && run.expectedEndTime > now) {
        state.timeLeft = Math.max(0, Math.ceil((run.expectedEndTime - now) / 1000));
    } else {
        // A finite countdown expired while the page was closed.
        restored.run = null;
        state.timeLeft = getTimerDefaultDuration(restored, mode);
        state.currentSessionDuration = state.timeLeft;
        state.sessionStartedAt = null;
    }
    return restored;
}

function restoreTimerSessionState() {
    try {
        const saved = localStorage.getItem('pomodoroTimerSession');
        if (!saved) return;
        const parsed = JSON.parse(saved);
        const now = Date.now();

        if (parsed && parsed.timers && typeof parsed.timers === 'object') {
            Object.keys(CATEGORY_META).forEach(category => {
                const timers = Array.isArray(parsed.timers[category]) ? parsed.timers[category] : [];
                const sanitized = timers
                    .map(timer => sanitizeRestoredTimer(timer, category, now))
                    .filter(Boolean);
                if (sanitized.length > 0) {
                    categoryTimers[category] = sanitized;
                }
            });
            if (parsed.activeTimerIds && typeof parsed.activeTimerIds === 'object') {
                activeTimerIds = { ...activeTimerIds, ...parsed.activeTimerIds };
            }
            if (parsed.categoryLastMode && typeof parsed.categoryLastMode === 'object') {
                Object.keys(CATEGORY_META).forEach(category => {
                    const mode = parsed.categoryLastMode[category];
                    if (mode && MODE_TO_CATEGORY[mode] === category) {
                        categoryLastMode[category] = mode;
                    }
                });
            }
        } else if (parsed) {
            // Migrate the v1 single-run, per-category snapshot format.
            categoryTimers = {};
            Object.keys(CATEGORY_META).forEach(category => {
                const seeded = parsed.categoryStates?.[category];
                let mode = seeded?.lastMode || createDefaultTimerState(category).lastMode;
                if (isBoardMode(mode)) mode = category === 'kitchen' ? 'cooking' : createDefaultTimerState(category).lastMode;
                const state = { ...createDefaultTimerState(category), ...(seeded || {}), lastMode: mode };
                const timer = {
                    id: `timer-${category}-1`,
                    name: defaultTimerName(category, mode),
                    category,
                    state,
                    run: null
                };
                categoryTimers[category] = [timer];
                activeTimerIds[category] = timer.id;
            });

            const run = parsed.activeRun;
            if (run && MODE_TO_CATEGORY[run.mode]) {
                const category = run.category;
                const timer = categoryTimers[category]?.[0];
                if (timer) {
                    timer.state.lastMode = run.mode;
                    timer.run = run;
                    categoryLastMode[category] = run.mode;
                    const sanitized = sanitizeRestoredTimer(timer, category, now);
                    if (sanitized) {
                        categoryTimers[category][0] = sanitized;
                        activeTimerIds[category] = sanitized.id;
                    }
                }
            }
        }

        // Guarantee every category has at least one usable timer and a valid selection.
        Object.keys(CATEGORY_META).forEach(category => {
            if (!Array.isArray(categoryTimers[category]) || categoryTimers[category].length === 0) {
                const mode = category === 'kitchen' ? 'cooking' : createDefaultTimerState(category).lastMode;
                const state = createDefaultTimerState(category, mode);
                if (category === 'kitchen') {
                    state.timeLeft = cookingDurationMins * 60;
                    state.currentSessionDuration = cookingDurationMins * 60;
                }
                categoryTimers[category] = [{
                    id: `timer-${category}-1`,
                    name: defaultTimerName(category, mode),
                    category,
                    state,
                    run: null
                }];
            }
            const timers = categoryTimers[category];
            if (!timers.some(timer => timer.id === activeTimerIds[category])) {
                activeTimerIds[category] = timers[0].id;
            }
        });
    } catch (e) {
        console.log('Storage restore error', e);
    }
}

function syncActiveRunToClock(run, now = Date.now()) {
    if (!run) return 0;
    const catState = categoryStates[run.category];

    if (run.mode === 'flowtime') {
        const elapsed = Math.floor((now - run.expectedStartTime) / 1000);
        catState.elapsedFlowtime = elapsed;
        return elapsed;
    }
    if (run.mode === 'stopwatch') {
        const elapsed = Math.floor((now - run.expectedStartTime) / 1000);
        catState.timeLeft = elapsed;
        return elapsed;
    }
    if (run.mode === 'deadline') {
        const diff = deadlineTarget ? deadlineTarget - now : 0;
        const remaining = Math.floor(diff / 1000);
        catState.timeLeft = remaining;
        return remaining;
    }
    if (run.mode === 'turns' && catState.isOvertime) {
        const overtime = Math.floor((now - run.expectedStartTime) / 1000);
        catState.timeLeft = overtime;
        return overtime;
    }

    const remaining = Math.ceil((run.expectedEndTime - now) / 1000);
    catState.timeLeft = remaining;
    return remaining;
}

function isViewingActiveRun() {
    const selected = getSelectedTimer();
    return Boolean(
        activeRun &&
        activeRun.category === currentCategory &&
        activeRun.mode === currentMode &&
        (!activeRun.timerId || !selected || activeRun.timerId === selected.id)
    );
}

function getBackgroundRunningTimers() {
    return getAllRunningTimers().filter(timer => {
        return !(isTimerSelected(timer) && !isBoardMode(currentMode));
    });
}

function updateCategoryRunningIndicators() {
    const kitchenRunning = multiTimers.some(t => t.isRunning) || grillTimers.some(t => t.isRunning);
    const runningTimers = getAllRunningTimers();
    categoryBtns.forEach(btn => {
        const cat = btn.dataset.category;
        const isCatRunning = runningTimers.some(timer => timer.category === cat)
            || (cat === 'kitchen' && kitchenRunning);
        btn.classList.toggle('has-running', Boolean(isCatRunning));
    });
    updateActiveTimersBadge();
    if (typeof syncWakeLock === 'function') syncWakeLock();
}

function updateActiveTimerBanner() {
    updateCategoryRunningIndicators();
    if (!activeTimerBanner || !activeBannerText) return;

    const backgroundTimers = getBackgroundRunningTimers().sort((a, b) => {
        return getTimerDisplaySeconds(a) - getTimerDisplaySeconds(b);
    });
    const timer = backgroundTimers[0] || null;
    bannerTimerId = timer ? timer.id : null;

    if (!timer) {
        activeTimerBanner.classList.add('hidden');
        return;
    }

    const mode = getTimerMode(timer);
    const state = timer.state || {};
    const timeText = mode === 'deadline'
        ? formatDeadlineShort(state.deadlineTarget)
        : mode === 'turns' && state.isOvertime
            ? `-${formatTime(getTimerDisplaySeconds(timer))}`
            : formatTime(getTimerDisplaySeconds(timer));
    const extraCount = backgroundTimers.length - 1;
    const extraText = extraCount > 0 ? ` · +${extraCount} more running` : '';

    activeBannerText.textContent = `${getTimerDisplayName(timer)} running · ${timeText}${extraText}`;
    if (bannerPauseBtn) {
        bannerPauseBtn.textContent = mode === 'flowtime' ? 'Stop' : 'Pause';
    }
    activeTimerBanner.classList.remove('hidden');
}

// --- Global Active Timers Dashboard ---

const MAIN_TIMER_ADJUSTABLE_MODES = new Set([
    'focus', 'short', 'long', 'breath', 'grounding', 'microbreak',
    'countdown', 'cooking', 'deadline'
]);

function loadRecentCompletions() {
    const saved = readStoredJson('pomodoroRecentCompletions');
    if (!Array.isArray(saved)) {
        recentCompletions = [];
        return;
    }
    recentCompletions = saved
        .filter(item => item && item.completedAt && item.category && item.mode)
        .slice(0, 12);
}

function recordTimerCompletion(entry) {
    if (!entry) return;

    recentCompletions.unshift({
        id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        completedAt: Date.now(),
        source: entry.source || 'main',
        category: entry.category || 'focus',
        mode: entry.mode || 'focus',
        name: entry.name || (MODE_NAME_MAP[entry.mode] || 'Timer'),
        durationSeconds: Math.max(0, Math.round(entry.durationSeconds || 0))
    });
    recentCompletions = recentCompletions.slice(0, 12);
    writeStoredJson('pomodoroRecentCompletions', recentCompletions);
    updateActiveTimersBadge();
    if (currentView === 'timers') {
        renderActiveTimersDashboard(true);
    }
}

function updateActiveTimersBadge() {
    const runningCount = getAllRunningTimers().length +
        (isRoutineLive() ? 1 : 0) +
        multiTimers.filter(timer => timer.isRunning).length +
        grillTimers.filter(timer => timer.isRunning).length;

    [activeTimersNavCount, mobileActiveTimersCount].forEach(el => {
        if (!el) return;
        el.textContent = String(runningCount);
        el.classList.toggle('hidden', runningCount === 0);
    });

    if (activeTimersBtn) {
        activeTimersBtn.classList.toggle('has-running', runningCount > 0);
    }
    if (mobileActiveTimersBtn) {
        mobileActiveTimersBtn.classList.toggle('has-running', runningCount > 0);
    }
}

function getMainTimerDisplayName(category, mode, state = null) {
    if (mode === 'focus' || mode === 'flowtime') {
        const task = currentTaskText ? currentTaskText.textContent.trim() : '';
        return task || (mode === 'flowtime' ? 'Flowtime' : 'Focus');
    }
    if (mode === 'turns') {
        if (Array.isArray(turnsNames) && turnsNames.length > 0) {
            return turnsNames[currentTurnIndex] || 'Sharing Turns';
        }
        return 'Sharing Turns';
    }
    if (mode === 'cooking') {
        return cookingName || 'Cooking Timer';
    }
    if (isIntervalMode(mode)) {
        const phase = getIntervalPhase(state);
        if (phase === 'set_pause') return 'Set Pause';
        if (phase === 'rest') return mode === 'sets' ? 'Set Rest' : 'Interval Rest';
        const ex = getIntervalExerciseName(state);
        if (ex) return ex;
        return mode === 'sets' ? 'Set Work' : 'Interval Work';
    }
    return MODE_NAME_MAP[mode] || 'Timer';
}

function getMainTimerRemaining(run, now = Date.now()) {
    if (!run) return 0;

    if (run.mode === 'flowtime' || run.mode === 'stopwatch') {
        return Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
    }
    if (run.mode === 'deadline') {
        return deadlineTarget ? Math.max(0, Math.floor((deadlineTarget - now) / 1000)) : 0;
    }
    if (run.mode === 'turns' && categoryStates[run.category]?.isOvertime) {
        return Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
    }
    return Math.max(0, Math.ceil((run.expectedEndTime - now) / 1000));
}

function formatTimerClock(timestamp, now = Date.now()) {
    if (!timestamp) return '';
    if (window.TimerEngine) {
        return window.TimerEngine.formatClockTime(timestamp, displayPrefs?.timeFormat || 'auto', now);
    }
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function buildRoutineActiveTimerEntry(now = Date.now()) {
    if (!activeRoutine || activeRoutine.status === 'completed') return null;
    const routine = activeRoutine.routineSnapshot;
    const step = getCurrentRoutineStep();
    if (!routine || !step) return null;

    const stepIndex = activeRoutine.currentStepIndex;
    const totalSteps = routine.steps.length;
    const awaiting = Boolean(activeRoutine.awaitingTransition) || activeRoutine.status === 'awaiting-transition';
    const paused = Boolean(activeRoutine.isPaused) || activeRoutine.status === 'paused';
    const variable = isVariableDurationStep(step);
    const planned = variable ? 0 : Math.max(1, parseInt(step.durationSeconds, 10) || 1);
    const elapsed = getRoutineStepElapsedSeconds(activeRoutine, now);

    let displaySeconds = variable ? elapsed : Math.max(0, planned - elapsed);
    if (awaiting) {
        if (variable) {
            const result = (activeRoutine.stepResults || [])
                .find(item => item.stepIndex === stepIndex);
            displaySeconds = result ? Math.max(0, Number(result.durationSeconds) || 0) : elapsed;
        } else {
            displaySeconds = 0;
        }
    }

    const totalSeconds = variable ? 0 : planned;
    const progressPercent = !variable && planned > 0
        ? Math.max(0, Math.min(100, ((planned - displaySeconds) / planned) * 100))
        : 0;
    const endAt = !variable && !awaiting && !paused
        ? (Number(activeRoutine.stepStartTime) || now)
            + (Number(activeRoutine.stepPausedDuration) || 0)
            + (planned * 1000)
        : null;

    return {
        key: `routine:${activeRoutine.executionId}`,
        source: 'routine',
        category: step.category || routine.category || 'focus',
        mode: 'routine',
        categoryLabel: CATEGORY_META[step.category]?.label
            || CATEGORY_META[routine.category]?.label
            || step.category
            || 'Routine',
        modeLabel: `Routine · Step ${stepIndex + 1} of ${totalSteps}`,
        name: step.name || routine.name,
        status: (paused || awaiting) ? 'paused' : 'running',
        statusLabel: awaiting ? 'Step complete' : paused ? 'Paused' : 'Running',
        toggleLabel: awaiting ? 'Continue' : paused ? 'Resume' : 'Pause',
        displaySeconds,
        totalSeconds,
        progressPercent,
        isCountUp: variable,
        isOvertime: false,
        startedAt: Number(activeRoutine.stepStartTime) || null,
        endAt,
        isProvisionalEnd: false,
        timerId: activeRoutine.timerId || null,
        routineId: routine.id,
        routineName: routine.name,
        routineIcon: routine.icon || '⏱️',
        routineStepIndex: stepIndex,
        routineStepTotal: totalSteps,
        routineAwaiting: awaiting
    };
}

function buildActiveTimersModel(now = Date.now()) {
    if (currentMode !== 'multi' && currentMode !== 'grill') {
        snapshotCurrentCategoryState();
    }

    const active = [];

    getIndependentTimers().forEach(timer => {
        const status = getTimerActivityStatus(timer, now);
        if (!status) return;

        const state = timer.state || {};
        const mode = getTimerMode(timer);
        if (isBoardMode(mode)) return;

        const isCountUp = mode === 'flowtime' || mode === 'stopwatch' || (mode === 'turns' && state.isOvertime);
        const isOvertime = Boolean(mode === 'turns' && state.isOvertime);
        const totalSeconds = Math.max(0, state.currentSessionDuration || 0);
        const displaySeconds = getTimerDisplaySeconds(timer, now);

        let startedAt = timer.run
            ? (timer.run.startedAt || timer.run.expectedStartTime || state.sessionStartedAt || null)
            : (state.sessionStartedAt || null);
        let endAt = null;
        let isProvisionalEnd = false;

        if (timer.run) {
            if (mode === 'deadline') {
                endAt = state.deadlineTarget || null;
            } else if (!isCountUp) {
                endAt = timer.run.expectedEndTime || null;
            }
        } else if (mode === 'deadline') {
            endAt = state.deadlineTarget || null;
        } else if (!isCountUp && displaySeconds > 0) {
            endAt = now + (displaySeconds * 1000);
            isProvisionalEnd = true;
        }

        let progressPercent = 0;
        if (isCountUp) {
            progressPercent = isOvertime ? 100 : 0;
        } else if (totalSeconds > 0) {
            progressPercent = Math.max(0, Math.min(100, ((totalSeconds - displaySeconds) / totalSeconds) * 100));
        }
        if (mode === 'deadline' && endAt) {
            progressPercent = 0;
        }

        active.push({
            key: `main:${timer.id}`,
            source: 'main',
            category: timer.category,
            mode,
            categoryLabel: CATEGORY_META[timer.category]?.label || timer.category,
            modeLabel: MODE_NAME_MAP[mode] || mode,
            name: getTimerDisplayName(timer),
            status,
            displaySeconds,
            totalSeconds,
            progressPercent,
            isCountUp,
            isOvertime,
            startedAt,
            endAt,
            isProvisionalEnd,
            timerId: timer.id
        });
    });

    const routineEntry = buildRoutineActiveTimerEntry(now);
    if (routineEntry) active.push(routineEntry);

    multiTimers.forEach(timer => {
        const totalSeconds = Math.max(0, timer.totalDuration || timer.duration || 0);
        const remaining = timer.isRunning && timer.expectedEndTime
            ? Math.max(0, Math.ceil((timer.expectedEndTime - now) / 1000))
            : Math.max(0, timer.timeLeft || 0);

        let status = null;
        if (timer.isRunning && remaining > 0) {
            status = 'running';
        } else if (!timer.isRunning && remaining > 0 && (timer.startedAt || remaining < totalSeconds)) {
            status = 'paused';
        }
        if (!status) return;

        const progressPercent = totalSeconds > 0
            ? Math.max(0, Math.min(100, ((totalSeconds - remaining) / totalSeconds) * 100))
            : 0;

        active.push({
            key: `multi:${timer.id}`,
            source: 'multi',
            category: 'kitchen',
            mode: 'multi',
            categoryLabel: CATEGORY_META.kitchen.label,
            modeLabel: MODE_NAME_MAP.multi,
            name: timer.name,
            status,
            displaySeconds: remaining,
            totalSeconds,
            progressPercent,
            isCountUp: false,
            isOvertime: false,
            startedAt: timer.startedAt || (timer.expectedEndTime ? timer.expectedEndTime - (totalSeconds * 1000) : null),
            endAt: timer.isRunning ? timer.expectedEndTime : now + (remaining * 1000),
            isProvisionalEnd: !timer.isRunning,
            timerId: timer.id
        });
    });

    grillTimers.forEach(timer => {
        const totalSeconds = Math.max(0, timer.totalDuration || timer.duration || 0);
        const remaining = timer.isRunning && timer.expectedEndTime
            ? Math.max(0, Math.ceil((timer.expectedEndTime - now) / 1000))
            : Math.max(0, timer.timeLeft || 0);

        let status = null;
        if (timer.isRunning && remaining > 0) {
            status = 'running';
        } else if (!timer.isRunning && remaining > 0 && (timer.startedAt || remaining < totalSeconds)) {
            status = 'paused';
        }
        if (!status) return;

        const progressPercent = totalSeconds > 0
            ? Math.max(0, Math.min(100, ((totalSeconds - remaining) / totalSeconds) * 100))
            : 0;

        active.push({
            key: `grill:${timer.id}`,
            source: 'grill',
            category: 'kitchen',
            mode: 'grill',
            categoryLabel: CATEGORY_META.kitchen.label,
            modeLabel: MODE_NAME_MAP.grill,
            name: timer.name,
            status,
            displaySeconds: remaining,
            totalSeconds,
            progressPercent,
            isCountUp: false,
            isOvertime: false,
            startedAt: timer.startedAt || (timer.expectedEndTime ? timer.expectedEndTime - (totalSeconds * 1000) : null),
            endAt: timer.isRunning ? timer.expectedEndTime : now + (remaining * 1000),
            isProvisionalEnd: !timer.isRunning,
            timerId: timer.id
        });
    });

    active.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'running' ? -1 : 1;
        if (a.displaySeconds !== b.displaySeconds) {
            return a.displaySeconds - b.displaySeconds;
        }
        return a.name.localeCompare(b.name);
    });

    return {
        active,
        completed: recentCompletions.slice(),
        counts: {
            running: active.filter(timer => timer.status === 'running').length,
            paused: active.filter(timer => timer.status === 'paused').length,
            completed: recentCompletions.length
        }
    };
}

function renderTimeInfoChip(label, value, extraClass = '') {
    return `<span class="time-info-chip active-timer-time-chip ${extraClass}">
        <span class="time-info-label">${escapeHtml(label)}</span>
        <span class="time-info-value">${escapeHtml(value)}</span>
    </span>`;
}

function renderActiveTimerCard(timer, now = Date.now()) {
    const isRoutine = timer.source === 'routine';
    const statusLabel = timer.statusLabel || (timer.status === 'running' ? 'Running' : 'Paused');
    const toggleLabel = timer.toggleLabel || (timer.status === 'running' ? 'Pause' : 'Resume');
    const canAdjust = !isRoutine && (timer.source !== 'main' || MAIN_TIMER_ADJUSTABLE_MODES.has(timer.mode));
    const timeText = `${timer.isOvertime ? '-' : ''}${formatDurationSeconds(timer.displaySeconds)}`;
    const showModeLabel = timer.modeLabel && timer.modeLabel !== timer.categoryLabel;

    const metaChips = [];
    if (displayPrefs?.info?.startTime && timer.startedAt) {
        metaChips.push(renderTimeInfoChip('Started', formatTimerClock(timer.startedAt, now)));
    }
    if (displayPrefs?.info?.endTime && timer.endAt) {
        metaChips.push(renderTimeInfoChip(
            timer.isProvisionalEnd ? 'Finish ~' : 'Finishes',
            formatTimerClock(timer.endAt, now)
        ));
    }

    const adjustActions = canAdjust ? `
        <button class="btn-chip subtle timer-more-action" data-timer-action="subtract" data-timer-key="${escapeHtml(timer.key)}" type="button">-1m</button>
        <button class="btn-chip subtle timer-more-action" data-timer-action="add" data-timer-key="${escapeHtml(timer.key)}" type="button">+1m</button>
    ` : '';

    const stopLabel = isRoutine ? 'Stop Routine' : (timer.source === 'main' ? 'Stop' : 'Remove');
    const showProgress = timer.mode !== 'deadline' && (!timer.isCountUp || timer.isOvertime);
    const routineContext = isRoutine ? `
        <div class="active-timer-routine">
            <span class="active-timer-routine-icon" aria-hidden="true">${escapeHtml(timer.routineIcon || '⏱️')}</span>
            <span class="active-timer-routine-name">${escapeHtml(timer.routineName || 'Routine')}</span>
            <span class="active-timer-routine-step">Step ${timer.routineStepIndex + 1} of ${timer.routineStepTotal}</span>
        </div>
    ` : '';

    return `
        <article class="active-timer-card ${timer.status}${isRoutine ? ' routine-timer-card' : ''}" data-timer-key="${escapeHtml(timer.key)}" data-category="${escapeHtml(timer.category)}" data-source="${escapeHtml(timer.source)}" aria-label="${escapeHtml(`${timer.name}, ${statusLabel}, ${timeText}${timer.isCountUp ? '' : ' remaining'}`)}">
            <div class="active-timer-card-top">
                <div class="active-timer-identity">
                    <span class="active-timer-category">${escapeHtml(timer.categoryLabel)}</span>
                    ${showModeLabel ? `<span class="active-timer-mode">${escapeHtml(timer.modeLabel)}</span>` : ''}
                </div>
                <span class="active-timer-status ${timer.status}">
                    <span class="status-dot" aria-hidden="true"></span>
                    ${escapeHtml(statusLabel)}
                </span>
            </div>
            <h3 class="active-timer-name">${escapeHtml(timer.name)}</h3>
            ${routineContext}
            <div class="active-timer-time${timer.isOvertime ? ' overtime' : ''}">${timeText}</div>
            ${showProgress ? `
            <div class="active-timer-progress" role="progressbar" aria-label="Timer progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(timer.progressPercent)}">
                <span class="active-timer-progress-fill" style="width: ${timer.progressPercent}%;"></span>
            </div>` : ''}
            <div class="active-timer-meta">${metaChips.join('')}</div>
            <div class="active-timer-actions">
                <button class="btn-chip primary timer-toggle-btn" data-timer-action="toggle" data-timer-key="${escapeHtml(timer.key)}" type="button">${toggleLabel}</button>
                <button class="btn-chip subtle timer-open-btn" data-timer-action="open" data-timer-key="${escapeHtml(timer.key)}" type="button">Open</button>
                <details class="timer-more-menu" data-timer-key="${escapeHtml(timer.key)}">
                    <summary class="btn-chip subtle" aria-label="More actions for ${escapeHtml(timer.name)}">More</summary>
                    <div class="timer-more-actions">
                        ${adjustActions}
                        ${isRoutine ? '' : `<button class="btn-chip subtle timer-more-action" data-timer-action="reset" data-timer-key="${escapeHtml(timer.key)}" type="button">Reset</button>`}
                        <button class="btn-chip subtle timer-more-action danger" data-timer-action="stop" data-timer-key="${escapeHtml(timer.key)}" type="button">${escapeHtml(stopLabel)}</button>
                    </div>
                </details>
            </div>
        </article>
    `;
}

function renderCompletedTimerCard(entry, now = Date.now()) {
    const categoryLabel = CATEGORY_META[entry.category]?.label || entry.category;
    const modeLabel = MODE_NAME_MAP[entry.mode] || entry.mode;
    const contextLabel = modeLabel && modeLabel !== categoryLabel
        ? `${categoryLabel} · ${modeLabel}`
        : categoryLabel;
    return `
        <article class="completed-timer-card" data-category="${escapeHtml(entry.category)}">
            <span class="completed-timer-check" aria-hidden="true">✓</span>
            <div class="completed-timer-details">
                <h3>${escapeHtml(entry.name)}</h3>
                <span class="completed-timer-context">${escapeHtml(contextLabel)}</span>
            </div>
            <div class="completed-timer-figures">
                <span class="completed-timer-duration">${formatDurationSeconds(entry.durationSeconds)}</span>
                <time class="completed-timer-when" datetime="${new Date(entry.completedAt).toISOString()}">${escapeHtml(formatTimerClock(entry.completedAt, now))}</time>
            </div>
        </article>
    `;
}

function updateActiveTimersSummary(model) {
    if (summaryRunningCount) summaryRunningCount.textContent = String(model.counts.running);
    if (summaryPausedCount) summaryPausedCount.textContent = String(model.counts.paused);
    if (summaryCompletedCount) summaryCompletedCount.textContent = String(model.counts.completed);

    if (activeTimersSummary) {
        activeTimersSummary.dataset.running = String(model.counts.running);
        activeTimersSummary.dataset.paused = String(model.counts.paused);
        activeTimersSummary.dataset.completed = String(model.counts.completed);
    }
    if (activeTimersDashboard) {
        activeTimersDashboard.dataset.activeCount = String(model.active.length);
    }
}

function updateActiveTimersLiveFields(model) {
    if (!activeTimersList) return;
    model.active.forEach(timer => {
        const card = activeTimersList.querySelector(`[data-timer-key="${timer.key}"]`);
        if (!card) return;

        const timeEl = card.querySelector('.active-timer-time');
        if (timeEl) {
            timeEl.textContent = `${timer.isOvertime ? '-' : ''}${formatDurationSeconds(timer.displaySeconds)}`;
        }
        const fill = card.querySelector('.active-timer-progress-fill');
        if (fill) fill.style.width = `${timer.progressPercent}%`;
        const progress = card.querySelector('.active-timer-progress');
        if (progress) progress.setAttribute('aria-valuenow', String(Math.round(timer.progressPercent)));
    });
}

function renderActiveTimersDashboard(force = false) {
    if (!activeTimersList) return;

    const now = Date.now();
    const model = buildActiveTimersModel(now);
    updateActiveTimersSummary(model);
    updateActiveTimersBadge();

    const signature = [
        model.active.map(timer => `${timer.key}:${timer.status}:${timer.mode}:${timer.name}:${timer.routineStepIndex ?? ''}:${timer.statusLabel || ''}`).join('|'),
        model.completed.map(entry => entry.id).join('|'),
        displayPrefs?.info?.startTime ? 'start' : '',
        displayPrefs?.info?.endTime ? 'end' : '',
        displayPrefs?.timeFormat || 'auto'
    ].join('#');

    if (!force && signature === activeTimersLastSignature) {
        updateActiveTimersLiveFields(model);
        return;
    }
    activeTimersLastSignature = signature;

    const openMenus = new Set(
        Array.from(activeTimersList.querySelectorAll('.timer-more-menu[open]'))
            .map(menu => menu.dataset.timerKey)
            .filter(Boolean)
    );

    activeTimersList.innerHTML = model.active.map(timer => renderActiveTimerCard(timer, now)).join('');
    activeTimersList.querySelectorAll('.timer-more-menu[open]').forEach(menu => menu.removeAttribute('open'));
    openMenus.forEach(key => {
        const menu = activeTimersList.querySelector(`.timer-more-menu[data-timer-key="${key}"]`);
        if (menu) menu.setAttribute('open', '');
    });

    if (activeTimersEmpty) {
        activeTimersEmpty.classList.toggle('hidden', model.active.length > 0);
    }

    if (completedTimersSection) {
        completedTimersSection.classList.toggle('hidden', model.completed.length === 0);
    }
    if (completedTimersList) {
        completedTimersList.innerHTML = model.completed.map(entry => renderCompletedTimerCard(entry, now)).join('');
    }
}

function startActiveTimersTicker() {
    if (activeTimersIntervalId) return;
    activeTimersIntervalId = setInterval(() => {
        if (currentView !== 'timers') return;
        renderActiveTimersDashboard();
    }, 1000);
}

function stopActiveTimersTicker() {
    if (!activeTimersIntervalId) return;
    clearInterval(activeTimersIntervalId);
    activeTimersIntervalId = null;
}

function setActiveTimersNavState(isActive) {
    [activeTimersBtn, mobileActiveTimersBtn].forEach(btn => {
        if (!btn) return;
        btn.classList.toggle('active', isActive);
        if (isActive) {
            btn.setAttribute('aria-current', 'page');
        } else {
            btn.removeAttribute('aria-current');
        }
    });
}

function openActiveTimersDashboard() {
    if (currentView === 'timers') {
        renderActiveTimersDashboard(true);
        return;
    }

    if (currentMode !== 'multi' && currentMode !== 'grill') {
        snapshotCurrentCategoryState();
    }

    // Make sure background timer loops run so completions are detected while viewing the dashboard.
    if (multiTimers.some(timer => timer.isRunning)) startMultiTimerLoop();
    if (grillTimers.some(timer => timer.isRunning)) startGrillLoop();

    currentView = 'timers';
    document.body.classList.add('timers-view');
    if (activeTimersDashboard) {
        activeTimersDashboard.classList.remove('hidden');
        activeTimersDashboard.setAttribute('aria-hidden', 'false');
    }
    categoryBtns.forEach(btn => btn.classList.remove('active'));
    setActiveTimersNavState(true);
    renderActiveTimersDashboard(true);
    startActiveTimersTicker();

    const title = document.getElementById('active-timers-title');
    if (title) title.focus({ preventScroll: true });
}

function hideActiveTimersDashboard() {
    if (currentView !== 'timers') return;
    currentView = 'category';
    document.body.classList.remove('timers-view');
    if (activeTimersDashboard) {
        activeTimersDashboard.classList.add('hidden');
        activeTimersDashboard.setAttribute('aria-hidden', 'true');
    }
    setActiveTimersNavState(false);
    stopActiveTimersTicker();
}

function getActiveTimerByKey(key) {
    const model = buildActiveTimersModel();
    return model.active.find(timer => timer.key === key) || null;
}

function syncMainTimerForegroundIfNeeded(timer) {
    if (!timer || !isTimerSelected(timer)) return;
    syncTimerStateToForeground(timer);
    updateDisplay();
    updateCategoryTimerTabs();
}

function resumeMainTimerFromDashboard(timer) {
    if (!timer) return;
    if (!timer.run) startTimerRun(timer, { silent: true });
    syncMainTimerForegroundIfNeeded(timer);
    updateActiveTimerBanner();
    updateCategoryTimerTabs();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
}

function resetMainTimerFromDashboard(timer) {
    if (!timer) return;
    const state = timer.state || (timer.state = {});
    const mode = getTimerMode(timer);
    timer.run = null;

    let defaultDuration = getTimerDefaultDuration(timer, mode);
    if (mode === 'deadline') {
        state.deadlineTarget = null;
        defaultDuration = 0;
    }

    state.currentSessionDuration = defaultDuration;
    state.timeLeft = defaultDuration;
    state.sessionStartedAt = null;
    state.elapsedFlowtime = 0;
    state.isOvertime = false;
    state.sessionInterruptions = 0;
    state.sessionPausedTime = 0;
    state.pauseStartTime = null;

    if (timer.category === 'sport') {
        state.currentCycle = 1;
        state.currentSet = 1;
        state.intervalPhase = 'work';
        state.isIntervalRest = false;
    }
    if (mode === 'breath') {
        state.breathPhaseIndex = 0;
        state.breathTimeInPhase = 0;
    }
    if (mode === 'turns') {
        state.currentTurnIndex = 0;
    }

    if (isTimerSelected(timer)) {
        syncTimerStateToForeground(timer);
        if (mode === 'deadline') {
            deadlineTarget = null;
            localStorage.removeItem('pomodoroDeadline');
        }
        isRunning = false;
        startBtn.textContent = 'Start';
        updateDisplay();
    }

    saveTimerSessionState();
    updateActiveTimerBanner();
    updateCategoryTimerTabs();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
}

function stopMainTimerFromDashboard(timer) {
    if (!timer) return;
    if (timer.run) pauseTimerRun(timer, { silent: true });
    const state = timer.state;
    if (state) {
        state.sessionStartedAt = null;
        if (getTimerMode(timer) === 'flowtime') state.elapsedFlowtime = 0;
    }
    if (isTimerSelected(timer)) {
        sessionStartedAt = null;
        if (getTimerMode(timer) === 'flowtime') elapsedFlowtime = 0;
        isRunning = false;
        startBtn.textContent = 'Start';
        updateDisplay();
    }
    saveTimerSessionState();
    updateActiveTimerBanner();
    updateCategoryTimerTabs();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
}

function adjustMainTimerFromDashboard(timer, deltaSeconds) {
    if (!timer || !deltaSeconds) return;
    const now = Date.now();
    const state = timer.state;
    if (!state) return;
    const mode = getTimerMode(timer);

    if (mode === 'deadline') {
        if (!state.deadlineTarget) return;
        state.deadlineTarget = Math.max(now + 1000, state.deadlineTarget + (deltaSeconds * 1000));
        state.timeLeft = Math.max(0, Math.floor((state.deadlineTarget - now) / 1000));
        if (isTimerSelected(timer)) {
            syncTimerStateToForeground(timer);
            localStorage.setItem('pomodoroDeadline', String(deadlineTarget));
            updateDisplay();
        }
        saveTimerSessionState();
        updateActiveTimerBanner();
        return;
    }

    const currentRemaining = getTimerDisplaySeconds(timer, now);
    const nextRemaining = Math.max(0, currentRemaining + deltaSeconds);
    state.currentSessionDuration = Math.max(1, (state.currentSessionDuration || 0) + deltaSeconds);
    state.timeLeft = nextRemaining;

    if (timer.run) {
        timer.run.expectedEndTime = now + (nextRemaining * 1000);
        if (nextRemaining <= 0) timer.run.expectedEndTime = now;
    }

    if (isTimerSelected(timer)) {
        syncTimerStateToForeground(timer);
        updateDisplay();
    }
    saveTimerSessionState();
    updateActiveTimerBanner();
    updateCategoryTimerTabs();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
}

function adjustMultiTimerDuration(id, deltaSeconds) {
    const timer = multiTimers.find(item => item.id === id);
    if (!timer || !deltaSeconds) return;
    const now = Date.now();
    const remaining = timer.isRunning && timer.expectedEndTime
        ? Math.max(0, Math.ceil((timer.expectedEndTime - now) / 1000))
        : Math.max(0, timer.timeLeft || 0);
    const nextRemaining = Math.max(0, remaining + deltaSeconds);

    timer.totalDuration = Math.max(1, (timer.totalDuration || timer.duration || 0) + deltaSeconds);
    timer.duration = timer.totalDuration;
    timer.timeLeft = nextRemaining;
    if (timer.isRunning) timer.expectedEndTime = now + (nextRemaining * 1000);

    renderTimerCards();
    saveMultiTimers();
    checkMultiTimerLoop();
    updateCategoryRunningIndicators();
}

function adjustGrillTimerDuration(id, deltaSeconds) {
    const timer = grillTimers.find(item => item.id === id);
    if (!timer || !deltaSeconds) return;
    const now = Date.now();
    const remaining = timer.isRunning && timer.expectedEndTime
        ? Math.max(0, Math.ceil((timer.expectedEndTime - now) / 1000))
        : Math.max(0, timer.timeLeft || 0);
    const nextRemaining = Math.max(0, remaining + deltaSeconds);

    timer.totalDuration = Math.max(1, (timer.totalDuration || timer.duration || 0) + deltaSeconds);
    timer.duration = timer.totalDuration;
    timer.timeLeft = nextRemaining;
    if (timer.isRunning) timer.expectedEndTime = now + (nextRemaining * 1000);

    renderGrillCards();
    saveGrillTimers();
    checkGrillLoop();
    updateCategoryRunningIndicators();
}

function getMainTimerForDashboardEntry(timer) {
    if (!timer || timer.source !== 'main') return null;
    return getTimerById(timer.timerId);
}

function toggleActiveTimer(timer) {
    if (timer.source === 'routine') {
        if (!activeRoutine) return;
        if (activeRoutine.awaitingTransition || activeRoutine.status === 'awaiting-transition') {
            continueRoutine();
        } else if (activeRoutine.isPaused) {
            resumeRoutine();
        } else {
            pauseRoutine();
        }
        return;
    }
    if (timer.source === 'main') {
        const mainTimer = getMainTimerForDashboardEntry(timer);
        if (!mainTimer) return;
        if (mainTimer.run) {
            pauseTimerRun(mainTimer, { silent: true });
        } else {
            resumeMainTimerFromDashboard(mainTimer);
        }
        return;
    }
    if (timer.source === 'multi') {
        toggleMultiTimer(timer.timerId);
        return;
    }
    if (timer.source === 'grill') {
        toggleGrillTimer(timer.timerId);
    }
}

function resetActiveTimer(timer) {
    if (timer.source === 'main') {
        resetMainTimerFromDashboard(getMainTimerForDashboardEntry(timer));
    } else if (timer.source === 'multi') {
        resetMultiTimer(timer.timerId);
    } else if (timer.source === 'grill') {
        resetGrillTimer(timer.timerId);
    }
}

function stopActiveTimer(timer) {
    if (timer.source === 'routine') {
        stopRoutine();
    } else if (timer.source === 'main') {
        stopMainTimerFromDashboard(getMainTimerForDashboardEntry(timer));
    } else if (timer.source === 'multi') {
        deleteTimer(timer.timerId);
    } else if (timer.source === 'grill') {
        deleteGrillTimer(timer.timerId);
    }
}

function adjustActiveTimer(timer, deltaSeconds) {
    if (timer.source === 'main') {
        adjustMainTimerFromDashboard(getMainTimerForDashboardEntry(timer), deltaSeconds);
    } else if (timer.source === 'multi') {
        adjustMultiTimerDuration(timer.timerId, deltaSeconds);
    } else if (timer.source === 'grill') {
        adjustGrillTimerDuration(timer.timerId, deltaSeconds);
    }
}

function highlightOpenedTimer(card, focusTarget = null) {
    if (!card) return;
    card.classList.add('timer-card-highlight');
    if (focusTarget) {
        focusTarget.focus({ preventScroll: true });
    }
    setTimeout(() => card.classList.remove('timer-card-highlight'), 1800);
}

function openActiveTimer(timer) {
    if (timer.source === 'routine') {
        openRoutinesExecution();
        return;
    }
    if (timer.source === 'main') {
        switchCategory(timer.category, { restore: true, targetMode: timer.mode, timerId: timer.timerId });
        requestAnimationFrame(() => {
            const stage = document.querySelector('.timer-stage');
            if (stage) {
                stage.classList.add('timer-stage-highlight');
                setTimeout(() => stage.classList.remove('timer-stage-highlight'), 1800);
            }
            if (startBtn) startBtn.focus({ preventScroll: true });
        });
        return;
    }

    if (timer.source === 'multi') {
        switchCategory('kitchen', { restore: true, targetMode: 'multi' });
        requestAnimationFrame(() => {
            const card = document.getElementById(`timer-card-${timer.timerId}`);
            if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
            highlightOpenedTimer(card, card ? card.querySelector('.card-btn') : null);
        });
        return;
    }

    if (timer.source === 'grill') {
        switchCategory('kitchen', { restore: true, targetMode: 'grill' });
        requestAnimationFrame(() => {
            const card = document.getElementById(`grill-card-${timer.timerId}`);
            if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
            highlightOpenedTimer(card, card ? card.querySelector('.card-btn') : null);
        });
    }
}

async function handleActiveTimersAction(event) {
    const button = event.target.closest('[data-timer-action]');
    if (!button) return;

    event.preventDefault();
    const timer = getActiveTimerByKey(button.dataset.timerKey);
    if (!timer) {
        renderActiveTimersDashboard(true);
        return;
    }

    switch (button.dataset.timerAction) {
        case 'toggle':
            await toggleActiveTimer(timer);
            break;
        case 'reset':
            resetActiveTimer(timer);
            break;
        case 'stop':
            stopActiveTimer(timer);
            break;
        case 'add':
            adjustActiveTimer(timer, 60);
            break;
        case 'subtract':
            adjustActiveTimer(timer, -60);
            break;
        case 'open':
            openActiveTimer(timer);
            return;
        default:
            return;
    }

    renderActiveTimersDashboard(true);
}

// --- Initialization ---

function init() {
    if (typeof APP_VERSION !== 'undefined' && typeof BUILD_TIME !== 'undefined') {
        console.log(`Pomodoro Timer v${APP_VERSION} (Build ${BUILD_TIME}) - Loaded`);
    } else {
        console.log('Pomodoro Timer - Loaded');
    }

    circle.style.strokeDasharray = `${circumference} ${circumference}`;
    circle.style.strokeDashoffset = circumference;
    phaseCircle.style.strokeDasharray = `${phaseCircumference} ${phaseCircumference}`;
    phaseCircle.style.strokeDashoffset = phaseCircumference;

    // Load config from localStorage
    const savedModes = localStorage.getItem('pomodoroModes');
    if (savedModes) {
        modes = JSON.parse(savedModes);
        categoryStates.focus.timeLeft = modes.focus * 60;
        categoryStates.focus.currentSessionDuration = modes.focus * 60;
    }

    const savedHistory = localStorage.getItem('pomodoroHistory');
    if (savedHistory) {
        history = JSON.parse(savedHistory);
        sanitizeHistory();
    }

    const savedGoals = localStorage.getItem('pomodoroGoals');
    if (savedGoals) {
        goals = JSON.parse(savedGoals);
    }

    inputs.focus.value = modes.focus;
    inputs.short.value = modes.short;
    inputs.long.value = modes.long;
    inputs.dailyGoal.value = goals.daily;
    inputs.weeklyGoal.value = goals.weekly;

    const savedSessionSettings = localStorage.getItem('pomodoroSessionSettings');
    if (savedSessionSettings) {
        const settings = JSON.parse(savedSessionSettings);
        autoStartBreaks = settings.autoStartBreaks ?? settings.autoTransition ?? true;
        autoStartWork = settings.autoStartWork ?? settings.autoTransition ?? true;
        longBreakInterval = settings.longBreakInterval ?? 4;
        focusCount = settings.focusCount ?? 0;
        flowtimeRatio = settings.flowtimeRatio ?? 5;
    }
    inputs.autoStartBreaks.checked = autoStartBreaks;
    inputs.autoStartWork.checked = autoStartWork;
    inputs.longBreakInterval.value = longBreakInterval;
    inputs.flowtimeRatio.value = flowtimeRatio;

    loadSettings();

    const savedTheme = localStorage.getItem('pomodoroTheme');
    if (savedTheme) {
        theme = savedTheme;
    }
    inputs.theme.value = theme;
    applyTheme(theme);

    // Load Deadline without hijacking user's active category
    const savedDeadline = localStorage.getItem('pomodoroDeadline');
    if (savedDeadline) {
        const target = parseInt(savedDeadline);
        if (target > Date.now()) {
            deadlineTarget = target;
            const date = new Date(deadlineTarget);
            const localIso = new Date(date.getTime() - (date.getTimezoneOffset() * 60000)).toISOString().slice(0, 16);
            if (deadlineInput) deadlineInput.value = localIso;
        } else {
            localStorage.removeItem('pomodoroDeadline');
        }
    }

    // Load Turns Config
    const savedTurns = localStorage.getItem('pomodoroTurns');
    if (savedTurns) {
        const turnsData = JSON.parse(savedTurns);
        turnsNames = turnsData.names || [];
        currentTurnIndex = turnsData.currentIndex || 0;
        autoAdvanceTurns = turnsData.autoAdvance || false;
        autoStartTurns = turnsData.autoStart || false;
        turnDuration = turnsData.duration || 10;

        if (turnDurationInput) turnDurationInput.value = turnDuration;
        if (autoAdvanceTurnsToggle) autoAdvanceTurnsToggle.checked = autoAdvanceTurns;
        if (autoStartTurnsToggle) autoStartTurnsToggle.checked = autoStartTurns;
        categoryStates.family.timeLeft = turnDuration * 60;
        categoryStates.family.currentSessionDuration = turnDuration * 60;
        renderChildrenList();
    }

    // Set Version Display
    if (typeof APP_VERSION !== 'undefined' && typeof BUILD_TIME !== 'undefined') {
        const versionEl = document.getElementById('app-version');
        if (versionEl) versionEl.textContent = `v${APP_VERSION} (Build ${BUILD_TIME})`;
    }

    // Load routines and execution settings, then seed/restore timers.
    loadRoutines();
    loadRoutineSettings();

    // Seed one timer per category only after user settings are loaded, then restore saved timers.
    initializeCategoryTimers();
    restoreTimerSessionState();
    const savedCategory = localStorage.getItem('pomodoroActiveCategory');
    const initialCategory = CATEGORY_META[savedCategory] ? savedCategory : 'focus';

    switchCategory(initialCategory, { restore: true });
    restoreRoutineExecutionState();
    renderRoutinesList();
    updateRoutineNavIndicator();

    // Resume the ticker when any timer survived reload, even if the selected category timer is idle.
    if (anyMainTimerRunning() || isRoutineLive()) {
        if (activeRun) {
            syncActiveRunToClock(activeRun);
            if (isViewingActiveRun()) {
                applyCategoryState(currentCategory, currentMode);
                isRunning = true;
                startBtn.textContent = currentMode === 'flowtime' ? 'Stop & Break' : 'Pause';
                updateDisplay();
            }
        }
        startTickerLoop();
        updateActiveTimerBanner();
        updateCategoryTimerTabs();
        if (activeRoutine) updateRoutineExecutionUI();
    }

    initReliabilityFeatures();

    if (nextTurnBtn) nextTurnBtn.onclick = () => nextTurn(true);

    // Turns event listeners
    if (addChildBtn) addChildBtn.addEventListener('click', () => {
        const name = childNameInput.value.trim();
        if (name) {
            turnsNames.push(name);
            childNameInput.value = '';
            saveTurnsConfig();
            renderChildrenList();
            if (currentMode === 'turns') updateDisplay();
        }
    });

    if (childNameInput) childNameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && addChildBtn) {
            e.preventDefault();
            addChildBtn.click();
        }
    });

    if (turnDurationInput) turnDurationInput.addEventListener('change', () => {
        turnDuration = Math.max(1, parseInt(turnDurationInput.value) || 10);
        saveTurnsConfig();
        if (!(activeRun && activeRun.category === 'family')) {
            categoryStates.family.timeLeft = turnDuration * 60;
            categoryStates.family.currentSessionDuration = turnDuration * 60;
            if (currentMode === 'turns') {
                resetTimer();
            }
        }
    });

    if (cookingNameInput) {
        const syncCookingName = () => {
            cookingName = cookingNameInput.value.trim();
            const timer = getSelectedTimer();
            if (timer && getTimerMode(timer) === 'cooking') {
                timer.state.cookingName = cookingName;
                updateActiveTimerBanner();
            }
        };
        cookingNameInput.addEventListener('input', syncCookingName);
        cookingNameInput.addEventListener('change', () => {
            syncCookingName();
            saveTimerSessionState();
        });
    }

    if (autoAdvanceTurnsToggle) autoAdvanceTurnsToggle.addEventListener('change', () => {
        autoAdvanceTurns = autoAdvanceTurnsToggle.checked;
        saveTurnsConfig();
    });

    if (autoStartTurnsToggle) autoStartTurnsToggle.addEventListener('change', () => {
        autoStartTurns = autoStartTurnsToggle.checked;
        saveTurnsConfig();
    });

    extendBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const mins = parseInt(btn.dataset.extend);
            if (mins) extendTurn(mins);
        });
    });

    // Sport Interval & Multi-Set Listeners
    [intervalWorkInput, intervalRestInput, intervalCyclesInput, intervalSetsInput, intervalSetPauseInput].forEach(input => {
        if (input) input.addEventListener('input', () => {
            readIntervalInputs();
            activeSportPresetId = null;
            if (intervalCyclesLabel) intervalCyclesLabel.textContent = (currentMode === 'sets' || intervalSets > 1) ? 'Cycles / Set' : 'Cycles';
            if (isIntervalMode(currentMode) && !isRunning) {
                currentCycle = 1;
                currentSet = 1;
                intervalPhase = 'work';
                isIntervalRest = false;
                timeLeft = intervalWorkTime;
                currentSessionDuration = intervalWorkTime;
            }
            updateIntervalSummary();
            renderSportPresets();
            snapshotCurrentCategoryState();
            saveTimerSessionState();
            if (isIntervalMode(currentMode)) updateDisplay();
        });
    });

    sportPresetTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const group = tab.dataset.sportGroup;
            if (!group || !SPORT_PRESETS[group]) return;
            activeSportPresetGroup = group;
            renderSportPresets();
        });
    });

    if (sportPresetsGrid) {
        sportPresetsGrid.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-sport-preset-id]');
            if (!btn) return;
            applySportPreset(btn.dataset.sportPresetId);
        });
    }

    if (addIntervalExerciseBtn && intervalExerciseInput) {
        const addExercise = () => {
            const name = intervalExerciseInput.value.trim();
            if (!name) return;
            intervalExercises.push(name);
            intervalExerciseInput.value = '';
            activeSportPresetId = null;
            renderIntervalExercisesList();
            renderSportPresets();
            snapshotCurrentCategoryState();
            saveTimerSessionState();
            updateDisplay();
            intervalExerciseInput.focus();
        };
        addIntervalExerciseBtn.addEventListener('click', addExercise);
        intervalExerciseInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                addExercise();
            }
        });
    }

    if (intervalExercisesList) {
        intervalExercisesList.addEventListener('input', (e) => {
            const input = e.target.closest('[data-exercise-index]');
            if (!input) return;
            const idx = parseInt(input.dataset.exerciseIndex, 10);
            if (!Number.isInteger(idx) || idx < 0 || idx >= intervalExercises.length) return;
            intervalExercises[idx] = input.value;
            activeSportPresetId = null;
            snapshotCurrentCategoryState();
            saveTimerSessionState();
            updateDisplay();
        });
        intervalExercisesList.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-remove-exercise]');
            if (!btn) return;
            const idx = parseInt(btn.dataset.removeExercise, 10);
            if (!Number.isInteger(idx) || idx < 0 || idx >= intervalExercises.length) return;
            intervalExercises.splice(idx, 1);
            activeSportPresetId = null;
            renderIntervalExercisesList();
            renderSportPresets();
            snapshotCurrentCategoryState();
            saveTimerSessionState();
            updateDisplay();
        });
    }

    if (clearIntervalExercisesBtn) {
        clearIntervalExercisesBtn.addEventListener('click', () => {
            intervalExercises = [];
            activeSportPresetId = null;
            renderIntervalExercisesList();
            renderSportPresets();
            snapshotCurrentCategoryState();
            saveTimerSessionState();
            updateDisplay();
        });
    }

    // Utility Countdown Preset Chips
    countdownPresetChips.forEach(chip => {
        chip.addEventListener('click', () => {
            const mins = parseInt(chip.dataset.countdownMins);
            if (!mins) return;
            countdownPresetMins = mins;
            countdownPresetChips.forEach(c => c.classList.toggle('active', c === chip));
            if (currentMode === 'countdown') {
                if (isViewingActiveRun()) pauseTimer();
                currentSessionDuration = mins * 60;
                timeLeft = currentSessionDuration;
                updateDisplay();
                saveTimerSessionState();
            }
        });
    });

    // Background Banner Actions
    if (returnActiveBtn) {
        returnActiveBtn.addEventListener('click', () => {
            const timer = getTimerById(bannerTimerId);
            if (timer) {
                switchCategory(timer.category, {
                    restore: true,
                    targetMode: getTimerMode(timer),
                    timerId: timer.id
                });
            }
        });
    }

    if (bannerPauseBtn) {
        bannerPauseBtn.addEventListener('click', () => {
            const timer = getTimerById(bannerTimerId);
            if (!timer || !timer.run) return;
            if (timer.run.mode === 'flowtime') {
                switchCategory(timer.category, {
                    restore: true,
                    targetMode: 'flowtime',
                    timerId: timer.id
                });
                stopFlowtime();
            } else {
                pauseTimerRun(timer);
            }
        });
    }

    window.addEventListener('beforeunload', () => {
        saveTimerSessionState();
    });

    // Timer display, audio, fullscreen & central controls
    bindTimerSettingsUI();
    bindCentralTimerControls();
    syncDisplaySettingsUI();
    updateDisplay();
    updateCategoryRunningIndicators();
}

function saveTurnsConfig() {
    localStorage.setItem('pomodoroTurns', JSON.stringify({
        names: turnsNames,
        currentIndex: currentTurnIndex,
        autoAdvance: autoAdvanceTurns,
        autoStart: autoStartTurns,
        duration: turnDuration
    }));
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function renderChildrenList() {
    if (!childrenList) return;
    childrenList.innerHTML = '';
    turnsNames.forEach((name, index) => {
        const li = document.createElement('li');
        li.className = 'child-item';
        if (index === currentTurnIndex && currentMode === 'turns') {
            li.classList.add('active-turn');
        }
        const span = document.createElement('span');
        span.textContent = name;
        const removeBtn = document.createElement('button');
        removeBtn.className = 'remove-child-btn';
        removeBtn.dataset.index = index;
        removeBtn.type = 'button';
        removeBtn.textContent = '✕';
        li.appendChild(span);
        li.appendChild(removeBtn);
        childrenList.appendChild(li);
    });

    childrenList.querySelectorAll('.remove-child-btn').forEach(btn => {
        btn.onclick = () => {
            const idx = parseInt(btn.dataset.index);
            turnsNames.splice(idx, 1);
            if (currentTurnIndex >= turnsNames.length) {
                currentTurnIndex = Math.max(0, turnsNames.length - 1);
            }
            saveTurnsConfig();
            renderChildrenList();
            if (currentMode === 'turns') updateDisplay();
        };
    });
}

// --- Helpers ---

function formatTime(seconds) {
    const safeSeconds = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(safeSeconds / 60);
    const secs = safeSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function formatDeadlineShort(target = deadlineTarget) {
    if (!target) return '--';
    const diff = target - Date.now();
    if (diff <= 0) return "Time's up!";
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return days > 0 ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m`;
}

function setProgress(percent, el = circle, circ = circumference) {
    const currentCirc = el.getTotalLength ? el.getTotalLength() : circ;
    const clamped = Math.max(0, Math.min(100, percent));
    const offset = currentCirc - (clamped / 100) * currentCirc;
    el.style.strokeDashoffset = offset;
}

// --- Central Timer Experience (Layer 3: controls & contextual information) ---

function formatDurationSeconds(totalSeconds) {
    const safe = Math.max(0, Math.floor(totalSeconds || 0));
    const hours = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hours > 0) {
        return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function getActiveVisualisation(modeOverride = null) {
    const mode = modeOverride || currentMode;
    if (!window.TimerEngine || !displayPrefs) return 'circular';
    return window.TimerEngine.resolveVisualisation(displayPrefs, currentCategory, mode);
}

function getTimerStatus() {
    if (isRunning && isViewingActiveRun()) return 'running';

    if (
        completionState &&
        completionState.category === currentCategory &&
        (Date.now() - completionState.at) < 12000
    ) {
        return 'completed';
    }

    if (!isRunning && currentMode === 'turns' && isOvertime) return 'paused';

    const hasElapsed = currentSessionDuration > 0
        ? timeLeft < currentSessionDuration
        : (timeLeft > 0 || elapsedFlowtime > 0);

    if (!isRunning && sessionStartedAt && hasElapsed) return 'paused';
    if (!isRunning && currentSessionDuration > 0 && timeLeft <= 0) return 'completed';
    return 'ready';
}

function getStartedTimestamp() {
    if (currentMode === 'flowtime' || currentMode === 'stopwatch') {
        if (isRunning && isViewingActiveRun() && activeRun) return activeRun.expectedStartTime;
        return expectedStartTime || sessionStartedAt || null;
    }
    if (currentMode === 'turns' && isOvertime) {
        if (isRunning && isViewingActiveRun() && activeRun) return activeRun.expectedStartTime;
        return expectedStartTime || sessionStartedAt || null;
    }
    if (currentMode === 'deadline') return null;
    return sessionStartedAt || null;
}

function getExpectedEndTimestamp() {
    if (currentMode === 'deadline') return deadlineTarget || null;
    if (isViewingActiveRun() && activeRun && activeRun.expectedEndTime) {
        return activeRun.expectedEndTime;
    }
    if (isViewingActiveRun() && expectedEndTime) return expectedEndTime;
    return null;
}

function buildTimerViewModelForDisplay() {
    if (!window.TimerEngine) return null;

    return window.TimerEngine.buildTimerViewModel({
        category: currentCategory,
        mode: currentMode,
        status: getTimerStatus(),
        timeLeft,
        currentSessionDuration,
        elapsedFlowtime,
        startedAt: getStartedTimestamp(),
        expectedEndTime: getExpectedEndTimestamp(),
        isOvertime: currentMode === 'turns' && isOvertime,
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
        taskTitle: currentTaskText ? currentTaskText.textContent : '',
        now: Date.now()
    });
}

function renderSessionTimeline(viewModel) {
    if (!sessionTimelineEl) return;

    const items = viewModel && viewModel.timeline ? viewModel.timeline.items : null;
    if (!items || items.length < 2) {
        sessionTimelineEl.classList.add('hidden');
        sessionTimelineEl.innerHTML = '';
        return;
    }

    const activeIndex = Math.max(0, viewModel.timeline.activeIndex || 0);
    let visible = items.map((item, index) => ({ ...item, index }));
    let omittedBefore = false;
    let omittedAfter = false;

    // Keep very long sequences compact while still showing context around the current step
    if (visible.length > 18) {
        const start = Math.max(0, activeIndex - 3);
        const end = Math.min(visible.length, activeIndex + 6);
        omittedBefore = start > 0;
        omittedAfter = end < visible.length;
        visible = visible.slice(start, end);
    }

    const steps = [];
    if (omittedBefore) steps.push('<span class="timeline-arrow" aria-hidden="true">…</span>');

    visible.forEach(item => {
        const duration = item.durationMins
            ? item.durationMins
            : (item.durationSeconds ? Math.round(item.durationSeconds / 60) : null);
        const durationText = duration ? ` · ${duration}m` : '';
        const classes = [
            'timeline-step',
            item.type === 'rest' ? 'rest' : 'work',
            item.state === 'completed' ? 'completed' : '',
            item.state === 'current' ? 'current' : ''
        ].filter(Boolean).join(' ');
        steps.push(
            `<span class="${classes}" title="${escapeHtml(item.label)}${durationText}">` +
            `${escapeHtml(item.label)}${durationText}</span>`
        );
    });

    if (omittedAfter) steps.push('<span class="timeline-arrow" aria-hidden="true">…</span>');

    sessionTimelineEl.innerHTML = steps.join('<span class="timeline-arrow" aria-hidden="true">→</span>');
    sessionTimelineEl.classList.remove('hidden');
}

function updateStatusBadge(status) {
    if (!timerStatusBadge) return;
    const labels = {
        ready: 'Ready',
        running: 'Running',
        paused: 'Paused',
        completed: 'Completed'
    };
    timerStatusBadge.textContent = labels[status] || labels.ready;
    timerStatusBadge.className = `status-badge ${status}`;
}

function buildStageActivityLabel(viewModel) {
    if (!viewModel) return '';

    if (currentMode === 'turns' && turnsNames.length > 0) {
        return turnsNames[currentTurnIndex] || '';
    }
    if (currentMode === 'cooking') {
        return cookingName || 'Cooking Timer';
    }
    if (currentMode === 'focus' && viewModel.activityLabel) {
        return viewModel.activityLabel;
    }
    if (isIntervalMode(currentMode)) {
        const phase = intervalPhase || (isIntervalRest ? 'rest' : 'work');
        const setPrefix = intervalSets > 1 ? `Set ${currentSet}/${intervalSets} · ` : '';
        if (phase === 'set_pause') {
            return `Set ${currentSet} of ${intervalSets} Complete · Pause`;
        }
        if (phase === 'work') {
            const ex = getIntervalExerciseName({ intervalExercises, currentCycle });
            if (ex) return `${setPrefix}Round ${currentCycle}/${totalIntervalCycles} · ${ex}`;
        }
        const phaseLabel = phase === 'rest' ? 'Rest' : 'Work';
        return `${setPrefix}Round ${currentCycle} of ${totalIntervalCycles} · ${phaseLabel}`;
    }
    if (currentMode === 'breath' && breathInstruction && !breathInstruction.classList.contains('hidden')) {
        return `Breathing · ${MODE_NAME_MAP[currentMode] || 'Breathing'}`;
    }
    return '';
}

function updateStageContext(viewModel, status) {
    const activity = buildStageActivityLabel(viewModel);
    if (stageActivityTag) {
        if (activity) {
            stageActivityTag.textContent = activity;
            stageActivityTag.classList.remove('hidden');
        } else {
            stageActivityTag.classList.add('hidden');
            stageActivityTag.textContent = '';
        }
    }

    if (fullscreenActivityLabel) {
        const categoryLabel = CATEGORY_META[currentCategory]?.label || currentCategory;
        const modeLabel = MODE_NAME_MAP[currentMode] || currentMode;
        fullscreenActivityLabel.textContent = activity
            ? `${categoryLabel} · ${activity}`
            : `${categoryLabel} · ${modeLabel}`;
    }

    if (titleDisplay) {
        titleDisplay.dataset.status = status;
    }
}

function updateTimerControls(status) {
    if (!startBtn) return;

    if (currentMode === 'flowtime') {
        startBtn.textContent = status === 'running' ? 'Stop & Break' : 'Start';
        startBtn.setAttribute('aria-label', status === 'running' ? 'Stop flowtime and take a break' : 'Start flowtime');
    } else if (status === 'running') {
        startBtn.textContent = 'Pause';
        startBtn.setAttribute('aria-label', 'Pause timer');
    } else if (status === 'paused') {
        // Keep the familiar label for compatibility while exposing the real action to assistive tech
        startBtn.textContent = 'Start';
        startBtn.setAttribute('aria-label', 'Resume timer');
    } else if (status === 'completed' && completionState) {
        startBtn.textContent = 'Start Again';
        startBtn.setAttribute('aria-label', 'Start again');
    } else {
        startBtn.textContent = 'Start';
        startBtn.setAttribute('aria-label', 'Start timer');
    }

    const supportsSkip = ['focus', 'short', 'long', 'interval', 'sets'].includes(currentMode);
    if (skipBtn) skipBtn.classList.toggle('hidden', !supportsSkip);

    const supportsAdjust = !['flowtime', 'stopwatch', 'deadline', 'multi', 'grill'].includes(currentMode);
    if (quickAdjustControls) quickAdjustControls.classList.toggle('hidden', !supportsAdjust);
}

function syncTimerPresentation(viewModel) {
    if (!viewModel || !timerPresentationRefs || !window.TimerPresentations || !displayPrefs) return;

    const visualisation = getActiveVisualisation();
    const effectivePrefs = {
        ...displayPrefs,
        visualisation
    };

    window.TimerPresentations.renderMainTimer(
        timerPresentationRefs,
        viewModel,
        effectivePrefs,
        {
            formatClockTime: (timestamp, format) => window.TimerEngine
                ? window.TimerEngine.formatClockTime(timestamp, format)
                : '',
            formatDurationSeconds,
            escapeHtml
        }
    );
}

function updateTimerExperience() {
    const viewModel = buildTimerViewModelForDisplay();
    if (!viewModel) return;

    const status = getTimerStatus();
    updateStatusBadge(status);
    updateStageContext(viewModel, status);
    updateTimerControls(status);
    syncTimerPresentation(viewModel);
    renderSessionTimeline(viewModel);
}

function saveDisplayPrefs() {
    writeStoredJson('pomodoroTimerDisplay', displayPrefs);
}

function saveAudioPrefs() {
    writeStoredJson('pomodoroAudioPreferences', audioPrefs);
}

// --- Timer Display Settings UI (Layer 3) ---

function getVizScopeValue() {
    return vizScopeSelect && vizScopeSelect.value === 'global' ? 'global' : 'current';
}

function getEffectiveVizStyleId() {
    return getActiveVisualisation();
}

function getConfiguredVizStyleId() {
    if (getVizScopeValue() === 'global') {
        return displayPrefs.globalVisualisation || '';
    }
    return displayPrefs.categoryVisualisations[currentCategory] || '';
}

function renderVizStyleGrid() {
    if (!vizStyleGrid || !window.TimerPresentations) return;
    const activeStyle = getConfiguredVizStyleId() || getEffectiveVizStyleId();
    vizStyleGrid.innerHTML = window.TimerPresentations.VISUALISATION_META.map(meta => `
        <button type="button" class="viz-style-option${meta.id === activeStyle ? ' active' : ''}"
            data-viz-id="${meta.id}" role="radio" aria-checked="${meta.id === activeStyle ? 'true' : 'false'}">
            <strong>${escapeHtml(meta.label)}</strong>
            <span>${escapeHtml(meta.desc)}</span>
        </button>
    `).join('');
}

function updateVizPreview(styleId) {
    if (!vizPreviewBox || !window.TimerPresentations) return;
    const id = styleId || getConfiguredVizStyleId() || getEffectiveVizStyleId();
    window.TimerPresentations.renderPreview(vizPreviewBox, id, displayPrefs.segmentCount);
    if (vizPreviewName) {
        const meta = window.TimerPresentations.VISUALISATION_META.find(m => m.id === id);
        vizPreviewName.textContent = meta ? meta.label : id;
    }
    if (segmentCountGroup) {
        segmentCountGroup.classList.toggle('hidden', !(id === 'segments' || displayPrefs.useDynamicVisualisation));
    }
}

function applyVizStyle(styleId) {
    if (!window.TimerEngine || !window.TimerEngine.VALID_VISUALISATIONS.has(styleId) || !displayPrefs) return;
    if (getVizScopeValue() === 'global') {
        displayPrefs.globalVisualisation = styleId;
    } else {
        displayPrefs.categoryVisualisations[currentCategory] = styleId;
    }
    saveDisplayPrefs();
    renderVizStyleGrid();
    updateVizPreview(styleId);
    updateDisplay();
}

function syncDisplaySettingsUI() {
    if (!displayPrefs) return;
    if (vizScopeSelect) vizScopeSelect.value = 'current';
    if (segmentCountSelect) segmentCountSelect.value = String(displayPrefs.segmentCount);
    if (dynamicVizToggle) dynamicVizToggle.checked = Boolean(displayPrefs.useDynamicVisualisation);
    if (progressDirectionSelect) progressDirectionSelect.value = displayPrefs.progressDirection;
    if (timerSizeSelect) timerSizeSelect.value = displayPrefs.size;
    if (timerAnimationSelect) timerAnimationSelect.value = displayPrefs.animation;
    if (timerAppearanceSelect) timerAppearanceSelect.value = displayPrefs.appearance;
    if (timeFormatSelect) timeFormatSelect.value = displayPrefs.timeFormat;
    Object.entries(infoToggles).forEach(([key, el]) => {
        if (el) el.checked = Boolean(displayPrefs.info[key]);
    });
    renderVizStyleGrid();
    updateVizPreview();
}

function syncAudioSettingsUI() {
    if (!audioPrefs) return;
    const pct = Math.round(Math.max(0, Math.min(1, audioPrefs.volume)) * 100);
    if (soundVolumeInput) soundVolumeInput.value = String(pct);
    if (soundVolumeLabel) soundVolumeLabel.textContent = `${pct}%`;
    if (startSoundToggle) startSoundToggle.checked = Boolean(audioPrefs.startSound);
    if (pauseSoundToggle) pauseSoundToggle.checked = Boolean(audioPrefs.pauseSound);
    if (completionSoundToggle) completionSoundToggle.checked = Boolean(audioPrefs.completionSound);
    const masterToggle = document.getElementById('sound-toggle');
    if (masterToggle) masterToggle.checked = Boolean(soundEnabled && audioPrefs.enabled);
}

function switchSettingsTab(tabName) {
    settingsTabs.forEach(btn => {
        const active = btn.dataset.tab === tabName;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    settingsTabPanels.forEach(panel => {
        panel.classList.toggle('hidden', panel.dataset.tabPanel !== tabName);
    });
    if (tabName === 'appearance') {
        renderVizStyleGrid();
        updateVizPreview();
    }
}

function bindTimerSettingsUI() {
    settingsTabs.forEach(btn => {
        btn.addEventListener('click', () => switchSettingsTab(btn.dataset.tab));
    });

    if (closeSettingsX) {
        closeSettingsX.addEventListener('click', () => closeModalBtn.click());
    }

    if (vizScopeSelect) {
        vizScopeSelect.addEventListener('change', () => {
            renderVizStyleGrid();
            updateVizPreview();
        });
    }

    if (vizStyleGrid) {
        vizStyleGrid.addEventListener('click', (event) => {
            const option = event.target.closest('.viz-style-option');
            if (option && option.dataset.vizId) applyVizStyle(option.dataset.vizId);
        });
    }

    if (segmentCountSelect) {
        segmentCountSelect.addEventListener('change', () => {
            displayPrefs.segmentCount = parseInt(segmentCountSelect.value, 10) || 12;
            saveDisplayPrefs();
            updateVizPreview();
            updateDisplay();
        });
    }

    if (dynamicVizToggle) {
        dynamicVizToggle.addEventListener('change', () => {
            displayPrefs.useDynamicVisualisation = dynamicVizToggle.checked;
            saveDisplayPrefs();
            renderVizStyleGrid();
            updateVizPreview();
            updateDisplay();
        });
    }

    const displaySelectBindings = [
        [progressDirectionSelect, 'progressDirection'],
        [timerSizeSelect, 'size'],
        [timerAnimationSelect, 'animation'],
        [timerAppearanceSelect, 'appearance'],
        [timeFormatSelect, 'timeFormat']
    ];
    displaySelectBindings.forEach(([el, key]) => {
        if (!el) return;
        el.addEventListener('change', () => {
            displayPrefs[key] = el.value;
            saveDisplayPrefs();
            updateDisplay();
        });
    });

    const infoBindings = {
        remaining: infoToggles.remaining,
        elapsed: infoToggles.elapsed,
        startTime: infoToggles.startTime,
        endTime: infoToggles.endTime,
        totalDuration: infoToggles.totalDuration,
        routineFinish: infoToggles.routineFinish
    };
    Object.entries(infoBindings).forEach(([key, el]) => {
        if (!el) return;
        el.addEventListener('change', () => {
            displayPrefs.info[key] = el.checked;
            saveDisplayPrefs();
            updateDisplay();
        });
    });

    if (soundVolumeInput) {
        soundVolumeInput.addEventListener('input', () => {
            const pct = parseInt(soundVolumeInput.value, 10) || 0;
            audioPrefs.volume = pct / 100;
            if (soundVolumeLabel) soundVolumeLabel.textContent = `${pct}%`;
            if (alarmSound) alarmSound.volume = audioPrefs.volume;
            saveAudioPrefs();
        });
    }

    [[startSoundToggle, 'startSound'], [pauseSoundToggle, 'pauseSound'], [completionSoundToggle, 'completionSound']]
        .forEach(([el, key]) => {
            if (!el) return;
            el.addEventListener('change', () => {
                audioPrefs[key] = el.checked;
                saveAudioPrefs();
            });
        });
}

function bindCentralTimerControls() {
    if (fullscreenBtn) fullscreenBtn.addEventListener('click', enterFullscreenFocus);
    if (exitFullscreenBtn) exitFullscreenBtn.addEventListener('click', exitFullscreenFocus);

    if (customizeTimerBtn) {
        customizeTimerBtn.addEventListener('click', () => openSettingsModal('appearance'));
    }

    if (skipBtn) {
        skipBtn.addEventListener('click', () => skipCurrentSession());
    }

    document.querySelectorAll('.adjust-time-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const delta = parseInt(btn.dataset.adjust, 10);
            if (delta) adjustCurrentDuration(delta);
        });
    });

    document.addEventListener('keydown', (event) => {
        const tag = (event.target && event.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target.isContentEditable) return;
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (document.querySelector('.modal.open')) return;

        if (event.key === 'f' || event.key === 'F') {
            event.preventDefault();
            toggleFullscreenFocus();
        } else if (event.key === 'Escape' && isFullscreenFocus) {
            exitFullscreenFocus();
        }
    });
}

function getAudioContext() {
    if (audioContext) return audioContext;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    audioContext = new Context();
    return audioContext;
}

let audioUnlocked = false;
function unlockAudio() {
    const context = getAudioContext();
    if (context && context.state === 'suspended') {
        context.resume().catch(() => {});
    }
    if (!audioUnlocked && alarmSound) {
        audioUnlocked = true;
        // Prime the audio element inside a user gesture so mobile/background playback succeeds later.
        try {
            const prevMuted = alarmSound.muted;
            alarmSound.muted = true;
            const primePromise = alarmSound.play();
            if (primePromise && typeof primePromise.then === 'function') {
                primePromise.then(() => {
                    alarmSound.pause();
                    alarmSound.currentTime = 0;
                    alarmSound.muted = prevMuted;
                }).catch(() => {
                    alarmSound.muted = prevMuted;
                });
            } else {
                alarmSound.muted = prevMuted;
            }
        } catch (err) {
            alarmSound.muted = false;
        }
    }
}

function playSynthesizedAlarm(volume = 0.7) {
    const context = getAudioContext();
    if (!context) return false;
    if (context.state === 'suspended') {
        context.resume().catch(() => {});
    }
    try {
        const clamped = Math.max(0.05, Math.min(1, volume)) * 0.25;
        const notes = [880, 1174.66, 1318.51];
        const startAt = context.currentTime;
        notes.forEach((freq, idx) => {
            const osc = context.createOscillator();
            const gain = context.createGain();
            osc.type = 'triangle';
            osc.frequency.value = freq;
            const t = startAt + idx * 0.22;
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(clamped, t + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
            osc.connect(gain);
            gain.connect(context.destination);
            osc.start(t);
            osc.stop(t + 0.45);
        });
        return true;
    } catch (error) {
        return false;
    }
}

function playFeedback(kind, options = {}) {
    const { force = false } = options;
    if (!force) {
        if (!audioPrefs || !audioPrefs.enabled || !soundEnabled) return false;
        if (kind === 'start' && !audioPrefs.startSound) return false;
        if (kind === 'pause' && !audioPrefs.pauseSound) return false;
        if (kind === 'completion' && !audioPrefs.completionSound) return false;
    }

    const vol = Math.max(0, Math.min(1, audioPrefs?.volume ?? 0.7));

    // Completion tries the cached alarm asset and always falls back to a built-in
    // Web Audio chime so offline/blocked environments still alert the user.
    if (kind === 'completion') {
        if (alarmSound && !alarmSound.error && navigator.onLine !== false) {
            alarmSound.volume = vol;
            alarmSound.currentTime = 0;
            const playPromise = alarmSound.play();
            if (playPromise && typeof playPromise.catch === 'function') {
                playPromise.catch(() => {
                    playSynthesizedAlarm(vol);
                });
            }
            return true;
        }
        return playSynthesizedAlarm(vol);
    }

    const context = getAudioContext();
    if (!context) return false;
    if (context.state === 'suspended') context.resume().catch(() => {});

    try {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = kind === 'pause' ? 392 : 523;
        const volume = vol * 0.12;
        gain.gain.setValueAtTime(0.0001, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), context.currentTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.18);
        return true;
    } catch (error) {
        return false;
    }
}

function showCompletionExperience(context = {}) {
    completionState = {
        category: context.category || currentCategory,
        mode: context.mode || currentMode,
        nextMode: context.nextMode || null,
        at: Date.now()
    };

    // Reflect the completed state in the badge, controls and timer shell.
    if (typeof updateDisplay === 'function') updateDisplay();

    if (!completionBanner) return;

    completionBanner.classList.remove('hidden');
    if (completionTitle) {
        completionTitle.textContent = context.title || 'Session Complete!';
    }
    if (completionSubtitle) {
        completionSubtitle.textContent = context.subtitle || 'Take a moment before continuing.';
    }
    if (!completionActions) return;

    completionActions.innerHTML = '';
    const addAction = (label, handler, primary = false) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = primary ? 'btn-chip' : 'btn-chip subtle';
        button.textContent = label;
        button.addEventListener('click', () => {
            hideCompletionExperience();
            handler();
        });
        completionActions.appendChild(button);
    };

    if (context.category === 'focus') {
        if (context.nextMode) {
            const nextLabel = MODE_NAME_MAP[context.nextMode] || 'Next Session';
            addAction(`Start ${nextLabel}`, () => startNextSession(context.nextMode), true);
        }
        addAction('Start Focus', () => {
            switchMode('focus');
            startTimer();
        });
        addAction('Stop Sequence', () => {
            clearActiveRun();
            isRunning = false;
            hideCompletionExperience();
            if (typeof updateDisplay === 'function') updateDisplay();
        });
    } else {
        addAction('Start Again', () => {
            resetTimer();
            startTimer();
        }, true);
        if (context.allowExtend) {
            addAction('Add 5 min', () => {
                adjustCurrentDuration(300);
            });
        }
    }

    addAction('Dismiss', () => {});
}

function hideCompletionExperience() {
    if (completionBanner) completionBanner.classList.add('hidden');
    if (completionState && (Date.now() - completionState.at) > 1000) {
        completionState = null;
    }
}

function startNextSession(mode) {
    if (!mode) return;
    if (MODE_TO_CATEGORY[mode] && MODE_TO_CATEGORY[mode] !== currentCategory) {
        switchCategory(MODE_TO_CATEGORY[mode], { restore: true, targetMode: mode });
    } else {
        renderModeView(mode, { preserveState: true });
    }
    startTimer();
}

function adjustCurrentDuration(deltaSeconds) {
    if (!deltaSeconds) return;
    if (['flowtime', 'stopwatch', 'deadline', 'multi', 'grill'].includes(currentMode)) return;

    const now = Date.now();
    const wasRunning = isRunning && isViewingActiveRun();

    if (wasRunning) {
        const nextRemaining = Math.max(0, timeLeft + deltaSeconds);
        currentSessionDuration = Math.max(1, currentSessionDuration + deltaSeconds);
        timeLeft = nextRemaining;
        expectedEndTime = now + (nextRemaining * 1000);
        if (activeRun) {
            activeRun.expectedEndTime = expectedEndTime;
            if (nextRemaining <= 0) activeRun.expectedEndTime = now;
        }
    } else {
        const nextRemaining = Math.max(0, timeLeft + deltaSeconds);
        currentSessionDuration = Math.max(1, currentSessionDuration + deltaSeconds);
        timeLeft = nextRemaining;
        if (!sessionStartedAt && timeLeft < currentSessionDuration) {
            sessionStartedAt = now - ((currentSessionDuration - timeLeft) * 1000);
        }
    }

    snapshotCurrentCategoryState();
    saveTimerSessionState();
    updateDisplay();
}

function skipCurrentSession() {
    if (currentMode === 'turns') {
        nextTurn(true);
        return;
    }

    if (['focus', 'short', 'long'].includes(currentMode)) {
        const hasProgress = timeLeft < currentSessionDuration * 0.9;
        if (hasProgress && isRunning && !confirm('Skip the current session? Progress will not be saved.')) {
            return;
        }
        if (currentMode === 'focus') {
            focusCount++;
            localStorage.setItem('pomodoroSessionSettings', JSON.stringify({
                autoStartBreaks,
                autoStartWork,
                longBreakInterval,
                focusCount,
                flowtimeRatio
            }));
        }
        clearActiveRun();
        isRunning = false;
        sessionStartedAt = null;
        handleAutoTransition(true);
        updateDisplay();
        return;
    }

    if (isIntervalMode(currentMode)) {
        timeLeft = 0;
        handleIntervalTick(Date.now(), true);
        snapshotCurrentCategoryState();
        saveTimerSessionState();
        updateDisplay();
    }
}

function toggleFullscreenFocus() {
    if (isFullscreenFocus) {
        exitFullscreenFocus();
    } else {
        enterFullscreenFocus();
    }
}

function enterFullscreenFocus() {
    isFullscreenFocus = true;
    document.body.classList.add('fullscreen-focus');
    if (fullscreenTopbar) fullscreenTopbar.classList.remove('hidden');

    const root = document.documentElement;
    if (root.requestFullscreen && !document.fullscreenElement) {
        root.requestFullscreen().catch(() => {
            // Distraction-free fallback layout remains active when native fullscreen is blocked
        });
    }
    updateDisplay();
}

function exitFullscreenFocus() {
    isFullscreenFocus = false;
    document.body.classList.remove('fullscreen-focus');
    if (fullscreenTopbar) fullscreenTopbar.classList.add('hidden');
    if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
    }
    updateDisplay();
}

document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && isFullscreenFocus) {
        isFullscreenFocus = false;
        document.body.classList.remove('fullscreen-focus');
        if (fullscreenTopbar) fullscreenTopbar.classList.add('hidden');
        updateDisplay();
    }
});

function updateDisplay() {
    const displayTime = currentMode === 'flowtime' ? elapsedFlowtime : timeLeft;

    if (currentMode === 'deadline') {
        timeDisplay.classList.add('deadline-display');
        timeDisplay.classList.remove('timer-display');

        if (deadlineTarget) {
            const diff = deadlineTarget - Date.now();
            if (diff > 0) {
                const days = Math.floor(diff / (1000 * 60 * 60 * 24));
                const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                const seconds = Math.floor((diff % (1000 * 60)) / 1000);

                let text = '';
                if (days > 0) text += `${days}d `;
                text += `${hours}h ${minutes}m`;
                if (diff < 100 * 60 * 1000) {
                    text += ` ${seconds}s`;
                }
                timeDisplay.textContent = text;
            } else {
                timeDisplay.textContent = "Time's up!";
            }
        } else {
            timeDisplay.textContent = '--d --h --m --s';
        }
    } else {
        timeDisplay.classList.remove('deadline-display');
        timeDisplay.classList.add('timer-display');
        timeDisplay.textContent = formatTime(displayTime);
    }

    // Update page title with the selected timer, or the closest background timer.
    const backgroundTimers = getBackgroundRunningTimers().sort((a, b) => {
        return getTimerDisplaySeconds(a) - getTimerDisplaySeconds(b);
    });
    if (backgroundTimers.length > 0) {
        const backgroundTimer = backgroundTimers[0];
        document.title = `${formatTime(getTimerDisplaySeconds(backgroundTimer))} - ${getTimerDisplayName(backgroundTimer)}`;
    } else {
        const modeName = MODE_NAME_MAP[currentMode] || 'Timer';
        let taskPart = currentTaskText.textContent ? `[${currentTaskText.textContent}] ` : '';
        if (currentMode === 'turns' && turnsNames.length > 0) {
            taskPart = `[${turnsNames[currentTurnIndex]}] `;
        }
        document.title = `${formatTime(displayTime)} - ${taskPart}${modeName}`;
    }

    // Update Ring / Linear Progress
    if (currentMode === 'flowtime' || currentMode === 'stopwatch') {
        circle.style.strokeDashoffset = 0;
    } else if (currentMode === 'turns') {
        if (isOvertime) {
            circle.style.strokeDashoffset = 0;
            if (turnsProgressBar) turnsProgressBar.style.width = '100%';
            timeDisplay.classList.add('overtime');
            timeDisplay.textContent = `-${formatTime(timeLeft)}`;
        } else {
            timeDisplay.classList.remove('overtime');
            const denom = currentSessionDuration > 0 ? currentSessionDuration : 1;
            const percent = (timeLeft / denom) * 100;
            setProgress(percent, circle, circumference);
            if (turnsProgressBar) turnsProgressBar.style.width = `${Math.max(0, 100 - percent)}%`;
        }
    } else {
        timeDisplay.classList.remove('overtime');
        const denom = currentSessionDuration > 0 ? currentSessionDuration : 1;
        const percent = (timeLeft / denom) * 100;
        setProgress(percent, circle, circumference);
    }

    // Update Session Counter & Interval Exercise Label
    if (intervalExerciseDisplay) {
        if (isIntervalMode(currentMode)) {
            const phase = intervalPhase || (isIntervalRest ? 'rest' : 'work');
            const ex = getIntervalExerciseName({ intervalExercises, currentCycle });
            const nextCycle = currentCycle < totalIntervalCycles ? currentCycle + 1 : 1;
            const nextEx = getIntervalExerciseName({ intervalExercises, currentCycle: nextCycle });
            let exerciseText = '';
            let exerciseClass = 'interval-exercise-display';

            if (phase === 'set_pause') {
                exerciseText = nextEx ? `Pause · Next: Set ${currentSet + 1} (${nextEx})` : `Pause · Next: Set ${currentSet + 1}`;
                exerciseClass += ' is-pause';
            } else if (phase === 'rest') {
                if (currentCycle < totalIntervalCycles && nextEx) {
                    exerciseText = `Next: ${nextEx}`;
                    exerciseClass += ' is-rest';
                } else if (currentCycle === totalIntervalCycles && currentSet < intervalSets) {
                    exerciseText = intervalSetPause > 0 ? `Next: Set Pause (${intervalSetPause}s)` : `Next: Set ${currentSet + 1}`;
                    exerciseClass += ' is-rest';
                }
            } else if (ex) {
                exerciseText = ex;
                exerciseClass += ' is-work';
            }

            if (exerciseText) {
                intervalExerciseDisplay.textContent = exerciseText;
                intervalExerciseDisplay.className = exerciseClass;
            } else {
                intervalExerciseDisplay.textContent = '';
                intervalExerciseDisplay.classList.add('hidden');
            }
        } else {
            intervalExerciseDisplay.textContent = '';
            intervalExerciseDisplay.classList.add('hidden');
        }
    }

    if (currentMode === 'focus') {
        sessionCounter.textContent = `#${focusCount + 1}`;
        sessionCounter.classList.remove('hidden');
    } else if (currentMode === 'short' || currentMode === 'long') {
        sessionCounter.textContent = `Set Progress: ${focusCount}/${longBreakInterval}`;
        sessionCounter.classList.remove('hidden');
    } else if (isIntervalMode(currentMode)) {
        const phase = intervalPhase || (isIntervalRest ? 'rest' : 'work');
        const setPrefix = intervalSets > 1 ? `Set ${currentSet}/${intervalSets} · ` : '';
        if (phase === 'set_pause') {
            sessionCounter.textContent = `Set ${currentSet}/${intervalSets} Complete - PAUSE`;
        } else {
            sessionCounter.textContent = `${setPrefix}Cycle ${currentCycle}/${totalIntervalCycles} - ${phase === 'rest' ? 'REST' : 'WORK'}`;
        }
        sessionCounter.classList.remove('hidden');
    } else if (currentMode === 'turns') {
        if (turnsNames.length > 0) {
            activeChildDisplay.classList.remove('hidden');
            activeChildName.textContent = turnsNames[currentTurnIndex];
            sessionCounter.textContent = `Turn ${currentTurnIndex + 1} of ${turnsNames.length}`;
            sessionCounter.classList.remove('hidden');
        } else {
            activeChildDisplay.classList.add('hidden');
            sessionCounter.classList.add('hidden');
        }
    } else {
        sessionCounter.classList.add('hidden');
    }

    // Cursor cue for editable countdowns
    timeDisplay.style.cursor = EDITABLE_TIME_MODES.has(currentMode) ? 'pointer' : 'default';
    timeDisplay.title = EDITABLE_TIME_MODES.has(currentMode) ? 'Click to set custom time' : '';

    // Layer 2/3: visualisation, time information, timeline and contextual controls
    updateTimerExperience();
}

function saveSettings() {
    const newFocus = parseInt(inputs.focus.value);
    const newShort = parseInt(inputs.short.value);
    const newLong = parseInt(inputs.long.value);
    const newDailyGoal = parseFloat(inputs.dailyGoal.value);
    const newWeeklyGoal = parseFloat(inputs.weeklyGoal.value);
    const newLongBreakInterval = parseInt(inputs.longBreakInterval.value);
    const newAutoStartBreaks = inputs.autoStartBreaks.checked;
    const newAutoStartWork = inputs.autoStartWork.checked;
    const newFlowtimeRatio = parseInt(inputs.flowtimeRatio.value);
    const newTheme = inputs.theme.value;

    const durationsChanged = newFocus !== modes.focus || newShort !== modes.short || newLong !== modes.long;

    if (newFocus > 0) modes.focus = newFocus;
    if (newShort > 0) modes.short = newShort;
    if (newLong > 0) modes.long = newLong;
    if (newDailyGoal > 0) goals.daily = newDailyGoal;
    if (newWeeklyGoal > 0) goals.weekly = newWeeklyGoal;
    if (newLongBreakInterval > 0) longBreakInterval = newLongBreakInterval;
    if (newFlowtimeRatio >= 2) flowtimeRatio = newFlowtimeRatio;
    autoStartBreaks = newAutoStartBreaks;
    autoStartWork = newAutoStartWork;

    localStorage.setItem('pomodoroModes', JSON.stringify(modes));
    localStorage.setItem('pomodoroGoals', JSON.stringify(goals));
    localStorage.setItem('pomodoroSessionSettings', JSON.stringify({
        autoStartBreaks,
        autoStartWork,
        longBreakInterval,
        focusCount,
        flowtimeRatio
    }));
    theme = newTheme;
    localStorage.setItem('pomodoroTheme', theme);
    applyTheme(theme);

    settingsModal.classList.remove('open');
    calculateHistoryStats();
    if (durationsChanged && !isRunning && currentCategory === 'focus' && ['focus', 'short', 'long'].includes(currentMode)) {
        resetTimer();
    }
}

function applyPreset(presetName) {
    if (presetName === 'custom') return;

    const PRESETS = {
        pomodoro: { focus: 25, short: 5, long: 15 },
        coding: { focus: 50, short: 10, long: 30 },
        study: { focus: 45, short: 15, long: 30 }
    };

    const config = PRESETS[presetName];
    if (config) {
        inputs.focus.value = config.focus;
        inputs.short.value = config.short;
        inputs.long.value = config.long;
    }
}

function handleGroundingTick(now = Date.now(), sessionDur = currentSessionDuration, remaining = timeLeft) {
    const stepDuration = 60;
    const stepIndex = Math.min(4, Math.max(0, Math.floor((sessionDur - remaining) / stepDuration)));

    if (stepIndex !== groundingStepIndex) {
        groundingStepIndex = stepIndex;
        if (currentMode === 'grounding' && groundingInstruction) {
            groundingInstruction.classList.remove('pulse');
            void groundingInstruction.offsetWidth;
            groundingInstruction.classList.add('pulse');
        }
    }

    if (currentMode === 'grounding' && groundingInstruction) {
        const step = GROUNDING_STEPS[groundingStepIndex];
        groundingInstruction.textContent = `Focus on ${step.count} ${step.prompt}`;
    }
}

function nextTurn(manual = false) {
    if (turnsNames.length === 0) return;

    const wasTurnsRunning = Boolean(activeRun && activeRun.category === 'family' && activeRun.mode === 'turns');
    const shouldStart = manual ? (isRunning || wasTurnsRunning) : autoStartTurns;

    currentTurnIndex = (currentTurnIndex + 1) % turnsNames.length;
    saveTurnsConfig();
    renderChildrenList();

    // Reset family turn state without wiping non-family running timers unless turns itself was running
    if (wasTurnsRunning || currentMode === 'turns') {
        if (wasTurnsRunning) {
            clearActiveRun();
        }
        categoryStates.family.isOvertime = false;
        categoryStates.family.timeLeft = turnDuration * 60;
        categoryStates.family.currentSessionDuration = turnDuration * 60;

        if (currentMode === 'turns') {
            isOvertime = false;
            timeLeft = turnDuration * 60;
            currentSessionDuration = timeLeft;
            timeDisplay.classList.remove('overtime');
            isRunning = false;
            startBtn.textContent = 'Start';
            updateDisplay();
        }
    }

    if (shouldStart) {
        if (currentMode === 'turns') {
            startTimer();
        } else {
            startBackgroundRun('family', 'turns');
        }
    }
}

function extendTurn(minutes) {
    const secondsToAdd = minutes * 60;
    const now = Date.now();
    const isTurnsActive = Boolean(activeRun && activeRun.category === 'family' && activeRun.mode === 'turns');

    if (isOvertime) {
        const newOvertime = timeLeft - secondsToAdd;
        if (newOvertime < 0) {
            isOvertime = false;
            timeLeft = Math.abs(newOvertime);
            timeDisplay.classList.remove('overtime');
            expectedEndTime = now + (timeLeft * 1000);
            if (isTurnsActive) activeRun.expectedEndTime = expectedEndTime;
            currentSessionDuration = Math.max(timeLeft, turnDuration * 60);
        } else {
            timeLeft = newOvertime;
            expectedStartTime = now - (timeLeft * 1000);
            if (isTurnsActive) activeRun.expectedStartTime = expectedStartTime;
        }
    } else {
        const newTime = timeLeft + secondsToAdd;
        if (newTime <= 0) {
            isOvertime = true;
            timeLeft = Math.abs(newTime);
            timeDisplay.classList.add('overtime');
            expectedStartTime = now - (timeLeft * 1000);
            if (isTurnsActive) activeRun.expectedStartTime = expectedStartTime;
        } else {
            timeLeft = newTime;
            expectedEndTime = now + (timeLeft * 1000);
            if (isTurnsActive) activeRun.expectedEndTime = expectedEndTime;
            if (secondsToAdd > 0) {
                currentSessionDuration += secondsToAdd;
            }
        }
    }

    snapshotCurrentCategoryState();
    saveTimerSessionState();
    updateDisplay();
}

function readIntervalInputs() {
    if (intervalWorkInput) {
        const w = parseInt(intervalWorkInput.value, 10);
        intervalWorkTime = Number.isFinite(w) && w >= 1 ? w : 40;
    }
    if (intervalRestInput) {
        const r = parseInt(intervalRestInput.value, 10);
        intervalRestTime = Number.isFinite(r) && r >= 0 ? r : 0;
    }
    if (intervalCyclesInput) {
        const c = parseInt(intervalCyclesInput.value, 10);
        totalIntervalCycles = Number.isFinite(c) && c >= 1 ? c : 1;
    }
    if (intervalSetsInput) {
        const s = parseInt(intervalSetsInput.value, 10);
        intervalSets = Number.isFinite(s) && s >= 1 ? s : 1;
    }
    if (intervalSetPauseInput) {
        const p = parseInt(intervalSetPauseInput.value, 10);
        intervalSetPause = Number.isFinite(p) && p >= 0 ? p : 0;
    }
}

function updateIntervalSummary() {
    if (!intervalTotalSummary) return;
    const total = calcIntervalTotalSeconds({
        work: intervalWorkTime,
        rest: intervalRestTime,
        cycles: totalIntervalCycles,
        sets: intervalSets,
        setPause: intervalSetPause
    });
    const setPart = intervalSets > 1
        ? `${intervalSets} sets × (${totalIntervalCycles} × ${intervalWorkTime}s/${intervalRestTime}s)${intervalSetPause > 0 ? ` · ${intervalSetPause}s pause` : ''}`
        : `${totalIntervalCycles} cycles · ${intervalWorkTime}s work / ${intervalRestTime}s rest`;
    intervalTotalSummary.textContent = `Total: ${formatTime(total)} · ${setPart}`;
}

function renderSportPresets() {
    if (!sportPresetsGrid) return;
    sportPresetTabs.forEach(tab => {
        const isActive = tab.dataset.sportGroup === activeSportPresetGroup;
        tab.classList.toggle('active', isActive);
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    const list = SPORT_PRESETS[activeSportPresetGroup] || [];
    sportPresetsGrid.innerHTML = list.map(preset => {
        const totalSecs = calcIntervalTotalSeconds(preset);
        const setMeta = preset.sets > 1
            ? `${preset.sets}×${preset.cycles} · ${preset.work}/${preset.rest}s · ${preset.setPause}s pause`
            : `${preset.cycles}× ${preset.work}/${preset.rest}s`;
        const namedTag = preset.exercises.length > 0 ? ` · ${preset.exercises.length} moves` : '';
        const selected = activeSportPresetId === preset.id;
        return `
            <button type="button" class="sport-preset-card${selected ? ' active' : ''}" data-sport-preset-id="${escapeHtml(preset.id)}">
                <span class="sport-preset-top">
                    <span class="sport-preset-name">${escapeHtml(preset.label)}</span>
                    <span class="sport-preset-badge">${escapeHtml(formatCompactDuration(totalSecs))}</span>
                </span>
                <span class="sport-preset-meta">${escapeHtml(setMeta + namedTag)}</span>
            </button>
        `;
    }).join('');
}

function findSportPresetById(presetId) {
    if (!presetId) return null;
    for (const group of Object.keys(SPORT_PRESETS)) {
        const match = SPORT_PRESETS[group].find(p => p.id === presetId);
        if (match) return { group, preset: match };
    }
    return null;
}

function applySportPreset(presetId) {
    const found = findSportPresetById(presetId);
    if (!found) return;
    const { group, preset } = found;

    if (isViewingActiveRun()) {
        clearActiveRun();
    }
    isRunning = false;
    startBtn.textContent = 'Start';
    sessionStartedAt = null;
    expectedEndTime = null;
    expectedStartTime = null;

    intervalWorkTime = preset.work;
    intervalRestTime = preset.rest;
    totalIntervalCycles = preset.cycles;
    intervalSets = preset.sets || 1;
    intervalSetPause = preset.setPause || 0;
    intervalExercises = Array.isArray(preset.exercises) ? [...preset.exercises] : [];
    activeSportPresetGroup = group;
    activeSportPresetId = preset.id;

    currentCycle = 1;
    currentSet = 1;
    intervalPhase = 'work';
    isIntervalRest = false;
    timeLeft = intervalWorkTime;
    currentSessionDuration = intervalWorkTime;

    if (intervalExercisesDetails && intervalExercises.length > 0) {
        intervalExercisesDetails.open = true;
    }

    syncTimerSettingsControls();
    snapshotCurrentCategoryState();
    saveTimerSessionState();
    updateActiveTimerBanner();
    updateCategoryTimerTabs();
    updateDisplay();
}

function renderIntervalExercisesList() {
    if (intervalExercisesCount) {
        intervalExercisesCount.textContent = intervalExercises.length > 0
            ? `${intervalExercises.length} named`
            : 'None';
    }
    if (clearIntervalExercisesBtn) {
        clearIntervalExercisesBtn.classList.toggle('hidden', intervalExercises.length === 0);
    }
    if (!intervalExercisesList) return;
    if (intervalExercises.length === 0) {
        intervalExercisesList.innerHTML = '';
        return;
    }
    intervalExercisesList.innerHTML = intervalExercises.map((name, idx) => `
        <li class="interval-exercise-row">
            <span class="interval-exercise-num">#${idx + 1}</span>
            <input type="text" class="select-input interval-exercise-edit" value="${escapeHtml(name)}" data-exercise-index="${idx}" maxlength="40" aria-label="Exercise ${idx + 1} name">
            <button type="button" class="icon-btn-small interval-exercise-remove" data-remove-exercise="${idx}" aria-label="Remove ${escapeHtml(name)}">✕</button>
        </li>
    `).join('');
}

function advanceIntervalPhase(state) {
    const work = Math.max(1, Number(state.intervalWorkTime ?? intervalWorkTime) || 40);
    const rest = Math.max(0, Number(state.intervalRestTime ?? intervalRestTime) || 0);
    const cycles = Math.max(1, Number(state.totalIntervalCycles ?? totalIntervalCycles) || 8);
    const sets = Math.max(1, Number(state.intervalSets ?? intervalSets) || 1);
    const setPause = Math.max(0, Number(state.intervalSetPause ?? intervalSetPause) || 0);

    let phase = getIntervalPhase(state);
    let cycle = Math.max(1, state.currentCycle || 1);
    let set = Math.max(1, state.currentSet || 1);

    if (phase === 'work') {
        if (cycle < cycles) {
            if (rest > 0) {
                phase = 'rest';
                state.timeLeft = rest;
                state.currentSessionDuration = rest;
            } else {
                cycle += 1;
                phase = 'work';
                state.timeLeft = work;
                state.currentSessionDuration = work;
            }
        } else if (set < sets) {
            if (setPause > 0) {
                phase = 'set_pause';
                state.timeLeft = setPause;
                state.currentSessionDuration = setPause;
            } else {
                set += 1;
                cycle = 1;
                phase = 'work';
                state.timeLeft = work;
                state.currentSessionDuration = work;
            }
        } else {
            return { done: true, work };
        }
    } else if (phase === 'rest') {
        if (cycle < cycles) {
            cycle += 1;
            phase = 'work';
            state.timeLeft = work;
            state.currentSessionDuration = work;
        } else if (set < sets) {
            if (setPause > 0) {
                phase = 'set_pause';
                state.timeLeft = setPause;
                state.currentSessionDuration = setPause;
            } else {
                set += 1;
                cycle = 1;
                phase = 'work';
                state.timeLeft = work;
                state.currentSessionDuration = work;
            }
        } else {
            return { done: true, work };
        }
    } else if (phase === 'set_pause') {
        if (set < sets) {
            set += 1;
            cycle = 1;
            phase = 'work';
            state.timeLeft = work;
            state.currentSessionDuration = work;
        } else {
            return { done: true, work };
        }
    }

    state.intervalPhase = phase;
    state.isIntervalRest = phase !== 'work';
    state.currentCycle = cycle;
    state.currentSet = set;
    return { done: false, phase, cycle, set, duration: state.timeLeft, work };
}

function handleIntervalTick(now = Date.now(), forceAdvance = false) {
    const selectedTimer = getSelectedTimer();
    const sportState = selectedTimer?.category === 'sport' ? selectedTimer.state : categoryStates.sport;
    const viewingActive = isViewingActiveRun();
    const viewingForeground = currentCategory === 'sport' && isIntervalMode(currentMode);
    const remaining = (viewingActive || forceAdvance) ? timeLeft : sportState.timeLeft;

    if (forceAdvance || remaining <= 0) {
        sportState.intervalWorkTime = sportState.intervalWorkTime ?? intervalWorkTime;
        sportState.intervalRestTime = sportState.intervalRestTime ?? intervalRestTime;
        sportState.totalIntervalCycles = sportState.totalIntervalCycles ?? totalIntervalCycles;
        sportState.intervalSets = sportState.intervalSets ?? intervalSets;
        sportState.intervalSetPause = sportState.intervalSetPause ?? intervalSetPause;
        sportState.currentCycle = currentCycle;
        sportState.currentSet = currentSet;
        sportState.intervalPhase = intervalPhase;
        sportState.isIntervalRest = intervalPhase !== 'work';

        const result = advanceIntervalPhase(sportState);
        if (result.done) {
            const totalWorkoutSecs = calcIntervalTotalSeconds({
                work: sportState.intervalWorkTime,
                rest: sportState.intervalRestTime,
                cycles: sportState.totalIntervalCycles,
                sets: sportState.intervalSets,
                setPause: sportState.intervalSetPause
            });
            const completedMode = currentMode;

            sportState.currentCycle = 1;
            sportState.currentSet = 1;
            sportState.intervalPhase = 'work';
            sportState.isIntervalRest = false;
            sportState.timeLeft = result.work;
            sportState.currentSessionDuration = result.work;
            sportState.sessionStartedAt = null;

            recordTimerCompletion({
                source: 'main',
                category: 'sport',
                mode: completedMode,
                name: selectedTimer ? selectedTimer.name : (MODE_NAME_MAP[completedMode] || 'Workout'),
                durationSeconds: totalWorkoutSecs
            });

            clearActiveRun();
            if (currentCategory === 'sport' && isIntervalMode(currentMode)) {
                isRunning = false;
                intervalPhase = 'work';
                isIntervalRest = false;
                currentCycle = 1;
                currentSet = 1;
                timeLeft = result.work;
                currentSessionDuration = result.work;
                sessionStartedAt = null;
                startBtn.textContent = 'Start';
                updateDisplay();
            }
            playFeedback('completion');
            showNotification(completedMode === 'sets' ? 'Sets workout complete!' : 'Interval workout complete!');
            saveTimerSessionState();
            updateActiveTimerBanner();
            return true;
        }

        if (activeRun && viewingActive) activeRun.expectedEndTime = now + (result.duration * 1000);
        if (viewingActive || (forceAdvance && viewingForeground)) {
            intervalPhase = result.phase;
            isIntervalRest = result.phase !== 'work';
            currentCycle = result.cycle;
            currentSet = result.set;
            timeLeft = result.duration;
            currentSessionDuration = result.duration;
            expectedEndTime = (activeRun && viewingActive) ? activeRun.expectedEndTime : null;
        }
        playFeedback('completion');
    }
    return false;
}

// --- Multiple Timers per Category ---

function formatTimerTabTime(timer) {
    const state = timer?.state || {};
    const mode = getTimerMode(timer);
    const seconds = getTimerDisplaySeconds(timer);
    if (mode === 'deadline') return formatDeadlineShort(state.deadlineTarget);
    if (mode === 'turns' && state.isOvertime) return `-${formatTime(seconds)}`;
    return formatTime(seconds);
}

function updateCategoryTimerTabs() {
    if (!categoryTimerTabs || !categoryTimerTabList) return;

    const showTabs = !isBoardMode(currentMode);
    categoryTimerTabs.classList.toggle('hidden', !showTabs);
    categoryTimerTabs.setAttribute('aria-hidden', showTabs ? 'false' : 'true');
    if (!showTabs) return;

    const timers = categoryTimers[currentCategory] || [];
    categoryTimerTabList.innerHTML = timers.map(timer => {
        const selected = timer.id === activeTimerIds[currentCategory];
        const running = Boolean(timer.run);
        const timerName = timer.name || defaultTimerName(currentCategory, getTimerMode(timer));
        const canRemove = timers.length > 1;
        return `
            <div class="category-timer-tab${selected ? ' active' : ''}${running ? ' running' : ''}" data-timer-id="${escapeHtml(timer.id)}">
                <button class="timer-tab-select" type="button" role="tab"
                    aria-selected="${selected ? 'true' : 'false'}"
                    data-timer-id="${escapeHtml(timer.id)}"
                    title="Double-click to rename">
                    <span class="tab-running-dot" aria-hidden="true"></span>
                    <span class="timer-tab-name">${escapeHtml(timerName)}</span>
                    <span class="timer-tab-time">${formatTimerTabTime(timer)}</span>
                </button>
                ${canRemove ? `<button class="timer-tab-remove" type="button" data-timer-id="${escapeHtml(timer.id)}" aria-label="Remove ${escapeHtml(timerName)}" title="Remove timer">✕</button>` : ''}
            </div>
        `;
    }).join('');

    if (addCategoryTimerBtn) {
        const atLimit = timers.length >= MAX_TIMERS_PER_CATEGORY;
        addCategoryTimerBtn.disabled = atLimit;
        addCategoryTimerBtn.title = atLimit
            ? `This category already has ${MAX_TIMERS_PER_CATEGORY} timers`
            : 'Add another timer';
    }
    updateCategoryTimerTabTimes();
}

function updateCategoryTimerTabTimes() {
    if (!categoryTimerTabList) return;
    categoryTimerTabList.querySelectorAll('.category-timer-tab').forEach(tab => {
        const timer = getTimerById(tab.dataset.timerId);
        if (!timer) return;
        tab.classList.toggle('running', Boolean(timer.run));
        const timeEl = tab.querySelector('.timer-tab-time');
        if (timeEl) timeEl.textContent = formatTimerTabTime(timer);
    });
}

function updateCategoryTimerTabSelection() {
    if (!categoryTimerTabList) return;
    categoryTimerTabList.querySelectorAll('.category-timer-tab').forEach(tab => {
        const selected = tab.dataset.timerId === activeTimerIds[currentCategory];
        tab.classList.toggle('active', selected);
        const selectBtn = tab.querySelector('.timer-tab-select');
        if (selectBtn) selectBtn.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
}

function addCategoryTimer(options = {}) {
    const timers = categoryTimers[currentCategory] || [];
    if (timers.length >= MAX_TIMERS_PER_CATEGORY) return null;

    const selected = getSelectedTimer();
    let mode = options.mode || getTimerMode(selected || {}) || categoryLastMode[currentCategory] || 'focus';
    if (isBoardMode(mode)) {
        mode = currentCategory === 'kitchen' ? 'cooking' : 'focus';
    }

    const state = createDefaultTimerState(currentCategory, mode);
    if (selected) {
        [
            'breathSession', 'intervalWorkTime', 'intervalRestTime',
            'totalIntervalCycles', 'intervalSets', 'intervalSetPause',
            'countdownPresetMins', 'cookingDurationMins',
            'turnDuration', 'taskTitle'
        ].forEach(key => {
            if (selected.state[key] !== undefined) state[key] = selected.state[key];
        });
        state.intervalExercises = Array.isArray(selected.state.intervalExercises) ? [...selected.state.intervalExercises] : [];
        state.activeSportPresetId = selected.state.activeSportPresetId || null;
    }

    state.lastMode = mode;
    state.timeLeft = getTimerDefaultDuration({ category: currentCategory, state }, mode);
    state.currentSessionDuration = state.timeLeft;
    state.sessionStartedAt = null;
    state.elapsedFlowtime = 0;
    state.sessionInterruptions = 0;
    state.sessionPausedTime = 0;
    state.pauseStartTime = null;
    state.isOvertime = false;
    state.isIntervalRest = false;
    state.intervalPhase = 'work';
    state.currentCycle = 1;
    state.currentSet = 1;
    state.breathPhaseIndex = 0;
    state.breathTimeInPhase = 0;
    state.groundingStepIndex = -1;
    state.deadlineTarget = null;

    const baseName = options.name || defaultTimerName(currentCategory, mode);
    const timer = {
        id: createTimerId(currentCategory),
        name: uniqueTimerName(baseName),
        category: currentCategory,
        state,
        run: null
    };

    timers.push(timer);
    categoryTimers[currentCategory] = timers;
    selectTimer(timer.id);
    saveTimerSessionState();
    updateCategoryTimerTabs();
    updateCategoryRunningIndicators();
    return timer;
}

function removeCategoryTimer(timerId, options = {}) {
    const { force = false } = options;
    const timers = categoryTimers[currentCategory] || [];
    if (timers.length <= 1) return false;

    const timer = timers.find(item => item.id === timerId);
    if (!timer) return false;
    if (timer.run && !force && !confirm(`Remove "${timer.name}" while it is running?`)) {
        return false;
    }

    const index = timers.indexOf(timer);
    categoryTimers[currentCategory] = timers.filter(item => item.id !== timerId);

    if (activeTimerIds[currentCategory] === timerId) {
        const next = categoryTimers[currentCategory][Math.min(index, categoryTimers[currentCategory].length - 1)];
        activeTimerIds[currentCategory] = next.id;
        selectTimer(next.id, { skipSnapshot: true });
    }

    saveTimerSessionState();
    updateCategoryTimerTabs();
    updateCategoryRunningIndicators();
    updateActiveTimerBanner();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    return true;
}

function renameCategoryTimer(timerId, name) {
    const timer = getTimerById(timerId);
    const cleanName = String(name || '').trim().slice(0, 40);
    if (!timer || !cleanName) return false;

    timer.name = uniqueTimerName(cleanName, timer.id);
    saveTimerSessionState();
    updateCategoryTimerTabs();
    if (currentView === 'timers') renderActiveTimersDashboard(true);
    return true;
}

function handleCategoryTimerTabClick(event) {
    const removeBtn = event.target.closest('.timer-tab-remove');
    if (removeBtn) {
        removeCategoryTimer(removeBtn.dataset.timerId);
        return;
    }

    const selectBtn = event.target.closest('.timer-tab-select');
    if (selectBtn) {
        if (getSelectedTimer()?.id !== selectBtn.dataset.timerId) {
            selectTimer(selectBtn.dataset.timerId);
        }
    }
}

function handleCategoryTimerTabDoubleClick(event) {
    const selectBtn = event.target.closest('.timer-tab-select');
    if (!selectBtn) return;
    const timer = getTimerById(selectBtn.dataset.timerId);
    if (!timer) return;
    const nextName = window.prompt('Rename timer', timer.name);
    if (nextName !== null) renameCategoryTimer(timer.id, nextName);
}

// --- Contextual Category & Mode Navigation ---

function switchCategory(category, options = {}) {
    const { restore = true, targetMode = null, timerId = null } = options;

    hideActiveTimersDashboard();

    if (currentCategory && currentCategory !== category) {
        snapshotCurrentCategoryState();
    }

    currentCategory = category;

    // Update Category Navigation UI
    categoryBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.category === category);
    });

    // Show relevant submode switcher
    submodeSwitchers.forEach(switcher => {
        switcher.classList.toggle('hidden', switcher.dataset.category !== category);
    });

    // Update Category Context Header
    const meta = CATEGORY_META[category] || { label: category, subtitle: '' };
    if (categoryBadge) categoryBadge.textContent = meta.label;
    if (categorySubtitle) categorySubtitle.textContent = meta.subtitle;

    // Reset Category Body Classes
    document.body.classList.remove(
        'focus-category', 'health-category', 'sport-category',
        'kitchen-category', 'utility-category', 'family-category'
    );
    document.body.classList.add(`${category}-category`);

    localStorage.setItem('pomodoroActiveCategory', category);

    // Resolve the selected timer instance for this category.
    const timers = categoryTimers[category] || [];
    let timer = timerId ? getTimerById(timerId) : null;
    if (!timer || timer.category !== category) {
        timer = timers.find(item => item.id === activeTimerIds[category]) || timers[0] || null;
    }
    if (!timer) {
        const mode = category === 'kitchen' ? 'cooking' : createDefaultTimerState(category).lastMode;
        timer = {
            id: `timer-${category}-1`,
            name: defaultTimerName(category, mode),
            category,
            state: createDefaultTimerState(category, mode),
            run: null
        };
        categoryTimers[category] = [timer];
    }
    activeTimerIds[category] = timer.id;
    currentTimerId = timer.id;
    categoryStates[category] = timer.state;

    activeRun = timer.run || null;
    expectedEndTime = activeRun?.expectedEndTime ?? null;
    expectedStartTime = activeRun?.expectedStartTime ?? null;
    breathPhaseStartTime = activeRun?.breathPhaseStartTime ?? null;
    isRunning = Boolean(activeRun);

    // Choose submode: explicit target -> running mode -> last category view -> timer's saved mode -> first submode
    let chosenMode = targetMode;
    if (!chosenMode && timer.run) chosenMode = timer.run.mode;
    if (!chosenMode) chosenMode = categoryLastMode[category];
    if (!chosenMode) chosenMode = timer.state.lastMode;
    if (!chosenMode) {
        const firstSubmode = document.querySelector(`.mode-switcher[data-category="${category}"] .mode-btn`);
        chosenMode = firstSubmode ? firstSubmode.dataset.mode : 'focus';
    }
    if (!isBoardMode(chosenMode)) {
        timer.state.lastMode = chosenMode;
    }
    categoryLastMode[category] = chosenMode;

    applyCategoryState(category, chosenMode);
    renderModeView(chosenMode, { preserveState: restore && !isBoardMode(chosenMode) });
    updateCategoryTimerTabs();
    updateActiveTimerBanner();
}

function selectTimer(timerId, options = {}) {
    const timer = getTimerById(timerId);
    if (!timer || timer.category !== currentCategory) return;

    if (!options.skipSnapshot && getSelectedTimer()?.id !== timer.id) {
        snapshotCurrentCategoryState();
    }

    activeTimerIds[currentCategory] = timer.id;
    currentTimerId = timer.id;
    categoryStates[currentCategory] = timer.state;

    activeRun = timer.run || null;
    expectedEndTime = activeRun?.expectedEndTime ?? null;
    expectedStartTime = activeRun?.expectedStartTime ?? null;
    breathPhaseStartTime = activeRun?.breathPhaseStartTime ?? null;
    isRunning = Boolean(activeRun);

    const mode = options.mode || timer.run?.mode || timer.state.lastMode || categoryLastMode[currentCategory] || 'focus';
    if (!isBoardMode(mode)) {
        timer.state.lastMode = mode;
    }
    categoryLastMode[currentCategory] = mode;

    applyCategoryState(currentCategory, mode);
    renderModeView(mode, { preserveState: true });
    updateCategoryTimerTabSelection();
    updateCategoryTimerTabTimes();
    updateActiveTimerBanner();
}

function switchMode(mode) {
    const targetCategory = MODE_TO_CATEGORY[mode];
    if (targetCategory && targetCategory !== currentCategory) {
        switchCategory(targetCategory, { restore: false, targetMode: mode });
        return;
    }

    // If explicitly clicking a mode button inside the same category while THIS category's timer is running,
    // stop the active run in this category unless clicking the already-active mode.
    if (activeRun && activeRun.category === currentCategory && activeRun.mode !== mode) {
        pauseActiveRun();
    }

    renderModeView(mode, { preserveState: false });
    updateCategoryTimerTabs();
    saveTimerSessionState();
    updateActiveTimerBanner();
}

function renderModeView(mode, { preserveState = false } = {}) {
    currentSubMode = mode;
    currentMode = mode;
    categoryLastMode[currentCategory] = mode;
    const selectedTimer = getSelectedTimer();
    if (!isBoardMode(mode)) {
        if (categoryStates[currentCategory]) {
            categoryStates[currentCategory].lastMode = mode;
        }
        if (selectedTimer) {
            selectedTimer.state.lastMode = mode;
        }
    }

    // Update Mode Buttons UI
    modeBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    // Reset Mode Body Classes cleanly (preserving theme & category classes)
    document.body.classList.remove(
        'focus-mode', 'short-break', 'long-break', 'flowtime-mode', 'flowtime-break',
        'breath-mode', 'grounding-mode', 'microbreak-mode', 'health-mode',
        'interval-mode', 'stopwatch-mode', 'sport-mode',
        'multi-mode', 'grill-mode',
        'countdown-mode', 'deadline-mode', 'utility-mode',
        'turns-mode'
    );

    // Hide all mode-specific panels
    breathOptions.classList.add('hidden');
    if (cookingOptions) cookingOptions.classList.add('hidden');
    if (customBreathConfig) customBreathConfig.classList.add('hidden');
    breathInstruction.classList.add('hidden');
    groundingInstruction.classList.add('hidden');
    grillDashboard.classList.add('hidden');
    if (sportPresets) sportPresets.classList.add('hidden');
    intervalOptions.classList.add('hidden');
    multiTimerDashboard.classList.add('hidden');
    if (countdownPresets) countdownPresets.classList.add('hidden');
    deadlineOptions.classList.add('hidden');
    turnsOptions.classList.add('hidden');
    activeChildDisplay.classList.add('hidden');
    if (turnExtensionControls) turnExtensionControls.classList.add('hidden');
    if (turnsProgressContainer) turnsProgressContainer.classList.add('hidden');
    if (nextTurnBtn) nextTurnBtn.classList.add('hidden');
    circle.classList.remove('breathing-ring');

    // Default visibility for Timer Stage
    if (timerContainer) timerContainer.style.display = '';
    if (mainControls) mainControls.style.display = '';

    const runningHere = isViewingActiveRun();

    // Configure Mode-Specific UI
    if (mode === 'flowtime') {
        document.body.classList.add('flowtime-mode');
        titleDisplay.textContent = 'Flowtime';
        if (!preserveState && !runningHere) {
            elapsedFlowtime = 0;
            timeLeft = 0;
            currentSessionDuration = 0;
        }
    } else if (mode === 'breath') {
        document.body.classList.add('breath-mode');
        breathOptions.classList.remove('hidden');
        if (currentBreathSession === 'custom' && customBreathConfig) {
            updateCustomBreathParams();
            customBreathConfig.classList.remove('hidden');
        }
        breathSessionBtns.forEach(b => b.classList.toggle('active', b.dataset.session === currentBreathSession));
        titleDisplay.textContent = 'Breathing';
        if (breathInstruction) {
            breathInstruction.textContent = 'Ready?';
            breathInstruction.classList.remove('hidden');
        }
        if (!preserveState && !runningHere) {
            currentSessionDuration = BREATH_SESSIONS[currentBreathSession].duration * 60;
            timeLeft = currentSessionDuration;
            breathPhaseIndex = 0;
            breathTimeInPhase = 0;
        }
    } else if (mode === 'grounding') {
        document.body.classList.add('grounding-mode');
        groundingInstruction.classList.remove('hidden');
        titleDisplay.textContent = 'Grounding';
        if (!preserveState && !runningHere) {
            currentSessionDuration = 5 * 60;
            timeLeft = currentSessionDuration;
            groundingStepIndex = -1;
        }
        handleGroundingTick();
    } else if (mode === 'microbreak') {
        document.body.classList.add('health-mode', 'microbreak-mode');
        titleDisplay.textContent = 'Micro-Break';
        if (!preserveState && !runningHere) {
            currentSessionDuration = 60;
            timeLeft = 60;
        }
    } else if (isIntervalMode(mode)) {
        document.body.classList.add('interval-mode');
        if (sportPresets) sportPresets.classList.remove('hidden');
        intervalOptions.classList.remove('hidden');
        if (mode === 'sets') {
            titleDisplay.textContent = 'Sets';
            activeSportPresetGroup = preserveState && activeSportPresetGroup ? activeSportPresetGroup : 'sets';
            if (!preserveState && !runningHere) {
                if (intervalSets < 2) {
                    intervalWorkTime = 30;
                    intervalRestTime = 15;
                    totalIntervalCycles = 5;
                    intervalSets = 3;
                    intervalSetPause = 60;
                    activeSportPresetId = 'sets-5-30-15-60';
                }
                currentCycle = 1;
                currentSet = 1;
                intervalPhase = 'work';
                isIntervalRest = false;
                timeLeft = intervalWorkTime;
                currentSessionDuration = intervalWorkTime;
            }
        } else {
            titleDisplay.textContent = 'Intervals';
            if (!preserveState) {
                activeSportPresetGroup = 'interval';
            }
            if (!preserveState && !runningHere) {
                readIntervalInputs();
                currentCycle = 1;
                currentSet = 1;
                intervalPhase = 'work';
                isIntervalRest = false;
                timeLeft = intervalWorkTime;
                currentSessionDuration = intervalWorkTime;
            }
        }
        syncTimerSettingsControls();
    } else if (mode === 'stopwatch') {
        document.body.classList.add('sport-mode', 'stopwatch-mode');
        titleDisplay.textContent = 'Stopwatch';
        if (!preserveState && !runningHere) {
            timeLeft = 0;
            currentSessionDuration = 0;
        }
    } else if (mode === 'grill') {
        document.body.classList.add('grill-mode');
        grillDashboard.classList.remove('hidden');
        if (timerContainer) timerContainer.style.display = 'none';
        if (mainControls) mainControls.style.display = 'none';
        titleDisplay.textContent = 'Grill Master';
        if (!grillTimerIntervalId) startGrillLoop();
    } else if (mode === 'short') {
        document.body.classList.add('short-break');
        titleDisplay.textContent = 'Short Break';
        if (!preserveState && !runningHere) {
            currentSessionDuration = modes.short * 60;
            timeLeft = currentSessionDuration;
        }
    } else if (mode === 'long') {
        document.body.classList.add('long-break');
        titleDisplay.textContent = 'Long Break';
        if (!preserveState && !runningHere) {
            currentSessionDuration = modes.long * 60;
            timeLeft = currentSessionDuration;
        }
    } else if (mode === 'cooking') {
        document.body.classList.add('kitchen-mode');
        if (cookingOptions) cookingOptions.classList.remove('hidden');
        titleDisplay.textContent = 'Cook Timer';
        if (cookingNameInput) cookingNameInput.value = cookingName;
        if (!preserveState && !runningHere) {
            currentSessionDuration = cookingDurationMins * 60;
            timeLeft = currentSessionDuration;
        }
    } else if (mode === 'multi') {
        document.body.classList.add('multi-mode');
        multiTimerDashboard.classList.remove('hidden');
        if (timerContainer) timerContainer.style.display = 'none';
        if (mainControls) mainControls.style.display = 'none';
        titleDisplay.textContent = 'Kitchen';
        if (!multiTimerIntervalId) startMultiTimerLoop();
    } else if (mode === 'countdown') {
        document.body.classList.add('countdown-mode');
        if (countdownPresets) countdownPresets.classList.remove('hidden');
        titleDisplay.textContent = 'Timer';
        if (!preserveState && !runningHere) {
            countdownPresetMins = 10;
            currentSessionDuration = countdownPresetMins * 60;
            timeLeft = currentSessionDuration;
        }
        countdownPresetChips.forEach(chip => {
            chip.classList.toggle('active', parseInt(chip.dataset.countdownMins) === countdownPresetMins);
        });
    } else if (mode === 'deadline') {
        document.body.classList.add('deadline-mode', 'utility-mode');
        deadlineOptions.classList.remove('hidden');
        titleDisplay.textContent = 'Deadline Timer';
    } else if (mode === 'turns') {
        document.body.classList.add('turns-mode');
        turnsOptions.classList.remove('hidden');
        titleDisplay.textContent = 'Sharing Turns';
        if (turnExtensionControls) turnExtensionControls.classList.remove('hidden');
        if (turnsProgressContainer) turnsProgressContainer.classList.remove('hidden');
        if (nextTurnBtn) nextTurnBtn.classList.remove('hidden');
        if (!preserveState && !runningHere) {
            isOvertime = false;
            currentSessionDuration = turnDuration * 60;
            timeLeft = currentSessionDuration;
        }
        renderChildrenList();
    } else {
        document.body.classList.add('focus-mode');
        titleDisplay.textContent = 'Focus';
        if (!preserveState && !runningHere) {
            currentSessionDuration = modes.focus * 60;
            timeLeft = currentSessionDuration;
        }
    }

    // Show Task Section only in Focus category
    const isFocusCategory = currentCategory === 'focus';
    const taskSection = document.querySelector('.task-section');
    if (taskSection) taskSection.classList.toggle('hidden', !isFocusCategory);

    // Sync State & Controls
    if (runningHere) {
        syncActiveRunToClock(activeRun);
        expectedEndTime = activeRun?.expectedEndTime ?? null;
        expectedStartTime = activeRun?.expectedStartTime ?? null;
        breathPhaseStartTime = activeRun?.breathPhaseStartTime ?? null;
        applyCategoryState(currentCategory, currentMode);
        isRunning = true;
        startBtn.textContent = currentMode === 'flowtime' ? 'Stop & Break' : 'Pause';
    } else {
        if (preserveState) {
            applyCategoryState(currentCategory, currentMode);
        }
        isRunning = false;
        startBtn.textContent = 'Start';
        if (phaseCountdown) phaseCountdown.textContent = '';
    }

    updateDisplay();
    updateCategoryTimerTabs();
}

function applyTheme(themeValue) {
    document.body.classList.remove('light-theme', 'dark-theme');

    if (themeValue === 'light') {
        document.body.classList.add('light-theme');
    } else if (themeValue === 'dark') {
        document.body.classList.add('dark-theme');
    } else if (themeValue === 'system') {
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        document.body.classList.add(isDark ? 'dark-theme' : 'light-theme');
    }
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (theme === 'system') {
        applyTheme('system');
    }
});

// --- History Logic ---

function addToHistory(taskName, durationOverride = null, interruptions = null, pausedTime = null) {
    if (!taskName) taskName = 'Untitled Session';

    const finalInterruptions = interruptions !== null ? interruptions : sessionInterruptions;
    let finalPausedTime = pausedTime !== null ? pausedTime : sessionPausedTime;

    if (pausedTime === null && pauseStartTime) {
        const currentPauseDuration = Math.round((Date.now() - pauseStartTime) / 1000);
        finalPausedTime += currentPauseDuration;
    }

    const entry = {
        id: Date.now(),
        task: taskName,
        date: new Date().toLocaleString(),
        duration: durationOverride || Math.round(currentSessionDuration / 60),
        interruptions: finalInterruptions,
        pausedTime: finalPausedTime
    };

    history.unshift(entry);
    localStorage.setItem('pomodoroHistory', JSON.stringify(history));
    renderHistory();
}

function sanitizeHistory() {
    let changed = false;
    history = history.map(item => {
        const id = Number(item.id);
        const duration = parseInt(item.duration);
        if (item.id !== id || item.duration !== duration) {
            changed = true;
            return { ...item, id: isNaN(id) ? Date.now() : id, duration: isNaN(duration) ? 25 : duration };
        }
        return item;
    });
    if (changed) {
        localStorage.setItem('pomodoroHistory', JSON.stringify(history));
    }
}

function formatDuration(totalMins) {
    if (totalMins < 60) return `${totalMins}m`;
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function calculateHistoryStats() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayOfWeek = now.getDay();
    const diffToMonday = (dayOfWeek === 0 ? 6 : dayOfWeek - 1);
    const weekStart = todayStart - (diffToMonday * 24 * 60 * 60 * 1000);

    let totalMins = 0;
    let todayMins = 0;
    let weekMins = 0;

    history.forEach(item => {
        const id = Number(item.id);
        if (isNaN(id) || id === 0) return;

        const duration = parseInt(item.duration) || 0;
        totalMins += duration;

        if (id >= todayStart - 100) {
            todayMins += duration;
        }
        if (id >= weekStart - 100) {
            weekMins += duration;
        }
    });

    statsToday.textContent = formatDuration(todayMins);
    statsWeek.textContent = formatDuration(weekMins);
    statsTotal.textContent = formatDuration(totalMins);

    updateGoalUI(todayMins, weekMins);
}

function updateGoalUI(todayMins, weekMins) {
    const dailyGoalMins = goals.daily * 60;
    const weeklyGoalMins = goals.weekly * 60;

    const dailyPercent = Math.min(100, Math.round((todayMins / dailyGoalMins) * 100)) || 0;
    const weeklyPercent = Math.min(100, Math.round((weekMins / weeklyGoalMins) * 100)) || 0;

    goalProgressToday.style.width = `${dailyPercent}%`;
    goalProgressWeek.style.width = `${weeklyPercent}%`;

    goalTextToday.textContent = `${dailyPercent}% of ${goals.daily}h goal`;
    goalTextWeek.textContent = `${weeklyPercent}% of ${goals.weekly}h goal`;

    goalProgressToday.style.background = dailyPercent >= 100
        ? 'linear-gradient(90deg, #4ade80, #22c55e)'
        : 'linear-gradient(90deg, #ff6b6b, #ff8e8e)';

    goalProgressWeek.style.background = weeklyPercent >= 100
        ? 'linear-gradient(90deg, #4ade80, #22c55e)'
        : 'linear-gradient(90deg, #ff6b6b, #ff8e8e)';
}

function renderHistory() {
    calculateHistoryStats();
    historyList.innerHTML = '';

    if (history.length === 0) {
        historyList.innerHTML = '<li style="text-align:center; opacity:0.5; margin-top:2rem;">No history yet</li>';
        return;
    }

    history.forEach(item => {
        const li = document.createElement('li');
        const isRoutine = item.type === 'routine';
        li.className = `history-item${isRoutine ? ' routine-history-item' : ''}`;

        const dateObj = new Date(item.id);
        const dateStr = dateObj.toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });

        const interruptions = item.interruptions || 0;
        const pausedTime = item.pausedTime || 0;
        const pausedStr = pausedTime > 0 ? `• Paused: ${Math.round(pausedTime / 60)}m` : '';
        const interruptionsStr = interruptions > 0 ? ` (${interruptions} interruptions)` : '';

        let routineDetails = '';
        if (isRoutine) {
            const steps = Array.isArray(item.steps) ? item.steps : [];
            const statusLabel = item.status === 'completed' ? 'Completed' : 'Interrupted';
            const stepItems = steps.map(step => {
                const stepStatus = step.status || 'completed';
                const stepDuration = Number(step.durationSeconds) || 0;
                return `<li class="history-routine-step ${escapeHtml(stepStatus)}">
                    <span class="history-routine-step-name">${escapeHtml(step.name || 'Step')}</span>
                    <span class="history-routine-step-meta">${escapeHtml(stepStatus)} · ${formatDurationSeconds(stepDuration)}</span>
                </li>`;
            }).join('');
            routineDetails = `
                <div class="history-routine-meta">
                    <span class="history-routine-badge">${escapeHtml(item.routineIcon || '⏱️')} Routine · ${escapeHtml(statusLabel)}</span>
                </div>
                ${steps.length > 0 ? `<details class="history-routine-steps">
                    <summary>${steps.length} step${steps.length === 1 ? '' : 's'} · ${formatDurationSeconds(item.durationSeconds || 0)}</summary>
                    <ul class="history-routine-step-list">${stepItems}</ul>
                </details>` : ''}
            `;
        }

        li.innerHTML = `
            <div class="history-info">
                <span class="history-task" contenteditable="true" data-id="${item.id}" data-type="task">${escapeHtml(item.task)}</span>
                <span class="history-time" contenteditable="true" data-id="${item.id}" data-type="date">${escapeHtml(dateStr)}</span>
                ${routineDetails}
                <div class="history-stats">${pausedStr}${interruptionsStr}</div>
            </div>
            <div class="history-actions">
                <span class="history-duration" contenteditable="true" data-id="${item.id}" data-type="duration">${item.duration}m</span>
                <button class="delete-item-btn" data-id="${item.id}" aria-label="Delete item" type="button">✕</button>
            </div>
        `;
        historyList.appendChild(li);
    });
}

historyList.addEventListener('click', (e) => {
    if (e.target.classList.contains('delete-item-btn')) {
        const id = parseInt(e.target.dataset.id);
        if (id) {
            deleteHistoryItem(id);
        }
    }
});

function deleteHistoryItem(id) {
    history = history.filter(item => item.id !== id);
    localStorage.setItem('pomodoroHistory', JSON.stringify(history));
    renderHistory();
}

function updateHistoryItem(id, type, value) {
    const itemIndex = history.findIndex(item => item.id === id);
    if (itemIndex === -1) return;

    if (type === 'task') {
        history[itemIndex].task = value;
    } else if (type === 'duration') {
        const duration = parseInt(value.replace(/[^\d]/g, ''));
        if (!isNaN(duration) && duration > 0) {
            history[itemIndex].duration = duration;
        }
    } else if (type === 'date') {
        let newDate = new Date(value);

        if (isNaN(newDate.getTime())) {
            const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
            const mMatch = value.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2})/);

            if (mMatch) {
                const month = months.indexOf(mMatch[1]);
                const day = parseInt(mMatch[2]);
                const year = new Date().getFullYear();
                const tMatch = value.match(/(\d{1,2}):(\d{1,2})(\s*(am|pm))?/i);
                let hour = 0, min = 0;
                if (tMatch) {
                    hour = parseInt(tMatch[1]);
                    min = parseInt(tMatch[2]);
                    if (tMatch[4]?.toLowerCase() === 'pm' && hour < 12) hour += 12;
                    if (tMatch[4]?.toLowerCase() === 'am' && hour === 12) hour = 0;
                }
                newDate = new Date(year, month, day, hour, min);
            } else {
                const dMatch = value.match(/(\d{1,2})[\.\/](\d{1,2})([\.\/](\d{2,4}))?/);
                if (dMatch) {
                    const day = parseInt(dMatch[1]);
                    const month = parseInt(dMatch[2]) - 1;
                    let year = dMatch[4] ? parseInt(dMatch[4]) : new Date().getFullYear();
                    if (year < 100) year += 2000;
                    newDate = new Date(year, month, day);
                }
            }
        }

        if (!isNaN(newDate.getTime())) {
            if (newDate.getFullYear() < 2010) {
                newDate.setFullYear(new Date().getFullYear());
            }
            history[itemIndex].id = Number(newDate.getTime());
            history.sort((a, b) => b.id - a.id);
        } else {
            console.error(`Failed to parse date: "${value}"`);
        }
    }

    localStorage.setItem('pomodoroHistory', JSON.stringify(history));
    renderHistory();
}

historyList.addEventListener('focusout', (e) => {
    if (e.target.hasAttribute('contenteditable')) {
        const id = parseInt(e.target.dataset.id);
        const type = e.target.dataset.type;
        let newValue = e.target.innerText.trim();

        if (type === 'duration') {
            newValue = newValue.replace(/m$/, '');
        }

        if (newValue || type === 'task') {
            updateHistoryItem(id, type, newValue);
        } else {
            renderHistory();
        }
    }
});

historyList.addEventListener('keydown', (e) => {
    if (e.target.hasAttribute('contenteditable') && e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
    }
});

// --- Timer Logic ---

async function requestNotificationPermission() {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'default') {
        try {
            const result = await Notification.requestPermission();
            updateNotificationStatusUI();
            return result;
        } catch (err) {
            updateNotificationStatusUI();
            return Notification.permission;
        }
    }
    updateNotificationStatusUI();
    return Notification.permission;
}

async function sendAppNotification(title, body, options = {}) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;

    const payload = {
        body,
        icon: 'icon-192.png',
        badge: 'icon-192.png',
        tag: options.tag || `timer-alert-${Date.now()}`,
        renotify: options.renotify !== false,
        vibrate: [200, 100, 200],
        requireInteraction: Boolean(options.requireInteraction)
    };

    // Prefer Service Worker notifications (required for Android Chrome & locked phones)
    if ('serviceWorker' in navigator) {
        try {
            const registration = await navigator.serviceWorker.getRegistration();
            if (registration && typeof registration.showNotification === 'function') {
                await registration.showNotification(title, payload);
                return true;
            }
        } catch (err) {
            // Fall through to window Notification API
        }
    }

    try {
        new Notification(title, payload);
        return true;
    } catch (err) {
        return false;
    }
}

function showNotification(customMsg = null, title = 'Timer Finished') {
    const msg = customMsg || (activeRun?.mode === 'focus' || currentMode === 'focus'
        ? 'Focus complete! Take a break.'
        : 'Timer complete!');
    return sendAppNotification(title, msg, { tag: 'timer-finished' });
}

function syncTimerClock(timer, now = Date.now()) {
    if (!timer || !timer.run) return 0;
    const run = timer.run;
    const state = timer.state;

    if (run.mode === 'flowtime') {
        const elapsed = Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
        state.elapsedFlowtime = elapsed;
        return elapsed;
    }
    if (run.mode === 'stopwatch') {
        const elapsed = Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
        state.timeLeft = elapsed;
        return elapsed;
    }
    if (run.mode === 'deadline') {
        const remaining = state.deadlineTarget
            ? Math.max(0, Math.floor((state.deadlineTarget - now) / 1000))
            : 0;
        state.timeLeft = remaining;
        return remaining;
    }
    if (run.mode === 'turns' && state.isOvertime) {
        const overtime = Math.max(0, Math.floor((now - run.expectedStartTime) / 1000));
        state.timeLeft = overtime;
        return overtime;
    }

    const remaining = Math.max(0, Math.ceil((run.expectedEndTime - now) / 1000));
    state.timeLeft = remaining;
    return remaining;
}

function syncTimerStateToForeground(timer) {
    if (!timer) return;
    categoryStates[timer.category] = timer.state;

    if (timer.category === currentCategory) {
        activeTimerIds[currentCategory] = timer.id;
        currentTimerId = timer.id;
        activeRun = timer.run || null;
        expectedEndTime = activeRun?.expectedEndTime ?? null;
        expectedStartTime = activeRun?.expectedStartTime ?? null;
        breathPhaseStartTime = activeRun?.breathPhaseStartTime ?? null;
        isRunning = Boolean(activeRun);
        applyCategoryState(currentCategory, getTimerMode(timer));
    }
}

function buildRunForTimer(timer, now = Date.now(), options = {}) {
    const state = timer.state || {};
    const mode = getTimerMode(timer);
    let duration = Number(state.timeLeft);
    if (!Number.isFinite(duration)) duration = getTimerDefaultDuration(timer, mode);
    duration = Math.max(0, duration);

    if (!state.sessionStartedAt && mode !== 'deadline') {
        state.sessionStartedAt = now;
    }

    let expectedEndTime = null;
    let expectedStartTime = null;

    if (mode === 'flowtime') {
        expectedStartTime = now - (Math.max(0, state.elapsedFlowtime || 0) * 1000);
    } else if (mode === 'stopwatch') {
        expectedStartTime = now - (duration * 1000);
    } else if (mode === 'turns' && state.isOvertime) {
        expectedStartTime = now - (duration * 1000);
    } else if (mode !== 'deadline') {
        expectedEndTime = now + (duration * 1000);
    }

    const run = {
        timerId: timer.id,
        category: timer.category,
        mode,
        expectedEndTime,
        expectedStartTime,
        startedAt: mode === 'deadline' ? null : (state.sessionStartedAt || now),
        breathPhaseStartTime: null
    };
    const routineId = options.routineId || timer.routineId || null;
    const executionId = options.executionId || timer.routineExecutionId || null;
    if (routineId) run.routineId = routineId;
    if (executionId) run.routineExecutionId = executionId;
    timer.run = run;
    return run;
}

function startTimerRun(timer, options = {}) {
    const { silent = false } = options;
    if (!timer || timer.run) return false;

    const state = timer.state || (timer.state = {});
    if (state.pauseStartTime) {
        state.sessionPausedTime = (state.sessionPausedTime || 0) + Math.max(0, Math.round((Date.now() - state.pauseStartTime) / 1000));
        state.pauseStartTime = null;
    }

    const run = buildRunForTimer(timer, Date.now(), options);
    if (isTimerSelected(timer)) {
        activeRun = run;
        expectedEndTime = run.expectedEndTime;
        expectedStartTime = run.expectedStartTime;
        breathPhaseStartTime = run.breathPhaseStartTime;
        isRunning = true;
        applyCategoryState(timer.category, getTimerMode(timer));
        startBtn.textContent = getTimerMode(timer) === 'flowtime' ? 'Stop & Break' : 'Pause';
    }

    if (!silent) playFeedback('start');
    startTickerLoop();
    saveTimerSessionState();
    updateCategoryTimerTabs();
    updateCategoryRunningIndicators();
    updateActiveTimerBanner();
    return true;
}

function pauseTimerRun(timer, options = {}) {
    const { silent = false } = options;
    if (!timer || !timer.run) return false;

    const run = timer.run;
    const now = Date.now();
    syncTimerClock(timer, now);

    if (run.mode === 'focus' || run.mode === 'flowtime') {
        timer.state.sessionInterruptions = (timer.state.sessionInterruptions || 0) + 1;
        timer.state.pauseStartTime = now;
    }

    timer.run = null;
    if (isTimerSelected(timer)) {
        isRunning = false;
        startBtn.textContent = 'Start';
        syncTimerStateToForeground(timer);
        updateDisplay();
    }

    if (!silent) playFeedback('pause');
    saveTimerSessionState();
    updateCategoryTimerTabs();
    updateCategoryRunningIndicators();
    updateActiveTimerBanner();
    return true;
}

function clearActiveRun() {
    const selected = getSelectedTimer();
    if (selected) selected.run = null;

    activeRun = null;
    expectedEndTime = null;
    expectedStartTime = null;
    breathPhaseStartTime = null;
    isRunning = false;

    if (!anyMainTimerRunning() && !isRoutineLive() && timerId) {
        clearInterval(timerId);
        timerId = null;
    }
}

function pauseActiveRun() {
    const timer = getSelectedTimer();
    if (!timer || !timer.run) return;
    pauseTimerRun(timer);
}

function startBackgroundRun(category, mode) {
    const timers = categoryTimers[category] || [];
    const timer = timers.find(item => item.id === activeTimerIds[category]) || timers[0];
    if (!timer) return;

    timer.state.lastMode = mode;
    timer.state.timeLeft = getTimerDefaultDuration(timer, mode);
    timer.state.currentSessionDuration = timer.state.timeLeft;
    startTimerRun(timer, { silent: true });
}

function advanceBackgroundTimer(timer, now = Date.now()) {
    if (!timer || !timer.run) return;
    if (timer.isRoutineTimer || timer.run.routineId) {
        advanceRoutineStepTimer(timer, now);
        return;
    }
    const mode = timer.run.mode;
    const state = timer.state;

    if (mode === 'breath') {
        syncTimerClock(timer, now);
        const session = BREATH_SESSIONS[state.breathSession || currentBreathSession];
        if (session && session.phases.length > 0) {
            let phaseIdx = state.breathPhaseIndex || 0;
            let phase = session.phases[phaseIdx] || session.phases[0];
            if (!timer.run.breathPhaseStartTime) {
                timer.run.breathPhaseStartTime = now - ((state.breathTimeInPhase || 0) * 1000);
            }
            let timeInPhase = Math.max(0, Math.floor((now - timer.run.breathPhaseStartTime) / 1000));
            if (timeInPhase >= phase.duration) {
                phaseIdx = (phaseIdx + 1) % session.phases.length;
                timeInPhase = 0;
                timer.run.breathPhaseStartTime = now;
                phase = session.phases[phaseIdx];
            }
            state.breathPhaseIndex = phaseIdx;
            state.breathTimeInPhase = timeInPhase;
        }
        if ((state.timeLeft || 0) <= 0) completeBackgroundTimer(timer, now);
        return;
    }

    if (isIntervalMode(mode)) {
        let guard = 0;
        while (timer.run && guard++ < 60) {
            const remaining = syncTimerClock(timer, now);
            if (remaining > 0) break;

            const result = advanceIntervalPhase(state);
            if (result.done) {
                state.currentCycle = 1;
                state.currentSet = 1;
                state.intervalPhase = 'work';
                state.isIntervalRest = false;
                state.timeLeft = result.work;
                state.currentSessionDuration = result.work;
                completeBackgroundTimer(timer, now);
                break;
            }
            timer.run.expectedEndTime = now + (result.duration * 1000);
            playFeedback('completion');
        }
        return;
    }

    if (mode === 'turns') {
        syncTimerClock(timer, now);
        if (state.isOvertime || (state.timeLeft || 0) > 0) return;

        playFeedback('completion');
        showNotification('Turn finished!');
        if (autoAdvanceTurns && Array.isArray(turnsNames) && turnsNames.length > 0) {
            state.currentTurnIndex = ((state.currentTurnIndex || 0) + 1) % turnsNames.length;
            state.isOvertime = false;
            state.timeLeft = (state.turnDuration || turnDuration) * 60;
            state.currentSessionDuration = state.timeLeft;
            timer.run.expectedEndTime = now + (state.timeLeft * 1000);
            timer.run.startedAt = now;
        } else {
            state.isOvertime = true;
            state.timeLeft = 0;
            timer.run.expectedStartTime = now;
            timer.run.expectedEndTime = null;
        }
        return;
    }

    syncTimerClock(timer, now);

    if (mode === 'grounding') {
        const sessionDur = state.currentSessionDuration || (5 * 60);
        state.groundingStepIndex = Math.min(4, Math.max(0, Math.floor((sessionDur - (state.timeLeft || 0)) / 60)));
    }

    if (['flowtime', 'stopwatch', 'deadline'].includes(mode)) return;
    if ((state.timeLeft || 0) <= 0) {
        completeBackgroundTimer(timer, now);
    }
}

function persistSessionSettings() {
    localStorage.setItem('pomodoroSessionSettings', JSON.stringify({
        autoStartBreaks,
        autoStartWork,
        longBreakInterval,
        focusCount,
        flowtimeRatio
    }));
}

function autoTransitionBackgroundTimer(timer) {
    const state = timer.state;
    let nextMode = null;

    if (state.lastMode === 'focus') {
        if (focusCount >= longBreakInterval) {
            nextMode = 'long';
            focusCount = 0;
        } else {
            nextMode = 'short';
        }
    } else if (state.lastMode === 'short' || state.lastMode === 'long') {
        nextMode = 'focus';
    }

    if (nextMode) {
        state.lastMode = nextMode;
        state.timeLeft = getTimerDefaultDuration(timer, nextMode);
        state.currentSessionDuration = state.timeLeft;
        state.sessionStartedAt = null;
        state.isOvertime = false;
        state.breathPhaseStartTime = null;
        persistSessionSettings();

        const shouldAutoStart = nextMode === 'focus' ? autoStartWork : autoStartBreaks;
        if (shouldAutoStart) {
            startTimerRun(timer, { silent: true });
        }
    }
}

function tickBackgroundTimers(now = Date.now()) {
    const selectedTimer = getSelectedTimer();
    getAllTimers().forEach(timer => {
        if (!timer.run) return;
        if (selectedTimer && timer.id === selectedTimer.id) return;
        advanceBackgroundTimer(timer, now);
    });
}

function startTickerLoop() {
    if (timerId) clearInterval(timerId);
    timerId = setInterval(() => {
        const currentTime = Date.now();
        tickBackgroundTimers(currentTime);

        if (activeRoutine) {
            updateRoutineExecutionUI();
            if (currentView === 'timers') renderActiveTimersDashboard();
        }

        if (!activeRun) {
            updateCategoryTimerTabTimes();
            updateActiveTimerBanner();
            if (!anyMainTimerRunning() && !isRoutineLive() && timerId) {
                clearInterval(timerId);
                timerId = null;
            }
            return;
        }

        const run = activeRun;
        const catState = categoryStates[run.category];
        const viewing = isViewingActiveRun();

        if (run.mode === 'flowtime') {
            const elapsed = Math.floor((currentTime - run.expectedStartTime) / 1000);
            catState.elapsedFlowtime = elapsed;
            if (viewing) elapsedFlowtime = elapsed;
        } else if (run.mode === 'breath') {
            handleBreathingTick(currentTime);
        } else if (run.mode === 'stopwatch') {
            const elapsed = Math.floor((currentTime - run.expectedStartTime) / 1000);
            catState.timeLeft = elapsed;
            if (viewing) timeLeft = elapsed;
        } else if (run.mode === 'deadline') {
            const diff = deadlineTarget ? deadlineTarget - currentTime : 0;
            const remaining = Math.floor(diff / 1000);
            catState.timeLeft = remaining;
            if (viewing) timeLeft = remaining;

            if (diff > 100 * 60 * 1000) {
                const sec = Math.floor(currentTime / 1000);
                if (sec % 60 !== 0) {
                    if (!viewing) updateActiveTimerBanner();
                    return;
                }
            }
        } else if (run.mode === 'turns') {
            if (catState.isOvertime) {
                const overtime = Math.floor((currentTime - run.expectedStartTime) / 1000);
                catState.timeLeft = overtime;
                if (viewing) timeLeft = overtime;
            } else {
                const remaining = Math.ceil((run.expectedEndTime - currentTime) / 1000);
                catState.timeLeft = remaining;
                if (viewing) timeLeft = remaining;

                if (remaining <= 0) {
                    playFeedback('completion');
                    showNotification('Turn finished!');

                    if (autoAdvanceTurns) {
                        nextTurn(false);
                        return;
                    } else {
                        catState.isOvertime = true;
                        catState.timeLeft = 0;
                        run.expectedStartTime = currentTime;
                        run.expectedEndTime = null;
                        if (viewing) {
                            isOvertime = true;
                            timeLeft = 0;
                            expectedStartTime = currentTime;
                            expectedEndTime = null;
                        }
                    }
                }
            }
        } else {
            const remaining = Math.ceil((run.expectedEndTime - currentTime) / 1000);
            catState.timeLeft = remaining;
            if (viewing) timeLeft = remaining;
        }

        if (run.mode === 'grounding') {
            handleGroundingTick(currentTime, catState.currentSessionDuration, catState.timeLeft);
        }
        if (isIntervalMode(run.mode)) {
            const ended = handleIntervalTick(currentTime);
            if (ended) {
                updateCategoryTimerTabTimes();
                return;
            }
        }

        updateCategoryTimerTabTimes();

        if (viewing) {
            updateDisplay();
        } else {
            updateActiveTimerBanner();
            const activeSecs = run.mode === 'flowtime' ? catState.elapsedFlowtime : catState.timeLeft;
            document.title = `${formatTime(activeSecs)} - ${MODE_NAME_MAP[run.mode] || 'Timer'}`;
        }

        // Completion check for finite countdowns
        if (
            run.mode !== 'flowtime' &&
            run.mode !== 'stopwatch' &&
            run.mode !== 'deadline' &&
            run.mode !== 'turns' &&
            catState.timeLeft <= 0
        ) {
            // Routine-owned foreground timer completion: delegate to the routine
            // orchestrator so independent-timer side-effects do not fire.
            if (activeRun && activeRun.routineId && activeRoutine && activeRoutine.isRunning && activeRun.routineId === activeRoutine.routineId) {
                clearActiveRun();
                completeCurrentRoutineStep();
                return;
            }

            const completedMode = run.mode;
            const completedCategory = run.category;
            const completedDur = catState.currentSessionDuration;
            const completedTimer = getSelectedTimer();

            recordTimerCompletion({
                source: 'main',
                category: completedCategory,
                mode: completedMode,
                name: completedTimer
                    ? getTimerCompletionName(completedTimer)
                    : getMainTimerDisplayName(completedCategory, completedMode, catState),
                durationSeconds: completedDur
            });

            clearActiveRun();
            if (viewing) {
                isRunning = false;
                startBtn.textContent = 'Start';
            }
            catState.sessionStartedAt = null;
            if (viewing) sessionStartedAt = null;

            playFeedback('completion');
            showNotification();

            if (completedMode === 'breath') {
                catState.timeLeft = BREATH_SESSIONS[catState.breathSession || currentBreathSession].duration * 60;
                if (viewing && breathInstruction) {
                    breathInstruction.textContent = 'Finished';
                    if (phaseCountdown) phaseCountdown.textContent = '';
                    breathInstruction.classList.remove('pulse');
                    circle.classList.remove('breathing-ring');
                }
                saveTimerSessionState();
                updateActiveTimerBanner();
                return;
            }

            if (completedMode === 'focus') {
                addToHistory(
                    currentTaskText.textContent || completedTimer?.name || MODE_NAME_MAP[completedMode] || 'Focus',
                    Math.round(completedDur / 60),
                    catState.sessionInterruptions || 0,
                    catState.sessionPausedTime || 0
                );
                focusCount++;
                catState.sessionInterruptions = 0;
                catState.sessionPausedTime = 0;
                catState.pauseStartTime = null;
                if (viewing) {
                    sessionInterruptions = 0;
                    sessionPausedTime = 0;
                    pauseStartTime = null;
                }

                localStorage.setItem('pomodoroSessionSettings', JSON.stringify({
                    autoStartBreaks,
                    autoStartWork,
                    longBreakInterval,
                    focusCount,
                    flowtimeRatio
                }));
            }

            // Reset finished mode's stored duration back to default
            catState.timeLeft = getDefaultDurationForMode(completedMode);
            catState.currentSessionDuration = catState.timeLeft;
            if (viewing) {
                timeLeft = catState.timeLeft;
                currentSessionDuration = catState.currentSessionDuration;
                updateDisplay();
            }

            let nextMode = null;
            if (completedCategory === 'focus') {
                nextMode = handleAutoTransition(viewing);
            }
            saveTimerSessionState();
            updateActiveTimerBanner();

            // Inline completion experience (only when nothing auto-started)
            if (viewing && !isRunning) {
                showCompletionExperience({
                    category: completedCategory,
                    mode: completedMode,
                    nextMode,
                    title: completedMode === 'focus' ? 'Focus session complete!' : 'Session complete!',
                    subtitle: nextMode
                        ? `Up next: ${MODE_NAME_MAP[nextMode] || nextMode}`
                        : 'Take a moment before continuing.',
                    allowExtend: ['countdown', 'cooking', 'microbreak', 'turns'].includes(completedMode)
                });
            }
        }

        updateCategoryTimerTabTimes();
        updateActiveTimerBanner();

        // Keep the routine execution panel in sync while a routine is live.
        if (activeRoutine) {
            updateRoutineExecutionUI();
        }
    }, 1000);
}

async function startTimer() {
    if (isRunning && isViewingActiveRun()) {
        if (currentMode === 'flowtime') {
            stopFlowtime();
        } else {
            pauseTimer();
        }
        return;
    }

    unlockAudio();
    requestNotificationPermission();

    if (pauseStartTime) {
        const pausedDuration = Math.round((Date.now() - pauseStartTime) / 1000);
        sessionPausedTime += pausedDuration;
        pauseStartTime = null;
    }

    const now = Date.now();

    if (currentMode === 'deadline') {
        if (!deadlineTarget && !deadlineInput.value) {
            alert('Please select a target date and time.');
            return;
        }
        if (deadlineInput.value) {
            const target = new Date(deadlineInput.value).getTime();
            if (target > now) {
                deadlineTarget = target;
                localStorage.setItem('pomodoroDeadline', deadlineTarget);
            } else if (!deadlineTarget) {
                alert('Please select a future time.');
                return;
            }
        }
    }

    isRunning = true;
    startBtn.textContent = currentMode === 'flowtime' ? 'Stop & Break' : 'Pause';
    hideCompletionExperience();

    if (currentMode === 'flowtime') {
        expectedStartTime = now - (elapsedFlowtime * 1000);
        expectedEndTime = null;
    } else if (currentMode === 'stopwatch') {
        expectedStartTime = now - (timeLeft * 1000);
        expectedEndTime = null;
    } else if (currentMode === 'deadline') {
        expectedStartTime = null;
        expectedEndTime = null;
    } else if (currentMode === 'turns' && isOvertime) {
        expectedStartTime = now - (timeLeft * 1000);
        expectedEndTime = null;
    } else {
        expectedEndTime = now + (timeLeft * 1000);
        expectedStartTime = null;
    }

    // Preserve the real session start across pause/resume so start/end math stays correct.
    if (!sessionStartedAt && currentMode !== 'deadline') {
        sessionStartedAt = (currentMode === 'flowtime' || currentMode === 'stopwatch' || (currentMode === 'turns' && isOvertime))
            ? expectedStartTime
            : now;
    }
    const startedAtForRun = (currentMode === 'deadline') ? null : (sessionStartedAt || now);

    snapshotCurrentCategoryState();
    const selectedTimer = getSelectedTimer();
    activeRun = {
        timerId: selectedTimer?.id || null,
        category: currentCategory,
        mode: currentMode,
        expectedEndTime,
        expectedStartTime,
        startedAt: startedAtForRun,
        breathPhaseStartTime: null
    };
    if (selectedTimer) {
        selectedTimer.run = activeRun;
        currentTimerId = selectedTimer.id;
    }

    playFeedback('start');
    startTickerLoop();
    saveTimerSessionState();
    updateActiveTimerBanner();
    updateCategoryTimerTabs();
    updateDisplay();
}

function handleAutoTransition(updateForeground = true) {
    const timer = getSelectedTimer();
    const state = timer && timer.category === 'focus' ? timer.state : categoryStates.focus;
    let nextMode = 'focus';

    if (state.lastMode === 'focus' || currentMode === 'focus') {
        if (focusCount >= longBreakInterval) {
            nextMode = 'long';
            focusCount = 0;
        } else {
            nextMode = 'short';
        }
    }

    const nextDur = timer ? getTimerDefaultDuration(timer, nextMode) : getDefaultDurationForMode(nextMode);
    state.lastMode = nextMode;
    state.timeLeft = nextDur;
    state.currentSessionDuration = nextDur;

    if (currentCategory === 'focus' && updateForeground) {
        renderModeView(nextMode, { preserveState: true });
    }

    const shouldAutoStart = nextMode === 'focus' ? autoStartWork : autoStartBreaks;
    if (shouldAutoStart) {
        if (currentCategory === 'focus') {
            startTimer();
        } else if (timer) {
            startTimerRun(timer, { silent: true });
        }
    }

    return nextMode;
}

function stopFlowtime() {
    if (elapsedFlowtime > 0) {
        const breakMins = Math.max(1, Math.floor(elapsedFlowtime / 60 / flowtimeRatio));
        const focusDurationMins = Math.ceil(elapsedFlowtime / 60);

        addToHistory(currentTaskText.textContent || 'Flowtime Session', focusDurationMins);

        clearActiveRun();
        isRunning = false;
        elapsedFlowtime = 0;
        sessionInterruptions = 0;
        sessionPausedTime = 0;
        pauseStartTime = null;

        categoryStates.focus.lastMode = 'short';
        categoryStates.focus.timeLeft = breakMins * 60;
        categoryStates.focus.currentSessionDuration = breakMins * 60;
        categoryStates.focus.elapsedFlowtime = 0;

        renderModeView('short', { preserveState: true });

        if (autoStartBreaks) {
            startTimer();
        } else {
            updateDisplay();
        }
    } else {
        pauseTimer();
    }
}

function pauseTimer() {
    if (isViewingActiveRun()) {
        pauseActiveRun();
    } else {
        isRunning = false;
        startBtn.textContent = 'Start';
        expectedEndTime = null;
        expectedStartTime = null;
        breathPhaseStartTime = null;
        playFeedback('pause');
        updateDisplay();
    }
}

function resetTimer() {
    if (isViewingActiveRun()) {
        clearActiveRun();
    }
    isRunning = false;
    startBtn.textContent = 'Start';
    elapsedFlowtime = 0;

    if (currentMode === 'breath') {
        if (currentBreathSession === 'custom') {
            updateCustomBreathParams();
        }
        currentSessionDuration = BREATH_SESSIONS[currentBreathSession].duration * 60;
    } else if (currentMode === 'grill' || currentMode === 'multi' || currentMode === 'deadline') {
        currentSessionDuration = 0;
    } else if (isIntervalMode(currentMode)) {
        currentSessionDuration = intervalWorkTime;
        currentCycle = 1;
        currentSet = 1;
        intervalPhase = 'work';
        isIntervalRest = false;
    } else if (currentMode === 'grounding') {
        currentSessionDuration = 5 * 60;
        groundingStepIndex = -1;
    } else if (currentMode === 'microbreak') {
        currentSessionDuration = 60;
    } else if (currentMode === 'stopwatch') {
        currentSessionDuration = 0;
    } else if (currentMode === 'countdown') {
        currentSessionDuration = countdownPresetMins * 60;
    } else if (currentMode === 'turns') {
        currentSessionDuration = turnDuration * 60;
        isOvertime = false;
        timeDisplay.classList.remove('overtime');
    } else {
        currentSessionDuration = (modes[currentMode] || 25) * 60;
    }

    timeLeft = currentSessionDuration;

    breathPhaseIndex = 0;
    breathTimeInPhase = 0;
    if (breathInstruction) {
        breathInstruction.textContent = 'Ready?';
        breathInstruction.classList.remove('pulse');
    }
    circle.classList.remove('breathing-ring');

    sessionInterruptions = 0;
    sessionPausedTime = 0;
    pauseStartTime = null;
    expectedEndTime = null;
    expectedStartTime = null;
    breathPhaseStartTime = null;
    sessionStartedAt = null;
    if (categoryStates[currentCategory]) {
        categoryStates[currentCategory].sessionStartedAt = null;
    }

    circle.style.strokeDashoffset = 0;
    if (phaseCircle) phaseCircle.style.strokeDashoffset = phaseCircle.getTotalLength ? phaseCircle.getTotalLength() : phaseCircumference;
    if (phaseCountdown) phaseCountdown.textContent = '';

    snapshotCurrentCategoryState();
    saveTimerSessionState();
    updateActiveTimerBanner();
    updateDisplay();
}

function handleBreathingTick(now = Date.now()) {
    const run = activeRun;
    const catState = categoryStates.health;
    const sessionKey = catState.breathSession || currentBreathSession;
    const session = BREATH_SESSIONS[sessionKey];
    const viewing = isViewingActiveRun();

    const remaining = Math.ceil((run.expectedEndTime - now) / 1000);
    catState.timeLeft = remaining;
    if (viewing) timeLeft = remaining;

    let phaseIdx = catState.breathPhaseIndex || 0;
    let currentPhase = session.phases[phaseIdx] || session.phases[0];

    if (!run.breathPhaseStartTime) {
        run.breathPhaseStartTime = now - ((catState.breathTimeInPhase || 0) * 1000);
    }

    let timeInPhase = Math.floor((now - run.breathPhaseStartTime) / 1000);
    if (timeInPhase >= currentPhase.duration) {
        phaseIdx = (phaseIdx + 1) % session.phases.length;
        timeInPhase = 0;
        run.breathPhaseStartTime = now;
        currentPhase = session.phases[phaseIdx];
    }

    catState.breathPhaseIndex = phaseIdx;
    catState.breathTimeInPhase = timeInPhase;

    if (!viewing) return;

    breathPhaseIndex = phaseIdx;
    breathTimeInPhase = timeInPhase;

    breathInstruction.textContent = currentPhase.type;
    breathInstruction.classList.remove('hidden');

    const remainingInPhase = currentPhase.duration - timeInPhase;
    phaseCountdown.textContent = remainingInPhase;

    const phasePercent = (timeInPhase / currentPhase.duration) * 100;
    if (currentPhase.type === 'Inhale') {
        setProgress(phasePercent, phaseCircle, phaseCircumference);
    } else if (currentPhase.type === 'Exhale') {
        setProgress(100 - phasePercent, phaseCircle, phaseCircumference);
    } else if (currentPhase.type === 'Hold') {
        if (currentPhase.empty) {
            setProgress(0, phaseCircle, phaseCircumference);
            breathInstruction.textContent = 'Hold (Empty)';
        } else {
            setProgress(100, phaseCircle, phaseCircumference);
        }
    }
}

// --- Edit Timer Logic ---
timeDisplay.addEventListener('click', () => {
    if (!EDITABLE_TIME_MODES.has(currentMode)) return;
    if (document.querySelector('.timer-input')) return;

    if (isViewingActiveRun()) pauseTimer();

    const currentText = timeDisplay.textContent;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.className = 'timer-input';
    input.maxLength = 5;

    timeDisplay.textContent = '';
    timeDisplay.appendChild(input);
    input.focus();
    input.select();

    let saved = false;
    const saveTime = () => {
        if (saved) return;
        saved = true;
        const val = input.value.trim();
        const match = val.match(/^(\d{1,2})(:(\d{1,2}))?$/);

        if (match) {
            let mins = parseInt(match[1]);
            let secs = match[3] ? parseInt(match[3]) : 0;
            if (mins > 99) mins = 99;
            if (secs > 59) secs = 59;

            if (!(mins === 0 && secs === 0)) {
                timeLeft = (mins * 60) + secs;
                currentSessionDuration = timeLeft;
                snapshotCurrentCategoryState();
                saveTimerSessionState();
            }
        }
        updateDisplay();
    };

    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            saveTime();
        }
    });

    input.addEventListener('blur', () => {
        saveTime();
    });
});

// --- Task Queue Logic ---
let taskQueue = [];

const savedQueue = localStorage.getItem('pomodoroTaskQueue');
if (savedQueue) {
    taskQueue = JSON.parse(savedQueue);
}

const activeTaskDisplay = document.getElementById('active-task-display');
const addTaskBtn = document.getElementById('add-task-btn');
const queueContainer = document.getElementById('queue-container');
const taskQueueList = document.getElementById('task-queue-list');

function saveQueue() {
    localStorage.setItem('pomodoroTaskQueue', JSON.stringify(taskQueue));
    updateTaskUI();
}

function updateTaskUI() {
    if (taskQueue.length > 0) {
        const active = taskQueue[0];
        currentTaskText.textContent = active.text;
        activeTaskDisplay.classList.remove('hidden');
    } else {
        currentTaskText.textContent = '';
        activeTaskDisplay.classList.add('hidden');
    }

    taskQueueList.innerHTML = '';
    if (taskQueue.length > 1) {
        queueContainer.classList.remove('hidden');
        const upcoming = taskQueue.slice(1);
        upcoming.forEach((task, i) => {
            const index = i + 1;
            const li = document.createElement('li');
            li.className = 'queue-item';
            li.draggable = true;
            li.dataset.index = index;

            li.innerHTML = `
                <div class="drag-handle">⋮⋮</div>
                <span class="task-text task-item-text" contenteditable="true" data-index="${index}">${escapeHtml(task.text)}</span>
                <div class="item-actions">
                    <button class="promote-btn" data-index="${index}" title="Make Current" type="button">⬆</button>
                    <button class="remove-queue-btn delete-task-btn" data-index="${index}" title="Remove" type="button">✕</button>
                </div>
            `;
            taskQueueList.appendChild(li);
        });
    } else {
        queueContainer.classList.add('hidden');
    }
}

function addTaskToQueue(text) {
    if (!text) return;
    taskQueue.push({ id: Date.now(), text });
    saveQueue();
    taskInput.value = '';
}

function completeActiveTask() {
    if (taskQueue.length === 0) return;

    let durationMins;
    if (currentMode === 'flowtime') {
        durationMins = Math.ceil(elapsedFlowtime / 60);
    } else {
        durationMins = Math.ceil((currentSessionDuration - timeLeft) / 60);
    }

    if (durationMins === 0 && (elapsedFlowtime > 0 || (currentMode === 'focus' && timeLeft < currentSessionDuration))) {
        durationMins = 1;
    }

    const completed = taskQueue.shift();
    saveQueue();

    sendAppNotification('Task Completed!', `You finished "${completed.text}". Great job!`, { tag: 'task-completed' });

    addToHistory(completed.text, durationMins);

    sessionInterruptions = 0;
    sessionPausedTime = 0;
    pauseStartTime = null;

    if (currentMode === 'flowtime') {
        const breakMins = Math.max(1, Math.floor(elapsedFlowtime / 60 / flowtimeRatio));
        switchMode('short');
        timeLeft = breakMins * 60;
        currentSessionDuration = timeLeft;
        if (autoStartBreaks) {
            startTimer();
        } else {
            updateDisplay();
        }
    } else {
        switchMode('short');
        if (autoStartBreaks) {
            startTimer();
        } else {
            updateDisplay();
        }
    }
}

function removeTaskFromQueue(index) {
    taskQueue.splice(index, 1);
    saveQueue();
}

function promoteTask(index) {
    if (index <= 0 || index >= taskQueue.length) return;
    const [task] = taskQueue.splice(index, 1);
    taskQueue.unshift(task);
    saveQueue();
}

function updateTaskText(index, newText) {
    if (taskQueue[index]) {
        taskQueue[index].text = newText;
        localStorage.setItem('pomodoroTaskQueue', JSON.stringify(taskQueue));
    }
}

taskInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && taskInput.value.trim() !== '') {
        addTaskToQueue(taskInput.value.trim());
    }
});

addTaskBtn.addEventListener('click', () => {
    if (taskInput.value.trim() !== '') {
        addTaskToQueue(taskInput.value.trim());
    }
});

activeTaskDisplay.addEventListener('click', (e) => {
    if (e.target.id === 'complete-task-btn') {
        completeActiveTask();
    } else if (e.target.id === 'clear-task-btn') {
        if (confirm('Cancel current task?')) {
            taskQueue.shift();
            saveQueue();
        }
    }
});

taskQueueList.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const index = parseInt(btn.dataset.index);

    if (btn.classList.contains('remove-queue-btn')) {
        removeTaskFromQueue(index);
    } else if (btn.classList.contains('promote-btn')) {
        promoteTask(index);
    }
});

taskQueueList.addEventListener('focusout', (e) => {
    if (e.target.classList.contains('task-text')) {
        const index = parseInt(e.target.dataset.index);
        const newText = e.target.innerText.trim();
        if (newText) {
            updateTaskText(index, newText);
        } else {
            updateTaskUI();
        }
    }
});

taskQueueList.addEventListener('keydown', (e) => {
    if (e.target.classList.contains('task-text') && e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
    }
});

currentTaskText.addEventListener('focusout', () => {
    const newText = currentTaskText.innerText.trim();
    if (newText && taskQueue.length > 0) {
        taskQueue[0].text = newText;
        localStorage.setItem('pomodoroTaskQueue', JSON.stringify(taskQueue));
        updateDisplay();
    } else {
        updateTaskUI();
    }
});

currentTaskText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        currentTaskText.blur();
    }
});

let draggedItemIndex = null;

taskQueueList.addEventListener('dragstart', (e) => {
    const item = e.target.closest('.queue-item');
    if (item) {
        draggedItemIndex = parseInt(item.dataset.index);
        item.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
    }
});

taskQueueList.addEventListener('dragend', (e) => {
    const item = e.target.closest('.queue-item');
    if (item) item.classList.remove('dragging');
    draggedItemIndex = null;
});

taskQueueList.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
});

taskQueueList.addEventListener('drop', (e) => {
    e.preventDefault();
    const targetItem = e.target.closest('.queue-item');
    if (targetItem) {
        const targetIndex = parseInt(targetItem.dataset.index);
        if (draggedItemIndex !== null && draggedItemIndex !== targetIndex) {
            const [item] = taskQueue.splice(draggedItemIndex, 1);
            let insertPos = targetIndex;
            if (draggedItemIndex < targetIndex) {
                insertPos = targetIndex - 1;
            }
            taskQueue.splice(insertPos, 0, item);
            saveQueue();
        }
    }
});

updateTaskUI();

// --- Event Listeners ---

startBtn.addEventListener('click', startTimer);
resetBtn.addEventListener('click', resetTimer);

categoryBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        switchCategory(btn.dataset.category, { restore: true });
    });
});

modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        switchMode(btn.dataset.mode);
    });
});

if (categoryTimerTabList) {
    categoryTimerTabList.addEventListener('click', handleCategoryTimerTabClick);
    categoryTimerTabList.addEventListener('dblclick', handleCategoryTimerTabDoubleClick);
}
if (addCategoryTimerBtn) {
    addCategoryTimerBtn.addEventListener('click', () => {
        addCategoryTimer();
    });
}

// Active Timers Dashboard entry points and actions
if (activeTimersBtn) {
    activeTimersBtn.addEventListener('click', openActiveTimersDashboard);
}
if (mobileActiveTimersBtn) {
    mobileActiveTimersBtn.addEventListener('click', openActiveTimersDashboard);
}
if (closeActiveTimersBtn) {
    closeActiveTimersBtn.addEventListener('click', () => {
        switchCategory(currentCategory, { restore: true });
    });
}
if (emptyStateStartBtn) {
    emptyStateStartBtn.addEventListener('click', () => {
        switchCategory('focus', { restore: true, targetMode: 'focus' });
    });
}
if (activeTimersList) {
    activeTimersList.addEventListener('click', handleActiveTimersAction);
}
if (clearCompletedTimersBtn) {
    clearCompletedTimersBtn.addEventListener('click', () => {
        recentCompletions = [];
        localStorage.removeItem('pomodoroRecentCompletions');
        renderActiveTimersDashboard(true);
    });
}

// Help & Guide entry points
if (helpBtn) {
    helpBtn.addEventListener('click', () => openSettingsModal('guide'));
}
if (dashboardGuideBtn) {
    dashboardGuideBtn.addEventListener('click', () => openSettingsModal('guide'));
}
if (guideOpenTimersBtn) {
    guideOpenTimersBtn.addEventListener('click', () => {
        settingsModal.classList.remove('open');
        openActiveTimersDashboard();
    });
}

document.addEventListener('visibilitychange', () => {
    if (!document.hidden && currentView === 'timers') {
        renderActiveTimersDashboard(true);
    }
});
window.addEventListener('focus', () => {
    if (currentView === 'timers') {
        renderActiveTimersDashboard();
    }
});

breathSessionBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        currentBreathSession = btn.dataset.session;
        categoryStates.health.breathSession = currentBreathSession;
        breathSessionBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        if (currentBreathSession === 'custom') {
            customBreathConfig.classList.remove('hidden');
        } else {
            customBreathConfig.classList.add('hidden');
        }
        resetTimer();
    });
});

function updateCustomBreathParams() {
    const inhale = parseInt(customInputs.inhale.value) || 4;
    const hold = parseInt(customInputs.hold.value) || 0;
    const exhale = parseInt(customInputs.exhale.value) || 4;
    const holdEmpty = parseInt(customInputs.holdEmpty.value) || 0;
    const duration = parseInt(customInputs.duration.value) || 5;

    BREATH_SESSIONS.custom.duration = duration;
    BREATH_SESSIONS.custom.phases = [];

    if (inhale > 0) BREATH_SESSIONS.custom.phases.push({ type: 'Inhale', duration: inhale });
    if (hold > 0) BREATH_SESSIONS.custom.phases.push({ type: 'Hold', duration: hold });
    if (exhale > 0) BREATH_SESSIONS.custom.phases.push({ type: 'Exhale', duration: exhale });
    if (holdEmpty > 0) BREATH_SESSIONS.custom.phases.push({ type: 'Hold', duration: holdEmpty, empty: true });

    if (BREATH_SESSIONS.custom.phases.length === 0) {
        BREATH_SESSIONS.custom.phases.push({ type: 'Inhale', duration: 4 });
        BREATH_SESSIONS.custom.phases.push({ type: 'Exhale', duration: 4 });
    }
}

Object.values(customInputs).forEach(input => {
    input.addEventListener('change', () => {
        if (currentMode === 'breath' && currentBreathSession === 'custom') {
            resetTimer();
        }
    });
});

// --- Settings & History Modals ---
let soundEnabled = true;
const soundToggle = document.getElementById('sound-toggle');

function loadSettings() {
    const savedSound = localStorage.getItem('pomodoroSound');
    if (savedSound !== null) {
        soundEnabled = savedSound === 'true';
    }
    if (audioPrefs && typeof audioPrefs.enabled === 'boolean') {
        soundEnabled = soundEnabled && audioPrefs.enabled;
    }
    soundToggle.checked = soundEnabled;
    if (alarmSound) alarmSound.volume = Math.max(0, Math.min(1, audioPrefs?.volume ?? 0.7));
    syncAudioSettingsUI();
}

function openSettingsModal(tab = 'general') {
    if (typeof tab !== 'string') tab = 'general';
    settingsModal.classList.add('open');
    soundToggle.checked = soundEnabled && Boolean(audioPrefs?.enabled);
    inputs.preset.value = 'custom';
    syncDisplaySettingsUI();
    syncAudioSettingsUI();
    switchSettingsTab(tab);
}

function openHistoryModal() {
    renderHistory();
    historyModal.classList.add('open');
}

settingsBtn.addEventListener('click', openSettingsModal);
if (mobileSettingsBtn) mobileSettingsBtn.addEventListener('click', openSettingsModal);

inputs.preset.addEventListener('change', (e) => {
    applyPreset(e.target.value);
});

inputs.theme.addEventListener('change', (e) => {
    applyTheme(e.target.value);
});

closeModalBtn.addEventListener('click', () => {
    soundEnabled = soundToggle.checked;
    audioPrefs.enabled = soundEnabled;
    localStorage.setItem('pomodoroSound', soundEnabled);
    saveAudioPrefs();
    saveSettings();
});

settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
        settingsModal.classList.remove('open');
        inputs.focus.value = modes.focus;
        inputs.short.value = modes.short;
        inputs.long.value = modes.long;
        applyTheme(theme);
    }
});

historyBtn.addEventListener('click', openHistoryModal);
if (mobileHistoryBtn) mobileHistoryBtn.addEventListener('click', openHistoryModal);

closeHistoryBtn.addEventListener('click', () => {
    historyModal.classList.remove('open');
});

historyModal.addEventListener('click', (e) => {
    if (e.target === historyModal) {
        historyModal.classList.remove('open');
    }
});

clearHistoryBtn.addEventListener('click', () => {
    if (confirm('Clear all history?')) {
        history = [];
        localStorage.removeItem('pomodoroHistory');
        renderHistory();
    }
});

// ==================== Routines UI ====================

let routineEditorRoutineId = null;
let routineEditorDraft = null;

function escapeAttribute(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function formatRoutineEstimate(routine) {
    const total = computeRoutineDuration(routine);
    const openEnded = countVariableDurationSteps(routine);
    const parts = [];
    if (total > 0) parts.push(formatDurationSeconds(total));
    if (openEnded > 0) parts.push(`${openEnded} open-ended`);
    return parts.length > 0 ? parts.join(' + ') : '00:00';
}

function renderCategoryOptions(selected) {
    return Object.entries(CATEGORY_META).map(([value, meta]) =>
        `<option value="${escapeAttribute(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(meta.label)}</option>`
    ).join('');
}

function renderStepTypeOptions(selected) {
    return ROUTINE_STEP_TYPES.map(type =>
        `<option value="${escapeAttribute(type.value)}"${type.value === selected ? ' selected' : ''}>${escapeHtml(type.label)}</option>`
    ).join('');
}

function updateRoutinesToolbarVisibility(visible) {
    if (routinesToolbar) routinesToolbar.classList.toggle('hidden', !visible);
}

function updateRoutinesActiveBanner() {
    if (!routinesActiveBanner) return;
    const live = isRoutineLive();
    routinesActiveBanner.classList.toggle('hidden', !live);
    if (!live || !activeRoutine) return;
    const routine = activeRoutine.routineSnapshot;
    const stepNumber = Math.min(activeRoutine.currentStepIndex + 1, routine.steps.length);
    const paused = activeRoutine.isPaused || activeRoutine.status === 'paused';
    const awaiting = activeRoutine.awaitingTransition || activeRoutine.status === 'awaiting-transition';
    const status = awaiting ? 'waiting for next step' : paused ? 'paused' : 'running';
    if (routinesActiveBannerText) {
        routinesActiveBannerText.textContent = `${routine.icon || '⏱️'} ${routine.name} · Step ${stepNumber} of ${routine.steps.length} · ${status}`;
    }
}

function updateRoutineNavIndicator() {
    const live = isRoutineLive();
    [routinesNavDot, mobileRoutinesActiveDot].forEach(dot => {
        if (dot) dot.classList.toggle('hidden', !live);
    });
    [routinesBtn, mobileRoutinesBtn].forEach(btn => {
        if (btn) btn.classList.toggle('has-active-routine', live);
    });
    updateRoutinesActiveBanner();
}

function openRoutinesPanel() {
    if (!routinesModal || !routinesLibraryPanel || !routinesEditorPanel || !routinesExecutionPanel) return;
    routinesModal.classList.add('open');
    routinesModal.setAttribute('aria-hidden', 'false');
    showRoutinesLibrary();
    renderRoutinesList();
    updateRoutineNavIndicator();
}

function closeRoutinesPanel() {
    if (!routinesModal) return;
    routinesModal.classList.remove('open');
    routinesModal.setAttribute('aria-hidden', 'true');
    routineEditorRoutineId = null;
    routineEditorDraft = null;
    showRoutinesLibrary();
}

function showRoutinesLibrary() {
    if (!routinesLibraryPanel || !routinesEditorPanel || !routinesExecutionPanel) return;
    routinesLibraryPanel.classList.remove('hidden');
    routinesEditorPanel.classList.add('hidden');
    routinesExecutionPanel.classList.add('hidden');
    updateRoutinesToolbarVisibility(true);
    const title = document.getElementById('routines-modal-title');
    if (title) title.textContent = 'Routines';
    updateRoutinesActiveBanner();
}

function showRoutineEditor() {
    if (!routinesLibraryPanel || !routinesEditorPanel || !routinesExecutionPanel) return;
    routinesLibraryPanel.classList.add('hidden');
    routinesEditorPanel.classList.remove('hidden');
    routinesExecutionPanel.classList.add('hidden');
    updateRoutinesToolbarVisibility(false);
    const title = document.getElementById('routines-modal-title');
    if (title) title.textContent = routineEditorRoutineId ? 'Edit Routine' : 'New Routine';
    renderRoutineEditor();
}

function showRoutineExecution() {
    if (!routinesLibraryPanel || !routinesEditorPanel || !routinesExecutionPanel) return;
    routinesLibraryPanel.classList.add('hidden');
    routinesEditorPanel.classList.add('hidden');
    routinesExecutionPanel.classList.remove('hidden');
    updateRoutinesToolbarVisibility(false);
    const title = document.getElementById('routines-modal-title');
    if (title) title.textContent = activeRoutine ? 'Routine' : 'Routines';
    updateRoutineExecutionUI();
}

function openRoutinesExecution() {
    if (!activeRoutine || !routinesModal) return;
    routinesModal.classList.add('open');
    routinesModal.setAttribute('aria-hidden', 'false');
    showRoutineExecution();
    updateRoutineNavIndicator();
}

function getFilteredRoutines() {
    const term = (routinesSearch ? routinesSearch.value : '').toLowerCase().trim();
    const selectedCategory = routinesCategoryFilter ? routinesCategoryFilter.value : 'all';
    const favoritesOnly = routinesFavoritesToggle ? routinesFavoritesToggle.checked : false;
    return routines.filter(routine => {
        if (favoritesOnly && !routine.favorite) return false;
        if (selectedCategory && selectedCategory !== 'all' && routine.category !== selectedCategory) return false;
        if (!term) return true;
        const stepText = Array.isArray(routine.steps)
            ? routine.steps.map(step => `${step.name || ''} ${step.description || ''}`).join(' ')
            : '';
        const haystack = `${routine.name} ${routine.description || ''} ${(routine.tags || []).join(' ')} ${stepText}`.toLowerCase();
        return haystack.includes(term);
    }).sort((a, b) => {
        if (a.favorite !== b.favorite) return b.favorite - a.favorite;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
}

function renderRoutinesList() {
    if (!routinesList || !routinesEmpty) return;
    updateRoutinesActiveBanner();
    const items = getFilteredRoutines();
    const hasAnyRoutines = routines.length > 0;
    routinesEmpty.classList.toggle('hidden', items.length > 0);
    if (items.length === 0) {
        const title = routinesEmpty.querySelector('h3');
        const copy = routinesEmpty.querySelector('p');
        if (title) title.textContent = hasAnyRoutines ? 'No routines match' : 'No routines yet';
        if (copy) {
            copy.textContent = hasAnyRoutines
                ? 'Try a different search, category, or favourites filter.'
                : 'Create your first routine to save a sequence of activities and launch it whenever you need it.';
        }
        if (routinesEmptyNewBtn) routinesEmptyNewBtn.classList.toggle('hidden', hasAnyRoutines);
    }

    routinesList.innerHTML = items.map(routine => {
        const stepCount = routine.stepCount || routine.steps.length;
        const est = formatRoutineEstimate(routine);
        const categoryLabel = CATEGORY_META[routine.category]?.label || routine.category;
        const isBuiltIn = Boolean(routine.builtIn);
        const idAttr = escapeAttribute(routine.id);
        return `
            <div class="routine-card${isBuiltIn ? ' built-in' : ''}${routine.favorite ? ' favorite' : ''}"
                 role="button" tabindex="0"
                 aria-label="${escapeAttribute(`${routine.name}, ${stepCount} steps, ${est}`)}"
                 data-routine-id="${idAttr}">
                <div class="routine-icon" aria-hidden="true">${escapeHtml(routine.icon || '⏱️')}</div>
                <div class="routine-card-info">
                    <span class="routine-card-name">${escapeHtml(routine.name)}</span>
                    <span class="routine-card-meta">${stepCount} step${stepCount !== 1 ? 's' : ''} · ${escapeHtml(est)} · ${escapeHtml(categoryLabel)}${isBuiltIn ? ' · example' : ''}</span>
                </div>
                <div class="routine-card-actions">
                    <button class="routine-card-action routine-card-fav" title="${routine.favorite ? 'Unfavourite' : 'Favourite'}" aria-label="${routine.favorite ? 'Unfavourite' : 'Favourite'} ${escapeAttribute(routine.name)}" type="button">${routine.favorite ? '♥' : '☆'}</button>
                    <button class="routine-card-action routine-card-edit" title="Edit" aria-label="Edit ${escapeAttribute(routine.name)}" type="button">✎</button>
                    <button class="routine-card-action routine-card-duplicate" title="Duplicate" aria-label="Duplicate ${escapeAttribute(routine.name)}" type="button">⧉</button>
                    <button class="routine-card-action routine-card-play" title="Start" aria-label="Start ${escapeAttribute(routine.name)}" type="button">▶</button>
                    <button class="routine-card-action routine-card-delete" title="Delete" aria-label="Delete ${escapeAttribute(routine.name)}" type="button">✕</button>
                </div>
            </div>
        `;
    }).join('');

    routinesList.querySelectorAll('.routine-card').forEach(card => {
        const id = card.dataset.routineId;
        card.addEventListener('click', (e) => {
            if (e.target.closest('.routine-card-action')) return;
            startRoutineFromLibrary(id);
        });
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                startRoutineFromLibrary(id);
            }
        });

        const playBtn = card.querySelector('.routine-card-play');
        if (playBtn) playBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            startRoutineFromLibrary(id);
        });
        const editBtn = card.querySelector('.routine-card-edit');
        if (editBtn) editBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openRoutineEditor(id);
        });
        const duplicateBtn = card.querySelector('.routine-card-duplicate');
        if (duplicateBtn) duplicateBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            duplicateRoutineFromLibrary(id);
        });
        const delBtn = card.querySelector('.routine-card-delete');
        if (delBtn) delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteRoutineFromLibrary(id);
        });
        const favBtn = card.querySelector('.routine-card-fav');
        if (favBtn) favBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFavorite(id);
            renderRoutinesList();
        });
    });
}

function openRoutineEditor(id) {
    routineEditorRoutineId = id || null;
    const routine = id ? getRoutineById(id) : null;
    if (id && !routine) {
        routineEditorRoutineId = null;
    }
    routineEditorDraft = {
        id: routine ? routine.id : null,
        name: routine ? routine.name : '',
        description: routine ? routine.description : '',
        icon: routine ? (routine.icon || '⏱️') : '⏱️',
        category: routine ? routine.category : 'focus',
        favorite: Boolean(routine && routine.favorite),
        builtIn: Boolean(routine && routine.builtIn),
        steps: routine
            ? routine.steps.map(step => ({ ...step, config: { ...(step.config || {}) } }))
            : [getDefaultStepConfig(ROUTINE_STEP_TYPE_COUNTDOWN)]
    };
    if (routineEditorErrors) {
        routineEditorErrors.classList.add('hidden');
        routineEditorErrors.innerHTML = '';
    }
    showRoutineEditor();
}

function newRoutine() {
    openRoutineEditor(null);
}

function closeRoutineEditor() {
    routineEditorRoutineId = null;
    routineEditorDraft = null;
    showRoutinesLibrary();
}

function showRoutineEditorErrors(errors) {
    if (!routineEditorErrors) return;
    if (!errors || errors.length === 0) {
        routineEditorErrors.classList.add('hidden');
        routineEditorErrors.innerHTML = '';
        return;
    }
    routineEditorErrors.classList.remove('hidden');
    routineEditorErrors.innerHTML = errors
        .map(error => `<div class="routine-editor-error">${escapeHtml(error)}</div>`)
        .join('');
}

function updateRoutineEditorSummary() {
    if (!routineEditorSummary || !routineEditorDraft) return;
    const total = computeRoutineDuration(routineEditorDraft);
    const openEnded = countVariableDurationSteps(routineEditorDraft);
    const count = routineEditorDraft.steps.length;
    const openText = openEnded > 0 ? ` + ${openEnded} open-ended` : '';
    routineEditorSummary.textContent = `Estimated total: ${formatDurationSeconds(total)}${openText} · ${count} step${count === 1 ? '' : 's'}`;
}

function renderRoutineStepCard(step, index) {
    const variable = isVariableDurationStep(step);
    const durationValue = variable ? '' : Number(((Number(step.durationSeconds) || 0) / 60).toFixed(2));
    const stepIdAttr = escapeAttribute(step.id || '');
    return `
        <div class="routine-step-card" data-step-id="${stepIdAttr}" data-step-index="${index}">
            <div class="routine-step-card-header">
                <span class="routine-step-number">Step ${index + 1}</span>
                <div class="routine-step-actions">
                    <button class="routine-step-action routine-step-up" title="Move up" aria-label="Move step ${index + 1} up" type="button"${index === 0 ? ' disabled' : ''}>▲</button>
                    <button class="routine-step-action routine-step-down" title="Move down" aria-label="Move step ${index + 1} down" type="button"${index === routineEditorDraft.steps.length - 1 ? ' disabled' : ''}>▼</button>
                    <button class="routine-step-action routine-step-dup" title="Duplicate" aria-label="Duplicate step ${index + 1}" type="button">⧉</button>
                    <button class="routine-step-action routine-step-del" title="Remove step" aria-label="Remove step ${index + 1}" type="button">✕</button>
                </div>
            </div>
            <div class="routine-step-grid">
                <label class="routine-step-field routine-step-field-wide">
                    <span>Step name</span>
                    <input type="text" class="select-input" data-step-field="name" maxlength="60" value="${escapeAttribute(step.name || '')}" placeholder="Step name">
                </label>
                <label class="routine-step-field">
                    <span>Activity type</span>
                    <select class="select-input" data-step-field="type">
                        ${renderStepTypeOptions(step.type || ROUTINE_STEP_TYPE_COUNTDOWN)}
                    </select>
                </label>
                <label class="routine-step-field">
                    <span>Category</span>
                    <select class="select-input" data-step-field="category">
                        ${renderCategoryOptions(step.category || getStepCategoryForType(step.type))}
                    </select>
                </label>
                <label class="routine-step-field">
                    <span>Duration (minutes)</span>
                    <input type="number" class="select-input" data-step-field="duration" min="0.01" max="1440" step="0.01"
                        value="${variable ? '' : escapeAttribute(durationValue)}"
                        placeholder="${variable ? 'Open-ended' : 'Minutes'}"${variable ? ' disabled' : ''}>
                </label>
                <label class="routine-step-field">
                    <span>After step</span>
                    <select class="select-input" data-step-field="transitionBehaviour">
                        <option value="auto"${step.transitionBehaviour !== 'confirm' ? ' selected' : ''}>Auto advance</option>
                        <option value="confirm"${step.transitionBehaviour === 'confirm' ? ' selected' : ''}>Wait for confirmation</option>
                    </select>
                </label>
                <label class="routine-step-field routine-step-field-wide">
                    <span>Short description</span>
                    <input type="text" class="select-input" data-step-field="description" maxlength="300" value="${escapeAttribute(step.description || '')}" placeholder="What is this step?">
                </label>
            </div>
            <details class="routine-step-more">
                <summary>Instructions & options</summary>
                <div class="routine-step-more-body">
                    <label class="routine-step-field">
                        <span>Instructions before starting</span>
                        <textarea class="select-input" data-step-field="preparationInstructions" maxlength="500" rows="2" placeholder="Optional guidance shown while this step runs">${escapeHtml(step.preparationInstructions || '')}</textarea>
                    </label>
                    <label class="routine-step-field">
                        <span>Instructions on completion</span>
                        <textarea class="select-input" data-step-field="completionInstructions" maxlength="500" rows="2" placeholder="Optional guidance shown when the step finishes">${escapeHtml(step.completionInstructions || '')}</textarea>
                    </label>
                    <div class="routine-step-toggles">
                        <label class="routine-step-toggle"><input type="checkbox" data-step-field="sound"${step.sound !== false ? ' checked' : ''}> <span>Step sound</span></label>
                        <label class="routine-step-toggle"><input type="checkbox" data-step-field="notification"${step.notification !== false ? ' checked' : ''}> <span>Notification</span></label>
                        <label class="routine-step-toggle"><input type="checkbox" data-step-field="skippable"${step.skippable !== false ? ' checked' : ''}> <span>Skippable</span></label>
                        <label class="routine-step-toggle"><input type="checkbox" data-step-field="repeatable"${step.repeatable ? ' checked' : ''}> <span>Repeatable</span></label>
                    </div>
                </div>
            </details>
        </div>
    `;
}

function renderRoutineEditor() {
    if (!routineStepsList || !routineNameInput || !routineDescriptionInput || !routineIconInput || !routineCategoryInput || !routineFavoriteToggle) return;
    if (!routineEditorDraft) return;

    const draft = routineEditorDraft;
    routineNameInput.value = draft.name || '';
    routineDescriptionInput.value = draft.description || '';
    routineIconInput.value = draft.icon || '⏱️';
    routineCategoryInput.innerHTML = renderCategoryOptions(draft.category || 'focus');
    routineCategoryInput.value = draft.category || 'focus';
    routineFavoriteToggle.checked = Boolean(draft.favorite);
    if (routineDeleteBtn) {
        routineDeleteBtn.style.display = routineEditorRoutineId ? '' : 'none';
        routineDeleteBtn.disabled = !routineEditorRoutineId;
    }
    if (routineDuplicateBtn) routineDuplicateBtn.disabled = false;
    if (routineAddStepBtn) routineAddStepBtn.disabled = draft.steps.length >= 50;

    routineStepsList.innerHTML = draft.steps
        .map((step, index) => renderRoutineStepCard(step, index))
        .join('');

    routineStepsList.querySelectorAll('.routine-step-card').forEach(card => {
        const index = Number(card.dataset.stepIndex);
        const step = draft.steps[index];
        if (!step) return;

        card.querySelectorAll('[data-step-field]').forEach(field => {
            const fieldName = field.dataset.stepField;
            if (fieldName === 'type') {
                field.addEventListener('change', () => {
                    const nextType = field.value;
                    if (!isRoutineStepType(nextType)) return;
                    step.type = nextType;
                    if (isVariableDurationStep(step)) {
                        step.durationSeconds = 0;
                    } else {
                        const defaults = ROUTINE_STEP_TYPE_DEFAULTS[nextType];
                        step.durationSeconds = defaults ? defaults.durationSeconds : 60;
                    }
                    step.category = getStepCategoryForType(nextType);
                    renderRoutineEditor();
                });
                return;
            }
            if (fieldName === 'category') {
                field.addEventListener('change', () => {
                    step.category = field.value;
                });
                return;
            }
            if (fieldName === 'transitionBehaviour') {
                field.addEventListener('change', () => {
                    step.transitionBehaviour = field.value === 'confirm' ? 'confirm' : 'auto';
                });
                return;
            }
            if (fieldName === 'duration') {
                field.addEventListener('input', () => {
                    const minutes = parseFloat(field.value);
                    step.durationSeconds = Number.isFinite(minutes)
                        ? Math.max(0, Math.round(minutes * 60))
                        : 0;
                    updateRoutineEditorSummary();
                });
                return;
            }
            if (['sound', 'notification', 'skippable', 'repeatable'].includes(fieldName)) {
                field.addEventListener('change', () => {
                    step[fieldName] = field.checked;
                });
                return;
            }
            field.addEventListener('input', () => {
                step[fieldName] = field.value;
            });
        });

        const upBtn = card.querySelector('.routine-step-up');
        if (upBtn) upBtn.addEventListener('click', () => moveEditorStep(index, index - 1));
        const downBtn = card.querySelector('.routine-step-down');
        if (downBtn) downBtn.addEventListener('click', () => moveEditorStep(index, index + 1));
        const dupBtn = card.querySelector('.routine-step-dup');
        if (dupBtn) dupBtn.addEventListener('click', () => duplicateEditorStep(index));
        const delBtn = card.querySelector('.routine-step-del');
        if (delBtn) delBtn.addEventListener('click', () => removeEditorStep(index));
    });

    updateRoutineEditorSummary();
    updateRoutinesToolbarVisibility(false);
}

function moveEditorStep(fromIndex, toIndex) {
    if (!routineEditorDraft) return;
    const steps = routineEditorDraft.steps;
    if (fromIndex < 0 || fromIndex >= steps.length || toIndex < 0 || toIndex >= steps.length) return;
    const [moved] = steps.splice(fromIndex, 1);
    steps.splice(toIndex, 0, moved);
    renderRoutineEditor();
}

function duplicateEditorStep(index) {
    if (!routineEditorDraft) return;
    const step = routineEditorDraft.steps[index];
    if (!step) return;
    const copy = {
        ...step,
        id: generateId(),
        config: { ...(step.config || {}) }
    };
    routineEditorDraft.steps.splice(index + 1, 0, copy);
    renderRoutineEditor();
}

function removeEditorStep(index) {
    if (!routineEditorDraft) return;
    if (routineEditorDraft.steps.length <= 1) {
        showRoutineEditorErrors(['A routine needs at least one step.']);
        return;
    }
    routineEditorDraft.steps.splice(index, 1);
    renderRoutineEditor();
}

function addRoutineStep() {
    if (!routineEditorDraft) return;
    if (routineEditorDraft.steps.length >= 50) {
        showRoutineEditorErrors(['A routine can have at most 50 steps.']);
        return;
    }
    routineEditorDraft.steps.push(getDefaultStepConfig(ROUTINE_STEP_TYPE_COUNTDOWN));
    renderRoutineEditor();
    const lastCard = routineStepsList ? routineStepsList.lastElementChild : null;
    if (lastCard && lastCard.scrollIntoView) {
        lastCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function saveRoutineFromEditor() {
    if (!routineEditorDraft) return;

    routineEditorDraft.name = routineNameInput ? routineNameInput.value : routineEditorDraft.name;
    routineEditorDraft.description = routineDescriptionInput ? routineDescriptionInput.value : routineEditorDraft.description;
    routineEditorDraft.icon = routineIconInput ? routineIconInput.value : routineEditorDraft.icon;
    routineEditorDraft.category = routineCategoryInput ? routineCategoryInput.value : routineEditorDraft.category;
    routineEditorDraft.favorite = routineFavoriteToggle ? routineFavoriteToggle.checked : routineEditorDraft.favorite;

    const payload = {
        id: routineEditorRoutineId || undefined,
        name: String(routineEditorDraft.name || '').trim(),
        description: String(routineEditorDraft.description || '').trim(),
        icon: String(routineEditorDraft.icon || '⏱️').trim() || '⏱️',
        category: routineEditorDraft.category || 'focus',
        favorite: Boolean(routineEditorDraft.favorite),
        builtIn: Boolean(routineEditorDraft.builtIn),
        steps: routineEditorDraft.steps.map((step, index) => ({
            ...step,
            name: String(step.name || '').trim(),
            description: String(step.description || '').trim(),
            preparationInstructions: String(step.preparationInstructions || '').trim(),
            completionInstructions: String(step.completionInstructions || '').trim(),
            category: step.category || getStepCategoryForType(step.type),
            type: isRoutineStepType(step.type) ? step.type : ROUTINE_STEP_TYPE_COUNTDOWN,
            durationSeconds: isVariableDurationStep(step)
                ? 0
                : Number(step.durationSeconds)
        }))
    };

    const result = routineEditorRoutineId
        ? updateRoutine(routineEditorRoutineId, payload)
        : addRoutine(payload);

    if (!result.ok) {
        showRoutineEditorErrors(result.errors);
        return;
    }

    routineEditorRoutineId = null;
    routineEditorDraft = null;
    showRoutinesLibrary();
    renderRoutinesList();
    updateRoutineNavIndicator();
}

function duplicateRoutineFromLibrary(id) {
    const copy = duplicateRoutine(id);
    if (!copy) return;
    renderRoutinesList();
}

function deleteRoutineFromLibrary(id) {
    const routine = getRoutineById(id);
    if (!routine) return;
    if (!confirm(`Delete routine "${routine.name}"?`)) return;
    deleteRoutine(id);
    renderRoutinesList();
    updateRoutineNavIndicator();
}

function duplicateRoutineFromEditor() {
    if (!routineEditorDraft) return;
    if (routineEditorRoutineId) {
        const copy = duplicateRoutine(routineEditorRoutineId);
        if (copy) {
            renderRoutinesList();
            openRoutineEditor(copy.id);
        }
        return;
    }
    const copy = JSON.parse(JSON.stringify(routineEditorDraft));
    copy.id = null;
    copy.builtIn = false;
    copy.name = getUniqueRoutineName(`${copy.name || 'Routine'} (Copy)`);
    copy.steps = (copy.steps || []).map(step => ({ ...step, id: generateId() }));
    routineEditorDraft = copy;
    renderRoutineEditor();
}

function deleteRoutineFromEditor() {
    if (!routineEditorRoutineId) return;
    const routine = getRoutineById(routineEditorRoutineId);
    if (!routine) return;
    if (!confirm(`Delete routine "${routine.name}"?`)) return;
    deleteRoutine(routineEditorRoutineId);
    routineEditorRoutineId = null;
    routineEditorDraft = null;
    showRoutinesLibrary();
    renderRoutinesList();
    updateRoutineNavIndicator();
}

function startRoutineFromLibrary(id) {
    const result = startRoutine(id);
    if (!result.ok) {
        alert(result.errors.join('\n'));
        return;
    }
    showRoutineExecution();
    updateRoutineNavIndicator();
}

function stopRoutineFromExecution() {
    if (!activeRoutine) return;
    if (!stopRoutine()) return;
    showRoutinesLibrary();
    renderRoutinesList();
    updateRoutineNavIndicator();
}

function updateRoutineEditorTopField(field, value) {
    if (!routineEditorDraft) return;
    routineEditorDraft[field] = value;
}

// Wire up routines UI listeners
if (routinesBtn) routinesBtn.addEventListener('click', openRoutinesPanel);
if (mobileRoutinesBtn) mobileRoutinesBtn.addEventListener('click', openRoutinesPanel);
if (closeRoutinesBtn) closeRoutinesBtn.addEventListener('click', closeRoutinesPanel);
if (routinesModal) routinesModal.addEventListener('click', (e) => {
    if (e.target === routinesModal) closeRoutinesPanel();
});
if (routinesNewBtn) routinesNewBtn.addEventListener('click', newRoutine);
if (routinesEmptyNewBtn) routinesEmptyNewBtn.addEventListener('click', newRoutine);
if (routinesEditorBack) routinesEditorBack.addEventListener('click', closeRoutineEditor);
if (routineCancelBtn) routineCancelBtn.addEventListener('click', closeRoutineEditor);
if (routinesExecBack) routinesExecBack.addEventListener('click', () => {
    showRoutinesLibrary();
    renderRoutinesList();
});
if (routinesOpenActiveBtn) routinesOpenActiveBtn.addEventListener('click', openRoutinesExecution);
if (routineAddStepBtn) routineAddStepBtn.addEventListener('click', addRoutineStep);
if (routineSaveBtn) routineSaveBtn.addEventListener('click', saveRoutineFromEditor);
if (routineDeleteBtn) routineDeleteBtn.addEventListener('click', deleteRoutineFromEditor);
if (routineDuplicateBtn) routineDuplicateBtn.addEventListener('click', duplicateRoutineFromEditor);
if (routineNameInput) routineNameInput.addEventListener('input', () => updateRoutineEditorTopField('name', routineNameInput.value));
if (routineDescriptionInput) routineDescriptionInput.addEventListener('input', () => updateRoutineEditorTopField('description', routineDescriptionInput.value));
if (routineIconInput) routineIconInput.addEventListener('input', () => updateRoutineEditorTopField('icon', routineIconInput.value));
if (routineCategoryInput) routineCategoryInput.addEventListener('change', () => updateRoutineEditorTopField('category', routineCategoryInput.value));
if (routineFavoriteToggle) routineFavoriteToggle.addEventListener('change', () => updateRoutineEditorTopField('favorite', routineFavoriteToggle.checked));

if (execPrevBtn) execPrevBtn.addEventListener('click', () => {
    previousRoutineStep();
    updateRoutineExecutionUI();
});
if (execToggleBtn) execToggleBtn.addEventListener('click', () => {
    if (!activeRoutine) return;
    if (activeRoutine.isPaused) resumeRoutine(); else pauseRoutine();
    updateRoutineExecutionUI();
});
if (execCompleteBtn) execCompleteBtn.addEventListener('click', () => {
    if (!activeRoutine) return;
    if (activeRoutine.awaitingTransition || activeRoutine.status === 'awaiting-transition') {
        continueRoutine();
    } else {
        completeCurrentRoutineStep();
    }
    updateRoutineExecutionUI();
});
if (execSkipBtn) execSkipBtn.addEventListener('click', () => {
    skipCurrentRoutineStep();
    updateRoutineExecutionUI();
});
if (execRestartBtn) execRestartBtn.addEventListener('click', () => {
    restartCurrentRoutineStep();
    updateRoutineExecutionUI();
});
if (execStopBtn) execStopBtn.addEventListener('click', stopRoutineFromExecution);
if (execRepeatBtn) execRepeatBtn.addEventListener('click', () => {
    if (!activeRoutine) return;
    const snapshot = activeRoutine.routineSnapshot;
    clearCompletedRoutineState();
    const result = startRoutine(snapshot);
    if (!result.ok) {
        alert(result.errors.join('\n'));
        return;
    }
    showRoutineExecution();
});
if (execLibraryBtn) execLibraryBtn.addEventListener('click', () => {
    if (activeRoutine && activeRoutine.status === 'completed') {
        clearCompletedRoutineState();
    }
    showRoutinesLibrary();
    renderRoutinesList();
});
if (routinesSearch) routinesSearch.addEventListener('input', renderRoutinesList);
if (routinesCategoryFilter) routinesCategoryFilter.addEventListener('change', renderRoutinesList);
if (routinesFavoritesToggle) routinesFavoritesToggle.addEventListener('change', renderRoutinesList);

// ==================== End Routines UI ====================

// === Multi-Timer Logic ===

function createTimer(duration, name = 'Timer') {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    const timer = {
        id,
        name: `${name} ${multiTimers.length + 1}`,
        duration,
        timeLeft: duration,
        isRunning: false,
        totalDuration: duration,
        expectedEndTime: null,
        startedAt: null
    };
    multiTimers.push(timer);
    renderTimerCards();
    saveMultiTimers();
}

function deleteTimer(id) {
    multiTimers = multiTimers.filter(t => t.id !== id);
    renderTimerCards();
    saveMultiTimers();
    updateCategoryRunningIndicators();
}

function toggleMultiTimer(id) {
    const timer = multiTimers.find(t => t.id === id);
    if (timer) {
        if (timer.isRunning && timer.expectedEndTime) {
            timer.timeLeft = Math.max(0, Math.ceil((timer.expectedEndTime - Date.now()) / 1000));
        }
        timer.isRunning = !timer.isRunning;
        timer.expectedEndTime = timer.isRunning ? Date.now() + (timer.timeLeft * 1000) : null;
        if (timer.isRunning && !timer.startedAt) {
            timer.startedAt = Date.now();
        }
        if (timer.isRunning) unlockAudio();
        renderTimerCards();
        saveMultiTimers();
        checkMultiTimerLoop();
        updateCategoryRunningIndicators();
    }
}

function resetMultiTimer(id) {
    const timer = multiTimers.find(t => t.id === id);
    if (timer) {
        timer.isRunning = false;
        timer.timeLeft = timer.totalDuration;
        timer.expectedEndTime = null;
        timer.startedAt = null;
        renderTimerCards();
        saveMultiTimers();
        checkMultiTimerLoop();
        updateCategoryRunningIndicators();
    }
}

function startMultiTimerLoop() {
    if (multiTimerIntervalId) return;
    multiTimerIntervalId = setInterval(() => {
        let activeTimers = 0;
        const now = Date.now();
        multiTimers.forEach(timer => {
            if (timer.isRunning && timer.timeLeft > 0) {
                if (!timer.expectedEndTime) {
                    timer.expectedEndTime = now + (timer.timeLeft * 1000);
                }
                timer.timeLeft = Math.ceil((timer.expectedEndTime - now) / 1000);
                activeTimers++;
                if (timer.timeLeft <= 0) {
                    timer.isRunning = false;
                    timer.timeLeft = 0;
                    timer.expectedEndTime = null;
                    playMultiTimerSound(timer.name);
                    recordTimerCompletion({
                        source: 'multi',
                        category: 'kitchen',
                        mode: 'multi',
                        name: timer.name,
                        durationSeconds: timer.totalDuration || timer.duration || 0
                    });
                    saveMultiTimers();
                    updateCategoryRunningIndicators();
                }
                updateTimerCard(timer.id);
            } else {
                timer.expectedEndTime = null;
            }
        });
        if (activeTimers === 0 && multiTimers.every(t => !t.isRunning) && currentMode !== 'multi') {
            clearInterval(multiTimerIntervalId);
            multiTimerIntervalId = null;
        }
    }, 1000);
}

function checkMultiTimerLoop() {
    const anyRunning = multiTimers.some(t => t.isRunning);
    if (anyRunning && !multiTimerIntervalId) {
        startMultiTimerLoop();
    } else if (!anyRunning && multiTimerIntervalId && currentMode !== 'multi') {
        clearInterval(multiTimerIntervalId);
        multiTimerIntervalId = null;
    }
}

function playMultiTimerSound(name) {
    playFeedback('completion');
    sendAppNotification('Kitchen Timer', `${name} is done!`, { tag: `kitchen-${name}` });
}

function renderTimerCards() {
    timerGrid.innerHTML = '';
    multiTimers.forEach(timer => {
        const card = document.createElement('div');
        card.className = `timer-card ${timer.isRunning ? 'running' : ''} ${timer.timeLeft === 0 && timer.totalDuration > 0 ? 'finished' : ''}`;
        card.id = `timer-card-${timer.id}`;

        const progressPct = timer.totalDuration > 0
            ? ((timer.totalDuration - timer.timeLeft) / timer.totalDuration) * 100
            : 0;

        card.innerHTML = `
            <div class="timer-card-header">
                <input type="text" class="timer-name" value="${escapeHtml(timer.name)}" onchange="updateTimerName(${timer.id}, this.value)">
                <button class="timer-close-btn" onclick="deleteTimer(${timer.id})" type="button">✕</button>
            </div>
            <div class="timer-digits" contenteditable="true" onblur="updateTimerDuration(${timer.id}, this.innerText)" onkeydown="handleTimerDurationKeydown(event, ${timer.id}, this)">${formatTime(timer.timeLeft)}</div>
            <div class="timer-card-controls">
                <button class="card-btn ${timer.isRunning ? 'pause' : 'start'}" onclick="toggleMultiTimer(${timer.id})" type="button">
                    ${timer.isRunning ? 'Pause' : 'Start'}
                </button>
                <button class="card-btn reset" onclick="resetMultiTimer(${timer.id})" type="button">Reset</button>
            </div>
            <div class="card-progress" style="width: ${progressPct}%"></div>
        `;
        timerGrid.appendChild(card);
    });
}

function updateTimerCard(id) {
    const timer = multiTimers.find(t => t.id === id);
    if (!timer) return;

    const card = document.getElementById(`timer-card-${id}`);
    if (card) {
        card.querySelector('.timer-digits').textContent = formatTime(timer.timeLeft);
        const progressParams = timer.totalDuration > 0
            ? ((timer.totalDuration - timer.timeLeft) / timer.totalDuration) * 100
            : 0;
        card.querySelector('.card-progress').style.width = `${progressParams}%`;

        if (timer.timeLeft === 0) {
            card.classList.add('finished');
            card.classList.remove('running');
            card.querySelector('.card-btn').textContent = 'Start';
            card.querySelector('.card-btn').className = 'card-btn start';
        }
    }
}

function updateTimerName(id, newName) {
    const timer = multiTimers.find(t => t.id === id);
    if (timer) {
        timer.name = newName;
        saveMultiTimers();
    }
}

function updateTimerDuration(id, timeString) {
    const timer = multiTimers.find(t => t.id === id);
    if (!timer) return;

    let minutes = 0;
    let seconds = 0;

    if (timeString.includes(':')) {
        const parts = timeString.split(':');
        minutes = parseInt(parts[0]) || 0;
        seconds = parseInt(parts[1]) || 0;
    } else {
        minutes = parseInt(timeString) || 0;
    }

    const newDuration = (minutes * 60) + seconds;
    if (newDuration > 0) {
        timer.duration = newDuration;
        timer.totalDuration = newDuration;
        timer.timeLeft = newDuration;
        timer.isRunning = false;
        timer.expectedEndTime = null;
        timer.startedAt = null;
    }

    renderTimerCards();
    saveMultiTimers();
}

function handleTimerDurationKeydown(e, id, el) {
    if (e.key === 'Enter') {
        e.preventDefault();
        el.blur();
    }
}

function saveMultiTimers() {
    localStorage.setItem('pomodoroMultiTimers', JSON.stringify(multiTimers));
}

function loadMultiTimers() {
    const saved = localStorage.getItem('pomodoroMultiTimers');
    if (saved) {
        multiTimers = JSON.parse(saved);
        const now = Date.now();
        multiTimers.forEach(timer => {
            if (timer.isRunning && timer.expectedEndTime) {
                const rem = Math.ceil((timer.expectedEndTime - now) / 1000);
                if (rem > 0) {
                    timer.timeLeft = rem;
                } else {
                    timer.isRunning = false;
                    timer.timeLeft = 0;
                    timer.expectedEndTime = null;
                }
            }
        });
        renderTimerCards();
        checkMultiTimerLoop();
    }
}

if (addTimerBtn) {
    addTimerBtn.addEventListener('click', () => createTimer(300));
}

presetTimeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const time = parseInt(btn.dataset.time);
        createTimer(time);
    });
});

// === Grill Master Logic ===

function createGrillTimer(duration, name = 'Grill Item', icon = '🔥') {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    const timer = {
        id,
        name: `${name} ${grillTimers.filter(t => t.name.startsWith(name)).length + 1}`,
        icon,
        duration,
        timeLeft: duration,
        isRunning: false,
        totalDuration: duration,
        expectedEndTime: null,
        startedAt: null
    };
    grillTimers.push(timer);
    renderGrillCards();
    saveGrillTimers();
}

function deleteGrillTimer(id) {
    grillTimers = grillTimers.filter(t => t.id !== id);
    renderGrillCards();
    saveGrillTimers();
    updateCategoryRunningIndicators();
}

function toggleGrillTimer(id) {
    const timer = grillTimers.find(t => t.id === id);
    if (timer) {
        if (timer.isRunning && timer.expectedEndTime) {
            timer.timeLeft = Math.max(0, Math.ceil((timer.expectedEndTime - Date.now()) / 1000));
        }
        timer.isRunning = !timer.isRunning;
        timer.expectedEndTime = timer.isRunning ? Date.now() + (timer.timeLeft * 1000) : null;
        if (timer.isRunning && !timer.startedAt) {
            timer.startedAt = Date.now();
        }
        if (timer.isRunning) unlockAudio();
        renderGrillCards();
        saveGrillTimers();
        checkGrillLoop();
        updateCategoryRunningIndicators();
    }
}

function resetGrillTimer(id) {
    const timer = grillTimers.find(t => t.id === id);
    if (timer) {
        timer.isRunning = false;
        timer.timeLeft = timer.totalDuration;
        timer.expectedEndTime = null;
        timer.startedAt = null;
        renderGrillCards();
        saveGrillTimers();
        checkGrillLoop();
        updateCategoryRunningIndicators();
    }
}

function startGrillLoop() {
    if (grillTimerIntervalId) return;
    grillTimerIntervalId = setInterval(() => {
        let activeTimers = 0;
        const now = Date.now();
        grillTimers.forEach(timer => {
            if (timer.isRunning && timer.timeLeft > 0) {
                if (!timer.expectedEndTime) {
                    timer.expectedEndTime = now + (timer.timeLeft * 1000);
                }
                timer.timeLeft = Math.ceil((timer.expectedEndTime - now) / 1000);
                activeTimers++;
                if (timer.timeLeft <= 0) {
                    timer.isRunning = false;
                    timer.timeLeft = 0;
                    timer.expectedEndTime = null;
                    playGrillSound(timer.name);
                    recordTimerCompletion({
                        source: 'grill',
                        category: 'kitchen',
                        mode: 'grill',
                        name: timer.name,
                        durationSeconds: timer.totalDuration || timer.duration || 0
                    });
                    saveGrillTimers();
                    updateCategoryRunningIndicators();
                }
                updateGrillCard(timer.id);
            } else {
                timer.expectedEndTime = null;
            }
        });

        if (activeTimers === 0 && grillTimers.every(t => !t.isRunning) && currentMode !== 'grill') {
            clearInterval(grillTimerIntervalId);
            grillTimerIntervalId = null;
        }
    }, 1000);
}

function checkGrillLoop() {
    const anyRunning = grillTimers.some(t => t.isRunning);
    if (anyRunning && !grillTimerIntervalId) {
        startGrillLoop();
    } else if (!anyRunning && grillTimerIntervalId && currentMode !== 'grill') {
        clearInterval(grillTimerIntervalId);
        grillTimerIntervalId = null;
    }
}

function playGrillSound(name) {
    playFeedback('completion');
    sendAppNotification('Grill Master', `${name} is ready! 🍽️`, { tag: `grill-${name}` });
}

function renderGrillCards() {
    if (!grillTimerGrid) return;
    grillTimerGrid.innerHTML = '';
    grillTimers.forEach(timer => {
        const card = document.createElement('div');
        card.className = `timer-card ${timer.isRunning ? 'running' : ''} ${timer.timeLeft === 0 && timer.totalDuration > 0 ? 'finished' : ''}`;
        card.id = `grill-card-${timer.id}`;

        const progressPct = timer.totalDuration > 0
            ? ((timer.totalDuration - timer.timeLeft) / timer.totalDuration) * 100
            : 0;

        card.innerHTML = `
            <div class="timer-card-header">
                <div style="display:flex; align-items:center; gap:0.5rem; width:82%;">
                    <span style="font-size:1.15rem;">${escapeHtml(timer.icon)}</span>
                    <input type="text" class="timer-name" value="${escapeHtml(timer.name)}" onchange="updateGrillName(${timer.id}, this.value)" style="width:100%;">
                </div>
                <button class="timer-close-btn" onclick="deleteGrillTimer(${timer.id})" type="button">✕</button>
            </div>
            <div class="timer-digits" contenteditable="true" onblur="updateGrillDuration(${timer.id}, this.innerText)" onkeydown="handleGrillDurationKeydown(event, ${timer.id}, this)">${formatTime(timer.timeLeft)}</div>
            <div class="timer-card-controls">
                <button class="card-btn ${timer.isRunning ? 'pause' : 'start'}" onclick="toggleGrillTimer(${timer.id})" type="button">
                    ${timer.isRunning ? 'Pause' : 'Start'}
                </button>
                <button class="card-btn reset" onclick="resetGrillTimer(${timer.id})" type="button">Reset</button>
            </div>
            <div class="card-progress" style="width: ${progressPct}%"></div>
        `;
        grillTimerGrid.appendChild(card);
    });
}

function updateGrillCard(id) {
    const timer = grillTimers.find(t => t.id === id);
    if (!timer) return;

    const card = document.getElementById(`grill-card-${id}`);
    if (card) {
        card.querySelector('.timer-digits').textContent = formatTime(timer.timeLeft);
        const progressPct = timer.totalDuration > 0
            ? ((timer.totalDuration - timer.timeLeft) / timer.totalDuration) * 100
            : 0;
        card.querySelector('.card-progress').style.width = `${progressPct}%`;

        if (timer.timeLeft === 0) {
            card.classList.add('finished');
            card.classList.remove('running');
            card.querySelector('.card-btn').textContent = 'Start';
            card.querySelector('.card-btn').className = 'card-btn start';
        }
    }
}

function updateGrillName(id, newName) {
    const timer = grillTimers.find(t => t.id === id);
    if (timer) {
        timer.name = newName;
        saveGrillTimers();
    }
}

function updateGrillDuration(id, timeString) {
    const timer = grillTimers.find(t => t.id === id);
    if (!timer) return;

    let minutes = 0;
    let seconds = 0;

    if (timeString.includes(':')) {
        const parts = timeString.split(':');
        minutes = parseInt(parts[0]) || 0;
        seconds = parseInt(parts[1]) || 0;
    } else {
        minutes = parseInt(timeString) || 0;
    }

    const newDuration = (minutes * 60) + seconds;
    if (newDuration > 0) {
        timer.duration = newDuration;
        timer.totalDuration = newDuration;
        timer.timeLeft = newDuration;
        timer.isRunning = false;
        timer.expectedEndTime = null;
        timer.startedAt = null;
    }

    renderGrillCards();
    saveGrillTimers();
}

function handleGrillDurationKeydown(e, id, el) {
    if (e.key === 'Enter') {
        e.preventDefault();
        el.blur();
    }
}

function saveGrillTimers() {
    localStorage.setItem('pomodoroGrillTimers', JSON.stringify(grillTimers));
}

function loadGrillTimers() {
    const saved = localStorage.getItem('pomodoroGrillTimers');
    if (saved) {
        grillTimers = JSON.parse(saved);
        const now = Date.now();
        grillTimers.forEach(timer => {
            if (timer.isRunning && timer.expectedEndTime) {
                const rem = Math.ceil((timer.expectedEndTime - now) / 1000);
                if (rem > 0) {
                    timer.timeLeft = rem;
                } else {
                    timer.isRunning = false;
                    timer.timeLeft = 0;
                    timer.expectedEndTime = null;
                }
            }
        });
        renderGrillCards();
        checkGrillLoop();
    }
}

if (addGrillTimerBtn) {
    addGrillTimerBtn.addEventListener('click', () => createGrillTimer(300, 'Custom Item', '🔥'));
}

emojiPresetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const time = parseInt(btn.dataset.time);
        const name = btn.dataset.name;
        const icon = btn.dataset.icon;
        createGrillTimer(time, name, icon);
    });
});

// --- Reliability: Screen Wake Lock, Notifications, Offline & PWA Install ---

let wakeLockSentinel = null;
let wakeLockRequestPending = false;
let deferredInstallPrompt = null;
let wakeLockPrefs = loadWakeLockPrefs();

function loadWakeLockPrefs() {
    try {
        const saved = JSON.parse(localStorage.getItem('pomodoroWakeLock') || 'null');
        if (saved && typeof saved === 'object') {
            return {
                enabled: saved.enabled !== false,
                scope: saved.scope === 'sport-kitchen' ? 'sport-kitchen' : 'all'
            };
        }
    } catch (err) {
        // Use defaults
    }
    return { enabled: true, scope: 'all' };
}

function saveWakeLockPrefs() {
    try {
        localStorage.setItem('pomodoroWakeLock', JSON.stringify(wakeLockPrefs));
    } catch (err) {
        // Ignore storage errors
    }
}

function isWakeLockSupported() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function';
}

function shouldHoldWakeLock() {
    if (!wakeLockPrefs.enabled) return false;
    if (!isWakeLockSupported()) return false;
    if (document.visibilityState !== 'visible') return false;

    const runningMains = getAllRunningTimers();
    const kitchenBoardRunning = multiTimers.some(t => t.isRunning) || grillTimers.some(t => t.isRunning);
    const routineRunning = Boolean(activeRoutine && activeRoutine.isRunning && routineStepTimer && routineStepTimer.run);

    if (wakeLockPrefs.scope === 'sport-kitchen') {
        if (kitchenBoardRunning) return true;
        if (runningMains.some(t => t.category === 'sport' || t.category === 'kitchen')) return true;
        if (routineRunning && (routineStepTimer.category === 'sport' || routineStepTimer.category === 'kitchen')) return true;
        return false;
    }

    return runningMains.length > 0 || kitchenBoardRunning || routineRunning;
}

function updateWakeLockUI() {
    const headerPill = document.getElementById('wake-lock-indicator');
    const statusBadge = document.getElementById('wake-lock-status-badge');
    const toggle = document.getElementById('wake-lock-toggle');
    const scopeSelect = document.getElementById('wake-lock-scope-select');

    const supported = isWakeLockSupported();
    const active = Boolean(wakeLockSentinel && !wakeLockSentinel.released);

    if (toggle) {
        toggle.checked = wakeLockPrefs.enabled;
        toggle.disabled = !supported;
    }
    if (scopeSelect) {
        scopeSelect.value = wakeLockPrefs.scope;
        scopeSelect.disabled = !supported || !wakeLockPrefs.enabled;
    }
    if (headerPill) {
        headerPill.classList.toggle('hidden', !active);
    }
    if (statusBadge) {
        if (!supported) {
            statusBadge.textContent = 'Unsupported';
            statusBadge.className = 'status-pill warn';
        } else if (!wakeLockPrefs.enabled) {
            statusBadge.textContent = 'Off';
            statusBadge.className = 'status-pill neutral';
        } else if (active) {
            statusBadge.textContent = 'Active';
            statusBadge.className = 'status-pill ok';
        } else {
            statusBadge.textContent = 'Standby';
            statusBadge.className = 'status-pill neutral';
        }
    }
}

async function releaseWakeLock() {
    if (!wakeLockSentinel) {
        updateWakeLockUI();
        return;
    }
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    try {
        await sentinel.release();
    } catch (err) {
        // Ignore already-released sentinel
    }
    updateWakeLockUI();
}

async function syncWakeLock() {
    if (!shouldHoldWakeLock()) {
        await releaseWakeLock();
        return;
    }
    if ((wakeLockSentinel && !wakeLockSentinel.released) || wakeLockRequestPending) {
        updateWakeLockUI();
        return;
    }
    wakeLockRequestPending = true;
    try {
        const sentinel = await navigator.wakeLock.request('screen');
        wakeLockRequestPending = false;
        if (!shouldHoldWakeLock()) {
            sentinel.release().catch(() => {});
            updateWakeLockUI();
            return;
        }
        wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', () => {
            if (wakeLockSentinel === sentinel) {
                wakeLockSentinel = null;
            }
            updateWakeLockUI();
        });
    } catch (err) {
        wakeLockRequestPending = false;
    }
    updateWakeLockUI();
}

function updateNotificationStatusUI() {
    const badge = document.getElementById('notification-status-badge');
    const enableBtn = document.getElementById('enable-notifications-btn');
    const testBtn = document.getElementById('test-notification-btn');

    if (!('Notification' in window)) {
        if (badge) {
            badge.textContent = 'Unsupported';
            badge.className = 'status-pill warn';
        }
        if (enableBtn) enableBtn.classList.add('hidden');
        if (testBtn) testBtn.disabled = true;
        return;
    }

    const perm = Notification.permission;
    if (perm === 'granted') {
        if (badge) {
            badge.textContent = 'Enabled';
            badge.className = 'status-pill ok';
        }
        if (enableBtn) enableBtn.classList.add('hidden');
        if (testBtn) testBtn.disabled = false;
    } else if (perm === 'denied') {
        if (badge) {
            badge.textContent = 'Blocked';
            badge.className = 'status-pill danger';
        }
        if (enableBtn) enableBtn.classList.add('hidden');
        if (testBtn) testBtn.disabled = true;
    } else {
        if (badge) {
            badge.textContent = 'Not enabled';
            badge.className = 'status-pill warn';
        }
        if (enableBtn) enableBtn.classList.remove('hidden');
        if (testBtn) testBtn.disabled = false;
    }
}

function isAppInstalled() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true;
}

function updateOfflineUI() {
    const pill = document.getElementById('offline-indicator');
    const isOffline = navigator.onLine === false;
    if (pill) {
        pill.classList.toggle('hidden', !isOffline);
    }
    updatePWAStatusUI();
}

function updatePWAStatusUI() {
    const badge = document.getElementById('pwa-status-badge');
    const installBtn = document.getElementById('install-app-btn');
    const hint = document.getElementById('pwa-install-hint');

    const installed = isAppInstalled();
    const offline = navigator.onLine === false;
    const swControlled = Boolean('serviceWorker' in navigator && navigator.serviceWorker.controller);

    if (installBtn) {
        installBtn.classList.toggle('hidden', installed || !deferredInstallPrompt);
    }

    if (badge) {
        if (offline) {
            badge.textContent = swControlled ? 'Offline ready' : 'Offline';
            badge.className = swControlled ? 'status-pill ok' : 'status-pill warn';
        } else if (installed) {
            badge.textContent = 'Installed';
            badge.className = 'status-pill ok';
        } else if (deferredInstallPrompt) {
            badge.textContent = 'Install ready';
            badge.className = 'status-pill ok';
        } else if (swControlled) {
            badge.textContent = 'Offline ready';
            badge.className = 'status-pill ok';
        } else {
            badge.textContent = 'Web app';
            badge.className = 'status-pill neutral';
        }
    }

    if (hint) {
        if (installed) {
            hint.textContent = 'Installed on this device. Core assets are cached for offline use.';
        } else if (deferredInstallPrompt) {
            hint.textContent = 'Install Focus Timer for full-screen standalone mode, offline support, and reliable notifications.';
        } else {
            hint.textContent = 'Core app assets are cached for offline use. On iOS Safari, tap Share → Add to Home Screen to install.';
        }
    }
}

function syncAllTimersOnResume() {
    const now = Date.now();
    tickBackgroundTimers(now);

    if (activeRun && isViewingActiveRun()) {
        const catState = categoryStates[activeRun.category];
        if (activeRun.mode === 'flowtime') {
            elapsedFlowtime = Math.max(0, Math.floor((now - activeRun.expectedStartTime) / 1000));
            if (catState) catState.elapsedFlowtime = elapsedFlowtime;
        } else if (activeRun.mode === 'stopwatch') {
            timeLeft = Math.max(0, Math.floor((now - activeRun.expectedStartTime) / 1000));
            if (catState) catState.timeLeft = timeLeft;
        } else if (activeRun.mode === 'deadline') {
            timeLeft = deadlineTarget ? Math.max(0, Math.floor((deadlineTarget - now) / 1000)) : 0;
            if (catState) catState.timeLeft = timeLeft;
        } else if (activeRun.expectedEndTime) {
            timeLeft = Math.ceil((activeRun.expectedEndTime - now) / 1000);
            if (catState) catState.timeLeft = timeLeft;
            if (isIntervalMode(activeRun.mode)) {
                let guard = 0;
                while (activeRun && timeLeft <= 0 && guard++ < 60) {
                    const ended = handleIntervalTick(now);
                    if (ended) break;
                    if (activeRun && activeRun.expectedEndTime) {
                        timeLeft = Math.ceil((activeRun.expectedEndTime - now) / 1000);
                    }
                }
            }
        }
        updateDisplay();
    }

    // Catch up Kitchen multi-timers immediately after background sleep
    let multiChanged = false;
    multiTimers.forEach(timer => {
        if (timer.isRunning && timer.expectedEndTime) {
            timer.timeLeft = Math.max(0, Math.ceil((timer.expectedEndTime - now) / 1000));
            if (timer.timeLeft <= 0) {
                timer.isRunning = false;
                timer.expectedEndTime = null;
                playMultiTimerSound(timer.name);
                recordTimerCompletion({
                    source: 'multi',
                    category: 'kitchen',
                    mode: 'multi',
                    name: timer.name,
                    durationSeconds: timer.totalDuration || timer.duration || 0
                });
                multiChanged = true;
            }
            updateTimerCard(timer.id);
        }
    });
    if (multiChanged) {
        saveMultiTimers();
        updateCategoryRunningIndicators();
    }

    // Catch up Grill Master timers immediately after background sleep
    let grillChanged = false;
    grillTimers.forEach(timer => {
        if (timer.isRunning && timer.expectedEndTime) {
            timer.timeLeft = Math.max(0, Math.ceil((timer.expectedEndTime - now) / 1000));
            if (timer.timeLeft <= 0) {
                timer.isRunning = false;
                timer.expectedEndTime = null;
                playGrillSound(timer.name);
                recordTimerCompletion({
                    source: 'grill',
                    category: 'kitchen',
                    mode: 'grill',
                    name: timer.name,
                    durationSeconds: timer.totalDuration || timer.duration || 0
                });
                grillChanged = true;
            }
            updateGrillCard(timer.id);
        }
    });
    if (grillChanged) {
        saveGrillTimers();
        updateCategoryRunningIndicators();
    }

    updateCategoryTimerTabTimes();
    updateActiveTimerBanner();
    syncWakeLock();
}

function initReliabilityFeatures() {
    const testSoundBtn = document.getElementById('test-sound-btn');
    const enableNotificationsBtn = document.getElementById('enable-notifications-btn');
    const testNotificationBtn = document.getElementById('test-notification-btn');
    const wakeLockToggle = document.getElementById('wake-lock-toggle');
    const wakeLockScopeSelect = document.getElementById('wake-lock-scope-select');
    const installAppBtn = document.getElementById('install-app-btn');

    if (testSoundBtn) {
        testSoundBtn.addEventListener('click', () => {
            unlockAudio();
            playFeedback('completion', { force: true });
        });
    }

    if (enableNotificationsBtn) {
        enableNotificationsBtn.addEventListener('click', async () => {
            await requestNotificationPermission();
            updateNotificationStatusUI();
        });
    }

    if (testNotificationBtn) {
        testNotificationBtn.addEventListener('click', async () => {
            unlockAudio();
            if ('Notification' in window && Notification.permission === 'default') {
                await requestNotificationPermission();
            }
            await sendAppNotification('Focus Timer', 'Notifications are working! You will be alerted when timers end.', { tag: 'timer-test' });
            updateNotificationStatusUI();
        });
    }

    if (wakeLockToggle) {
        wakeLockToggle.addEventListener('change', () => {
            wakeLockPrefs.enabled = wakeLockToggle.checked;
            saveWakeLockPrefs();
            syncWakeLock();
        });
    }

    if (wakeLockScopeSelect) {
        wakeLockScopeSelect.addEventListener('change', () => {
            wakeLockPrefs.scope = wakeLockScopeSelect.value === 'sport-kitchen' ? 'sport-kitchen' : 'all';
            saveWakeLockPrefs();
            syncWakeLock();
        });
    }

    if (installAppBtn) {
        installAppBtn.addEventListener('click', async () => {
            if (!deferredInstallPrompt) return;
            deferredInstallPrompt.prompt();
            try {
                await deferredInstallPrompt.userChoice;
            } catch (err) {
                // Ignore dismissed prompt errors
            }
            deferredInstallPrompt = null;
            updatePWAStatusUI();
        });
    }

    // Unlock audio on the first user interaction anywhere in the app
    const firstUnlock = () => unlockAudio();
    document.addEventListener('pointerdown', firstUnlock, { once: true, passive: true });
    document.addEventListener('keydown', firstUnlock, { once: true, passive: true });

    // Background tab return & phone unlock catch-up + Wake Lock re-acquisition
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            syncAllTimersOnResume();
        } else {
            updateWakeLockUI();
        }
    });
    window.addEventListener('focus', () => {
        syncAllTimersOnResume();
    });

    // Online / offline status updates
    window.addEventListener('online', updateOfflineUI);
    window.addEventListener('offline', updateOfflineUI);

    // PWA installability lifecycle
    window.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        deferredInstallPrompt = event;
        updatePWAStatusUI();
    });
    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        updatePWAStatusUI();
    });

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            updatePWAStatusUI();
        });
    }

    updateNotificationStatusUI();
    updateWakeLockUI();
    updateOfflineUI();
    syncWakeLock();
}

// Boot
loadRecentCompletions();
loadMultiTimers();
loadGrillTimers();
init();

// --- PWA Update Logic ---
window.addEventListener('pwaUpdateAvailable', (event) => {
    const registration = event.detail;
    if (!registration || !registration.waiting) return;

    const notification = document.createElement('div');
    notification.id = 'pwa-update-toast';
    notification.className = 'glass-toast';
    notification.innerHTML = `
        <div class="toast-content">
            <p>A new version is available!</p>
            <button id="pwa-update-btn" class="btn small" type="button">Update Now</button>
        </div>
    `;

    document.body.appendChild(notification);

    document.getElementById('pwa-update-btn').addEventListener('click', () => {
        registration.waiting.postMessage('SKIP_WAITING');
        notification.remove();
    });
});

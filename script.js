// Config & State
const DEFAULT_MODES = {
    focus: 25,
    short: 5,
    long: 15
};

const CATEGORY_META = {
    focus: { label: 'Focus', subtitle: 'Deep work, structured breaks & task queue' },
    health: { label: 'Health', subtitle: 'Guided breathing, grounding & micro-recovery' },
    sport: { label: 'Sport', subtitle: 'Interval training & elapsed stopwatch' },
    kitchen: { label: 'Kitchen', subtitle: 'Multi-dish timers & grill presets' },
    utility: { label: 'Utility', subtitle: 'General countdown & target deadlines' },
    family: { label: 'Family', subtitle: 'Turn sharing & overtime tracking' }
};

const MODE_TO_CATEGORY = {
    focus: 'focus', flowtime: 'focus', short: 'focus', long: 'focus',
    breath: 'health', grounding: 'health', microbreak: 'health',
    interval: 'sport', stopwatch: 'sport',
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
    stopwatch: 'Stopwatch',
    multi: 'Kitchen',
    grill: 'Grill Master',
    cooking: 'Cook Timer',
    countdown: 'Timer',
    deadline: 'Deadline',
    turns: 'Sharing Turns'
};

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
    sport: { lastMode: 'interval', timeLeft: 40, currentSessionDuration: 40, currentCycle: 1, isIntervalRest: false, sessionStartedAt: null },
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
        intervalWorkTime: seeded.intervalWorkTime || intervalWorkTime,
        intervalRestTime: seeded.intervalRestTime || intervalRestTime,
        totalIntervalCycles: seeded.totalIntervalCycles || totalIntervalCycles,
        currentCycle: seeded.currentCycle || 1,
        isIntervalRest: Boolean(seeded.isIntervalRest),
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

function getAllTimers() {
    return Object.keys(categoryTimers).flatMap(category => categoryTimers[category] || []);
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
        getAllTimers()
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
    if (mode === 'interval') return state.intervalWorkTime || intervalWorkTime;
    if (mode === 'countdown') return (state.countdownPresetMins || countdownPresetMins) * 60;
    if (mode === 'cooking') return (state.cookingDurationMins || cookingDurationMins) * 60;
    if (mode === 'turns') return (state.turnDuration || turnDuration) * 60;
    return 0;
}

function isTimerSelected(timer) {
    return Boolean(timer && timer.category === currentCategory && timer.id === activeTimerIds[currentCategory]);
}

function getAllRunningTimers() {
    return getAllTimers().filter(timer => Boolean(timer.run));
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
    if (mode === 'interval' && state.isIntervalRest) return `${timer.name} · Rest`;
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

// Sport Interval State
let intervalWorkTime = 40;
let intervalRestTime = 20;
let totalIntervalCycles = 8;
let currentCycle = 1;
let isIntervalRest = false;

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
const intervalOptions = document.getElementById('interval-options');
const intervalWorkInput = document.getElementById('interval-work');
const intervalRestInput = document.getElementById('interval-rest');
const intervalCyclesInput = document.getElementById('interval-cycles');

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
    if (mode === 'interval') return intervalWorkTime;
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
        state.isIntervalRest = isIntervalRest;
    } else if (currentCategory === 'utility') {
        state.countdownPresetMins = countdownPresetMins;
    } else if (currentCategory === 'family') {
        state.isOvertime = isOvertime;
    }

    // Per-timer settings that used to be category-level globals.
    state.intervalWorkTime = intervalWorkTime;
    state.intervalRestTime = intervalRestTime;
    state.totalIntervalCycles = totalIntervalCycles;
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
        isIntervalRest = state.isIntervalRest ?? false;
    } else if (category === 'utility') {
        countdownPresetMins = state.countdownPresetMins ?? 10;
    } else if (category === 'family') {
        isOvertime = state.isOvertime ?? false;
    }

    // Per-timer settings that used to be category-level globals.
    intervalWorkTime = state.intervalWorkTime ?? intervalWorkTime;
    intervalRestTime = state.intervalRestTime ?? intervalRestTime;
    totalIntervalCycles = state.totalIntervalCycles ?? totalIntervalCycles;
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
    if (mode === 'interval') {
        return state && state.isIntervalRest ? 'Interval Rest' : 'Interval Work';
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

function buildActiveTimersModel(now = Date.now()) {
    if (currentMode !== 'multi' && currentMode !== 'grill') {
        snapshotCurrentCategoryState();
    }

    const active = [];

    getAllTimers().forEach(timer => {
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
    const statusLabel = timer.status === 'running' ? 'Running' : 'Paused';
    const toggleLabel = timer.status === 'running' ? 'Pause' : 'Resume';
    const canAdjust = timer.source !== 'main' || MAIN_TIMER_ADJUSTABLE_MODES.has(timer.mode);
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

    const stopLabel = timer.source === 'main' ? 'Stop' : 'Remove';
    const showProgress = timer.mode !== 'deadline' && (!timer.isCountUp || timer.isOvertime);

    return `
        <article class="active-timer-card ${timer.status}" data-timer-key="${escapeHtml(timer.key)}" data-category="${escapeHtml(timer.category)}" data-source="${escapeHtml(timer.source)}" aria-label="${escapeHtml(`${timer.name}, ${statusLabel}, ${timeText} remaining`)}">
            <div class="active-timer-card-top">
                <div class="active-timer-identity">
                    <span class="active-timer-category">${escapeHtml(timer.categoryLabel)}</span>
                    ${showModeLabel ? `<span class="active-timer-mode">${escapeHtml(timer.modeLabel)}</span>` : ''}
                </div>
                <span class="active-timer-status ${timer.status}">
                    <span class="status-dot" aria-hidden="true"></span>
                    ${statusLabel}
                </span>
            </div>
            <h3 class="active-timer-name">${escapeHtml(timer.name)}</h3>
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
                        <button class="btn-chip subtle timer-more-action" data-timer-action="reset" data-timer-key="${escapeHtml(timer.key)}" type="button">Reset</button>
                        <button class="btn-chip subtle timer-more-action danger" data-timer-action="stop" data-timer-key="${escapeHtml(timer.key)}" type="button">${stopLabel}</button>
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
        model.active.map(timer => `${timer.key}:${timer.status}:${timer.mode}`).join('|'),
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
    if (timer.source === 'main') {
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

    // Seed one timer per category only after user settings are loaded, then restore saved timers.
    initializeCategoryTimers();
    restoreTimerSessionState();
    const savedCategory = localStorage.getItem('pomodoroActiveCategory');
    const initialCategory = CATEGORY_META[savedCategory] ? savedCategory : 'focus';

    switchCategory(initialCategory, { restore: true });

    // Resume the ticker when any timer survived reload, even if the selected category timer is idle.
    if (anyMainTimerRunning()) {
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
    }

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

    // Sport Interval Listeners
    [intervalWorkInput, intervalRestInput, intervalCyclesInput].forEach(input => {
        if (input) input.addEventListener('input', () => {
            intervalWorkTime = parseInt(intervalWorkInput.value) || 40;
            intervalRestTime = parseInt(intervalRestInput.value) || 20;
            totalIntervalCycles = parseInt(intervalCyclesInput.value) || 8;
            if (currentMode === 'interval' && !isRunning) {
                timeLeft = intervalWorkTime;
                currentSessionDuration = intervalWorkTime;
                updateDisplay();
            }
        });
    });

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
    if (currentMode === 'interval') {
        const phase = isIntervalRest ? 'Rest' : 'Work';
        return `Round ${currentCycle} of ${totalIntervalCycles} · ${phase}`;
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

    const supportsSkip = ['focus', 'short', 'long', 'interval'].includes(currentMode);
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

function playFeedback(kind) {
    if (!audioPrefs || !audioPrefs.enabled || !soundEnabled) return false;
    if (kind === 'start' && !audioPrefs.startSound) return false;
    if (kind === 'pause' && !audioPrefs.pauseSound) return false;
    if (kind === 'completion' && !audioPrefs.completionSound) return false;

    // Completion reuses the existing alarm asset; start/pause use a tiny generated cue.
    if (kind === 'completion' && alarmSound) {
        alarmSound.volume = Math.max(0, Math.min(1, audioPrefs.volume));
        alarmSound.currentTime = 0;
        alarmSound.play().catch(() => {});
        return true;
    }

    const context = getAudioContext();
    if (!context) return false;
    if (context.state === 'suspended') context.resume().catch(() => {});

    try {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = kind === 'pause' ? 392 : 523;
        const volume = Math.max(0, Math.min(1, audioPrefs.volume)) * 0.12;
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

    if (currentMode === 'interval') {
        timeLeft = 0;
        handleIntervalTick(Date.now());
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

    // Update Session Counter
    if (currentMode === 'focus') {
        sessionCounter.textContent = `#${focusCount + 1}`;
        sessionCounter.classList.remove('hidden');
    } else if (currentMode === 'short' || currentMode === 'long') {
        sessionCounter.textContent = `Set Progress: ${focusCount}/${longBreakInterval}`;
        sessionCounter.classList.remove('hidden');
    } else if (currentMode === 'interval') {
        sessionCounter.textContent = `Cycle ${currentCycle}/${totalIntervalCycles} - ${isIntervalRest ? 'REST' : 'WORK'}`;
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

function handleIntervalTick(now = Date.now()) {
    const sportState = categoryStates.sport;
    const remaining = isViewingActiveRun() ? timeLeft : sportState.timeLeft;

    if (remaining <= 0) {
        if (!sportState.isIntervalRest) {
            sportState.isIntervalRest = true;
            sportState.timeLeft = intervalRestTime;
            sportState.currentSessionDuration = intervalRestTime;
            if (activeRun) activeRun.expectedEndTime = now + (intervalRestTime * 1000);

            if (isViewingActiveRun()) {
                isIntervalRest = true;
                timeLeft = intervalRestTime;
                currentSessionDuration = intervalRestTime;
                expectedEndTime = activeRun.expectedEndTime;
            }
            playFeedback('completion');
        } else {
            sportState.isIntervalRest = false;
            sportState.currentCycle = (sportState.currentCycle || 1) + 1;

            if (sportState.currentCycle > totalIntervalCycles) {
                sportState.currentCycle = 1;
                sportState.timeLeft = intervalWorkTime;
                sportState.currentSessionDuration = intervalWorkTime;
                clearActiveRun();
                if (currentCategory === 'sport' && currentMode === 'interval') {
                    isRunning = false;
                    isIntervalRest = false;
                    currentCycle = 1;
                    timeLeft = intervalWorkTime;
                    currentSessionDuration = intervalWorkTime;
                    startBtn.textContent = 'Start';
                    updateDisplay();
                }
                playFeedback('completion');
                showNotification('Interval workout complete!');
                updateActiveTimerBanner();
                return true;
            }

            sportState.timeLeft = intervalWorkTime;
            sportState.currentSessionDuration = intervalWorkTime;
            if (activeRun) activeRun.expectedEndTime = now + (intervalWorkTime * 1000);

            if (isViewingActiveRun()) {
                isIntervalRest = false;
                currentCycle = sportState.currentCycle;
                timeLeft = intervalWorkTime;
                currentSessionDuration = intervalWorkTime;
                expectedEndTime = activeRun.expectedEndTime;
            }
            playFeedback('completion');
        }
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
            'totalIntervalCycles', 'countdownPresetMins', 'cookingDurationMins',
            'turnDuration', 'taskTitle'
        ].forEach(key => {
            if (selected.state[key] !== undefined) state[key] = selected.state[key];
        });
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
    state.currentCycle = 1;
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
    } else if (mode === 'interval') {
        document.body.classList.add('interval-mode');
        intervalOptions.classList.remove('hidden');
        titleDisplay.textContent = 'Intervals';
        intervalWorkTime = parseInt(intervalWorkInput?.value) || 40;
        intervalRestTime = parseInt(intervalRestInput?.value) || 20;
        totalIntervalCycles = parseInt(intervalCyclesInput?.value) || 8;
        if (!preserveState && !runningHere) {
            currentCycle = 1;
            isIntervalRest = false;
            timeLeft = intervalWorkTime;
            currentSessionDuration = intervalWorkTime;
        }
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
        li.className = 'history-item';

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

        li.innerHTML = `
            <div class="history-info">
                <span class="history-task" contenteditable="true" data-id="${item.id}" data-type="task">${escapeHtml(item.task)}</span>
                <span class="history-time" contenteditable="true" data-id="${item.id}" data-type="date">${escapeHtml(dateStr)}</span>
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
    if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
    }
}

function showNotification(customMsg = null) {
    if ('Notification' in window && Notification.permission === 'granted') {
        const msg = customMsg || (activeRun?.mode === 'focus' || currentMode === 'focus'
            ? 'Focus complete! Take a break.'
            : 'Timer complete!');
        new Notification('Timer Finished', {
            body: msg,
            icon: 'icon-192.png'
        });
    }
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

function buildRunForTimer(timer, now = Date.now()) {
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

    const run = buildRunForTimer(timer);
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

    if (!anyMainTimerRunning() && timerId) {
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

    if (mode === 'interval') {
        let guard = 0;
        while (timer.run && guard++ < 30) {
            const remaining = syncTimerClock(timer, now);
            if (remaining > 0) break;

            if (!state.isIntervalRest) {
                state.isIntervalRest = true;
                state.timeLeft = state.intervalRestTime || intervalRestTime;
                state.currentSessionDuration = state.timeLeft;
                timer.run.expectedEndTime = now + (state.timeLeft * 1000);
                playFeedback('completion');
            } else {
                state.isIntervalRest = false;
                state.currentCycle = (state.currentCycle || 1) + 1;
                const cycles = state.totalIntervalCycles || totalIntervalCycles;
                if (state.currentCycle > cycles) {
                    completeBackgroundTimer(timer, now);
                    break;
                }
                state.timeLeft = state.intervalWorkTime || intervalWorkTime;
                state.currentSessionDuration = state.timeLeft;
                timer.run.expectedEndTime = now + (state.timeLeft * 1000);
                playFeedback('completion');
            }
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

function completeBackgroundTimer(timer, now = Date.now()) {
    if (!timer || !timer.run) return;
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
    } else if (mode === 'interval') {
        state.currentCycle = 1;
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

        if (!activeRun) {
            updateCategoryTimerTabTimes();
            updateActiveTimerBanner();
            if (!anyMainTimerRunning() && timerId) {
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
        if (run.mode === 'interval') {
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
    } else if (currentMode === 'interval') {
        currentSessionDuration = intervalWorkTime;
        currentCycle = 1;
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

    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Task Completed!', {
            body: `You finished "${completed.text}". Great job!`,
            icon: 'icon-192.png'
        });
    }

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
    if (soundEnabled && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('Kitchen Timer', { body: `${name} is done!` });
    }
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
    if (soundEnabled && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('Grill Master', { body: `${name} is ready! 🍽️` });
    }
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

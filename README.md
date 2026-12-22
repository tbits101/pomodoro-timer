# Modern Multi-Purpose Timer

A beautiful, glassmorphism-styled timer application built with vanilla HTML, CSS, and JavaScript. Originally a Pomodoro timer, now evolved into a versatile timing tool for productivity, health, sports, and kitchen tasks.

![License](https://img.shields.io/badge/license-MIT-blue.svg)

## Features (Current)

### 🎯 Focus & Productivity
- **Pomodoro Timer**: Standard 25-minute focus sessions with customizable breaks.
- **Multiple Timers per Category (v1.20.0)**: Every category holds up to six independent timers, each with its own name, mode, progress and controls. Add one with the + Timer button above the timer stage, switch between them with the timer tabs, double-click a tab to rename it, and remove it from the tab. Timers keep running across category switches, page reloads and background tabs.
- **Flowtime Mode**: Work until your focus dips naturally; take proportional breaks.
- **Customizable Modes**: Switch between Focus, Short Break (5m), and Long Break (15m).
- **Session Flow**: Automatic transitions between Work, Short Break, and Long Break with **Granular Auto-Start Options** (v1.12+).
- **Goal Tracking**: Set daily and weekly focus goals with visual progress bars (v1.8+).

### 🔁 Reusable Routines
- **Routine Library (v1.21.0)**: Create, edit, favourite, search, filter, duplicate and delete reusable routines from the Routines destination in the sidebar and mobile actions. Five built-in examples are included: Morning Reset, Deep Work Session, Quick Workout, Cooking Dinner and Evening Wind Down.
- **Extensible Step Model (v1.21.0)**: Build routines from Countdown, Stopwatch, Manual, Breathing, Grounding, Micro-Break, Interval, Cooking, Sharing Turns, Focus, Short Break and Long Break steps. Each step stores an ID, name, description, category, type, duration, preparation and completion instructions, sound and notification preferences, transition behaviour, skippable and repeatable flags plus an extensible config object.
- **Guided Execution (v1.21.0)**: The execution panel shows the routine name, current step, step count, category and type, live timer, step and overall progress, next step, estimated remaining time and elapsed time. Controls cover start, pause and resume, skip, previous step, restart, confirmed stop, manual step completion, stopwatch finish and confirmation gates between steps.
- **Timer Engine Isolation (v1.21.0)**: Routine steps reuse the shared timestamp timer engine through a transient routine timer that stays out of category timer tabs and independent timer session storage. Independent timers keep running untouched. Active Timers shows exactly one card for the active routine step with routine association, Pause or Resume or Continue, Open execution and Stop Routine.
- **Persistence and Recovery (v1.21.0)**: Routines, settings and the active execution are stored separately. Starting a routine snapshots the routine so later edits or deletion never corrupt the running execution. Reloads restore paused steps exactly and recover expired steps using auto advance or confirm transitions.
- **Routine History (v1.21.0)**: Every routine execution records one structured history entry with status, total duration and per step results plus one recent completion entry. Step details stay in history after the source routine is edited or deleted, and execution IDs prevent duplicates.

### 🧘 Health & Wellness
- **Breathing Exercises**: Guided breathing sessions with dual-ring visualization and phase countdown (v1.13+).
  - **Micro-Reset** (1 min): 2-1-4 breathing.
  - **Standard Prep** (3 mins): 5-5 breathing.
  - **Deep Transition** (5 mins): 6-4-6 breathing.
  - **Box Breathing**: 4-4-4-4 pattern for focus (v1.17+).
  - **Relax (4-7-8)**: Anxiety reduction pattern (v1.17+).
  - **Custom Pattern**: Fully configurable Inhale, Hold, Exhale, Hold Empty phases (v1.17+).
- **Grounding (5-4-3-2-1)**: 5-minute guided sensory grounding exercise (v1.15+).
- **Micro-Break**: Quick 1-minute rest timer (v1.15+).

### 🏃 Sport & Fitness
- **Interval Training & HIIT Presets (v1.22.0)**: Customizable work/rest cycles with quick-load preset categories inspired by Simple HIIT Timer:
  - **Interval Presets**: `30/30 ×10`, `40/20 ×8`, `15/45 ×10` (Sprints), `60/30 ×10`, `1m/1m ×10`, and `1m/2m ×8` (Running).
  - **Workout Presets**: `45/15 ×10`, `30/30 ×12`, and `50/10 ×10`.
  - **Tabata Presets**: Classic Tabata (`20/10 ×8`, 4m), Double Tabata (`20/10 ×16`, 8m), and Triple Tabata (`20/10 ×24`, 12m).
  - **Full Body Named Workouts**: Four ready-to-run workouts with named exercises per cycle — **5 Min Full Body** (`7 × 30/15`), **7 Min Full Body** (`8 × 35/20`), **10 Min Full Body** (`2 sets × 5 × 40/20 + 40s pause`), and **15 Min Full Body** (`3 sets × 5 × 40/15 + 60s pause`).
  - **Optional Named Work Sessions**: Add, edit, remove, or clear exercise names (e.g., Push-ups, Squats) for each work cycle. Active exercise names appear on the timer stage during Work, with next-exercise previews during Rest and Set Pause.
- **Sets Timer (Multi-Set Circuits with Pause Between Sets, v1.22.0)**: Dedicated **Sets** mode for running repeated blocks of work/rest cycles separated by a configurable recovery pause (e.g., 5× work/rest, then 60s pause, then next set of 5× work/rest). Includes quick set presets, exact total-duration summaries, and timeline markers for each set and pause. Sets and Pause between sets are also editable inside Interval mode.
- **Stopwatch**: Count-up timer for open-ended activities (v1.15+).

### 🍳 Kitchen & Cooking
- **Grill Master**: Multi-timer grill dashboard with 12 food presets, custom timers, and inline duration editing (v1.19.2).
- **Multi-Timer Dashboard**: Run multiple independent timers simultaneously for complex cooking tasks (v1.15+).
- **Fix (v1.15.4)**: Resolved an issue where the dashboard was hidden by the main timer.

### ⏱️ Utility Timers
- **Countdown Timer**: General-purpose countdown with reusable presets (`1m`, `5m`, `10m`, `15m`, `30m`) and click-to-edit custom durations.
- **Deadline Timer**: Track time remaining until a specific date and time.
- **Sharing Turns (Family Timer)**: Manage turn-based sharing with comprehensive controls (v1.16+, enhanced v1.19+):
  - **Visual Improvements**: Replaced bulky circular progress with sleek linear progress bar
  - **Flexible Time Control**: Add or subtract time with quick buttons (+/-1m, +/-2m, +/-5m)
  - **Smart Overtime**: Negative countdown when time expires (e.g., `-01:30`)
  - **Intelligent Extensions**: Adding time during overtime automatically exits back to normal countdown
  - **Clean Interface**: Task queue hidden, responsive button layout prevents overflow
  - **Organized Settings**: Improved grid layout for auto-advance and auto-start toggles
  - **Refined UI (v1.18)**: Improved progress bar visibility and optimized vertical spacing for better mobile experience.
  - **Compact Settings (v1.19)**: Optimized settings layout with single-row controls and condensed input fields.
  - **UI Fixes (v1.19)**: Resolved text overlap issues in Turns mode and repositioned the main settings button for better accessibility.

- **Mobile Optimization (v1.19)**: 
  - Reduced main timer size on small screens (Phone) to maximize vertical space.
  - Improved spacing and padding across all modes.
  - Smart hiding of redundant elements (e.g., main timer ring in Kitchen Dashboard).

- **Deadline Timer (Enhanced v1.18)**:
  - **Persistent Deadlines**: Deadlines now survive page reloads and browser restarts.
  - **Smart Refresh**: Timer updates once per minute when far from deadline (>100m) to save resources, switching to second-by-second updates as the deadline approaches.
  - **Cleaner Interface**: Removed distractions (circular ring) for a focused countdown view.
  - **Clear Progress-Free Display (v1.19.7)**: Deadline mode now explicitly hides every progress visualisation, since an absolute deadline has no meaningful progress denominator. The deadline readout and finish time stay centered and readable on every visualisation style and screen size.


### 📊 Tracking & History
- **History Log**: Tracks completed sessions with **Inline Editing** for titles, durations, and dates.
- **Pause & Resume Tracking**: Automatically tracks interruptions and total paused time (v1.13+).
- **Daily & Weekly Summaries**: Ultra-robust date tracking with Monday-start weeks.

### 🎨 Design & UX
- **Global Active Timers Dashboard (v1.19.5)**: New sidebar and mobile destination that aggregates every running and paused timer across all categories in one place, including the active step of a running routine. Cards show live remaining time, progress, status, optional start and finish times, and quick controls for pause, resume, reset, stop, add or subtract time, plus Open to jump straight back to the timer in its category. Includes running, paused and completed counts, a recently completed section, smart sorting (running first, closest to completion near the top), and a responsive layout with secondary actions tucked into an accessible menu on mobile.
- **Accurate Pause Sync (v1.19.5)**: Pausing a Kitchen multi-timer or grill timer now stores the live remaining time immediately, so progress stays correct even when a timer is paused between loop ticks.
- **Help & Guide (v1.19.6)**: A dedicated Guide tab in Settings explains every category, its modes, the Active Timers dashboard, timestamp-based accuracy and quick tips. Open it from the sidebar Help button or the "How timers work" link on the dashboard.
- **Independent Timers (v1.20.0)**: Main timers no longer pause each other. Starting a timer in another category, or another timer in the same category, leaves every other timer running. The running timer banner names the closest background timer and reports how many other timers are running, while Active Timers aggregates all of them.
- **Reusable Routines in Active Timers (v1.21.0)**: A running routine surfaces one routine card for its active step with the routine name, step count, timer, progress and actions to pause, resume, continue, open execution or stop the routine. Independent timers are never paused or replaced by routine execution.
- **Contextual Activity Layout (v1.19.3+)**: Dedicated activity navigation (desktop sidebar & compact mobile/tablet top bar) that adapts the workspace per category (Focus, Health, Sport, Kitchen, Utility, Family) while moving History and Settings to secondary navigation.
- **Non-Destructive Category Switching (v1.19.3+)**: Running timers keep ticking in the background when browsing other categories, surfaced via a live status banner with one-click Return/Pause, plus full state & category persistence across refreshes.
- **Glassmorphism Design**: Modern UI with calm gradient backgrounds and accessible theme contrast.
- **Category-Based Theming**: Color schemes adapt smoothly to the active category.
- **Immediate Theme Switching**: Light/Dark/System/Vibrant themes with instant feedback (v1.10+).
- **Responsive**: Optimized for desktop, tablet, and mobile viewports with zero horizontal overflow. Centered radial segments and pie visualisations on narrow and landscape mobile screens (v1.22.1).
- **Direct Timer Edit**: Click the timer text in countdown modes to type a custom time.

### 🔧 Task Management
- **Task Queue**: Add multiple tasks to an "Up Next" list with drag & drop reordering.
- **Inline Editing**: Click any task to edit its text.
- **Auto-Advance**: Automatically switch to the next task upon completion.

### 🔔 Notifications, Wake Lock & PWA (v1.23.0)
- **Browser & Service Worker Notifications**: Prefers `ServiceWorkerRegistration.showNotification` on mobile and installed PWAs (with vibration, tags, and `notificationclick` window focusing) so alerts arrive when you switch tabs or lock your phone. Kitchen Multi-Timer and Grill Master notifications fire even when master sound is muted. Includes permission status, **Enable Notifications**, and **Test Notification** controls in Settings → Audio & Goals.
- **Offline & Background Audio Resilience**: Unlocks audio on first user gesture and includes a built-in 3-note Web Audio API chime fallback whenever the external alarm MP3 is unavailable or blocked offline. Includes a **Test Sound** button in Settings → Audio & Goals.
- **Screen Wake Lock**: Keeps the screen awake during workouts, cooking, or any running timer (configurable scope: **Any running timer** or **Sport & Kitchen only** in Settings → Audio & Goals). Automatically releases when idle/paused and re-acquires when returning to the app, with live status pills in Settings and the workspace header.
- **Installable Offline-Capable PWA**: Genuine exact-size PNG icons (`64×64` favicon, `192×192`, `512×512` with `any` and `maskable` manifest entries), complete manifest metadata (`id`, `scope`, `categories`, `standalone`), hardened Service Worker precaching all core local assets independently of external CDNs, offline navigation fallback to cached `index.html`, first-install claim guard (no spurious reload), `beforeinstallprompt` **Install App** button, and live `Offline` / `Offline ready` status indicators.
- **Background Tab & Phone Unlock Catch-Up**: Immediately reconciles main, interval/sets, Kitchen multi-timer, and Grill Master timers on `visibilitychange` and `focus` so missed completions alert promptly after deep sleep or tab throttling.
### 🛡️ Reliability & Precision
- **High-Precision Timers**: Transitioned to timestamp-based (`Date.now()`) logic (v1.17+).
  - Timers remain 100% accurate even in background tabs or when the phone screen is off.
  - Eliminated "drift" caused by browser throttling of background intervals.
- **Local Persistence (v1.21.0)**: Routines use `pomodoroRoutines`, routine settings use `pomodoroRoutineSettings` and the active execution uses `pomodoroActiveRoutine`. Built-in examples seed only when routine storage is first created, so deleted examples stay deleted. Routine history entries are stored in `pomodoroHistory` with per step details.

1. **Local Server (Recommended)**:
   Browser notifications often require the site to be served over HTTP/HTTPS, not `file://`.
   ```bash
   python3 -m http.server 8080
   # Open http://localhost:8080 in your browser
   ```

2. **Using [Just](https://github.com/casey/just) (Recommended)**:
   If you have `just` installed, you can use these shortcuts:
   - `just serve`: Start the local server.
   - `just status`: Check git status.
   - `just version`: Show current app version.
   - `just bump`: Increment patch version and update build time.
   - `just commit "Your message"`: Stage and commit changes.
   - `just push`: Push changes to the main branch.
   - `just tag "Release message"`: Create and push annotated git tag with current version.
   - `just push-tags`: Push all tags to remote.
   - `just deploy`: Deploy to GitHub Pages (merges main to gh-pages).
   - `just release "message"`: Full release workflow (bump, commit, push, tag, deploy).
   - `just`: List all available commands.
    
    **Restoration/Restarting**:

   If you need to restart the server (e.g., after closing the terminal), simply run the command above again. To stop a running server, press `Ctrl+C` in the terminal.

### 🌐 [How to Publish/Deploy for Free](DEPLOYMENT.md)
Check out our **[Deployment Guide](DEPLOYMENT.md)** for easy instructions on how to host this on GitHub Pages, Netlify, or Vercel for free.

3. **Direct Open**:
   You can simply open `index.html` in your browser, though notifications might be blocked.

## FAQ & Troubleshooting

**Can Focus and Sport run at the same time?**
Yes. Every category supports up to six independent timers, and different categories can all run timers at the same time. Starting or resuming a timer never pauses another one. Use the timer tabs above the timer stage to switch between timers in the same category, then open Active Timers to see everything that is running or paused. Kitchen multi-timers and grill timers remain independent as well.

**Can I run a routine while other timers are running?**
Yes. A routine runs on its own transient timer and appears as one routine card in Active Timers for its active step. Independent timers and category tabs are left alone. Starting another routine stops the previous one after confirmation, and each routine step exposes its own category and type in the execution panel and Active Timers.

**How do I make sure I have the latest version?**
I've added a version log to the console. 
1. Open Developer Tools (F12 or Right Click -> Inspect).
2. Go to the "Console" tab.
3. Look for the message: `Pomodoro Timer v1.23.0 (Build ...) - Loaded`.

**How do I clear the cache for localhost?**
Browsers sometimes hold onto old files. To force a refresh:
- **Windows/Linux**: Press `Ctrl + Shift + R` or `Ctrl + F5`.
- **Mac**: Press `Cmd + Shift + R`.
- **Chrome DevTools**: With DevTools open, right-click the Refresh button and select "Empty Cache and Hard Reload".

## Roadmap (Future Improvements)

We have a comprehensive plan to evolve this tool into a productivity powerhouse.

### 🔵 Core Features (The Basics)
- **1. Pomodoro Timer**
    - [x] Default 25-minute work session
    - [x] 5-minute short break
    - [x] 15–30 minute long break
    - [x] Start / Pause / Reset controls
- **2. Session Flow**
    - [x] Automatic transition (Work → Break → Work)
    - [x] Long Break Interval (configurable)
    - [x] **Granular Auto-Start**: Independent toggles for next work sessions and breaks (v1.12+).
    - [ ] Manual skip option
- **3. Notifications & Alerts**
    - [x] Sound when session ends
    - [x] Browser notification visual alert
    - [x] Service Worker notifications for background tabs and locked phones (v1.23.0)
    - [x] Offline Web Audio chime fallback when external alarm audio is blocked (v1.23.0)
    - [x] Screen Wake Lock to keep the display on while a timer runs (v1.23.0)
- **4. Session Counter**
    - [x] Track completed Pomodoro cycles (e.g., "Pomodoro #1, #2") in real-time above the timer (v1.11+).
- **5. Minimal UI**
    - [x] Timer countdown
    - [x] Current mode display
    - [x] Clear call-to-action buttons
    - [x] **Direct Timer Edit**: Click the timer text to type a custom time.
    - [x] **Settings Reorganization**: Logical groupings and scrollable container.
    - [x] **Early Task Completion**: Records actual elapsed time in history.
    - [x] **Active Task Editing**: Edit the current task text in-place.
    - [x] **Appearance**: Toggle between Light/Dark/System themes with **Immediate Feedback** (instantly updates colors on selection).
    - [x] **Mobile Optimization**: Shortened "Short" and "Long" break labels and improved `mode-switcher` wrapping for narrow screens.
    - [x] **Accessibility & Contrast**: Refined select inputs and primary buttons in settings for better readability and a more premium feel.
    - [ ] **Dynamic Backgrounds**: Gorgeous photo slideshows or ambient videos.
- **6. Settings (Basic)**
    - [x] Adjust work and break durations
    - [x] Enable/disable sounds toggle
    - [ ] **Focus Sounds**: Background ambient noise (Rain, Fireplace, City) - Default: OFF.
    - [ ] **Animated Companions**: Interactive characters (e.g. Focus Cat) that work with you.

### 🟢 Intermediate Features (Quality of Life)
- **7. Task List & Queue**
    - [x] **Task Queue**: Add multiple tasks to an "Up Next" list.
    - [x] **Auto-Advance**: Automatically switch to the next task upon completion.
    - [x] **Drag & Drop**: Reorder tasks easily.
    - [x] **Inline Editing**: Click any task to edit its text.
    - [x] **Promotion**: Instantly make any queued task the current active one.
    - [ ] **Subtasks**: Break down larger tasks into smaller checkpoints.
- **8. Auto-Start Options**
    - [x] Auto-start next work session (v1.12+)
    - [x] Auto-start breaks (v1.12+)
- **9. History & Daily Stats**
    - [x] History log of sessions
    - [x] **Delete Items**: Remove specific sessions from history.
    - [x] **Inline Editing**: Modify entry titles and durations directly in the log.
    - [ ] **Custom Labels**: Tag sessions with categories or custom notes.
    - [x] **Total focused time calculation** (Daily & Weekly summaries)
    - [x] Daily/Weekly goal tracking
    - [ ] **Advanced Reports**: Monthly and Yearly time distribution analytics.
- **10. Pause & Resume Tracking**
    - [x] Track interruptions and paused time (v1.13+)
- **11. Cross-Platform Sync**
    - [ ] Cloud backup of settings and history

### 🟣 Advanced Features (Power User)
- **12. Advanced Analytics**
    - [ ] Focus trends over time
    - [ ] Productivity by time of day
- **13. Custom Workflows**
    - [x] Custom sequences (e.g., 50/10)
    - [x] Presets (Coding, Study, Pomodoro)
- **14. Special Modes**
    - [x] **Flowtime**: Work until your focus dips naturally; take proportional breaks.
    - **Breath Time**: Guided sessions for focus preparation:
        - **Dual-Ring Visualization**: Outer ring for session progress, inner ring for phase rhythm.
        - **Phase Countdown**: Real-time seconds display for inhale/hold/exhale.
        - **Visual Duration Clues**: Session buttons now display timing patterns (e.g., "2-1-4") upfront to eliminate surprises (v1.13+).
        - **Micro-Reset** (1 min): 2-1-4 breathing.
        - **Standard Prep** (3 mins): 6-10 deep slow breaths/min.
        - **Deep Transition** (5 mins): Full mental clearance.
        - **Mobile Optimized**: Refined layout for Android and small viewports.
    - [x] **Grounding (5-4-3-2-1)**: 5-minute guided sensory grounding exercise (v1.15+).
    - [x] **Micro-Break**: Quick 1-minute rest timer (v1.15+).
    - [x] **Interval Training**: Customizable work/rest cycles for fitness (v1.15+).
    - [x] **Stopwatch**: Count-up timer for open-ended activities (v1.15+).
    - [x] **Grill Master**: Multi-timer grill dashboard with food presets and custom timers (v1.19.2).
    - [x] **Multi-Timer Dashboard**: Run multiple independent timers simultaneously. Now supports **Inline Editing** (click time to change) and distinct visual styles (v1.16+).
    - [x] **Multiple Timers per Category**: Keep up to six named timers in each category and aggregate them in Active Timers (v1.20+).
    - [x] **Reusable Routines**: Save, edit and launch reusable multisection routines with guided steps and structured history (v1.21+).
    - [x] **Deadline Timer**: Track time remaining until a specific deadline.
    - [x] **Sharing Turns (Children)**: Turn-based timer for items, featuring name display, overtime counting, and configurable auto-transition (v1.16+).
- **15. Distraction Management**
    - [ ] Website blocking integration
    - [ ] "Do Not Disturb" integration
- **15. Smart Recommendations**
    - [ ] Adaptive lengths based on performance
- **16. Gamification**
    - [ ] **Virtual Growth**: A plant or character that grows with your focus sessions and withers if you reset too often.
    - [ ] **XP, Levels, Badges**: Level up your productivity profile.
    - [ ] **Streaks**: Maintain daily consistency.
- **17. Collaboration**
    - [ ] **Virtual Body Doubling**: Join "silent focus rooms" (simulated or real-time) to work alongside others.
    - [ ] **Virtual co-working rooms**
- **18. Integrations**
    - [ ] **Calendar & Task Manager sync**: Integration with Google Calendar, Trello, and Asana.
- **19. Offline & Reliability**
    - [x] Full offline mode support
    - [x] Installable PWA with exact-size icons and Install App prompt (v1.23.0)
    - [x] Reliable offline navigation fallback and core asset precaching (v1.23.0)
    - [ ] Battery-efficient background workers
- **20. Reliability**
    - [x] **High-Precision Timers**: Timestamp-based logic for zero-drift in background (v1.17+).
- **21. Accessibility**
    - [ ] Screen reader support
    - [ ] Color-blind themes

## Project Structure
- `index.html`: Main structure.
- `style.css`: All styles and animations.
- `script.js`: Timer logic and notification handling.
- `favicon.png`: Browser tab icon (combined tomato-clock design).

## Project Standards & Automation
This repository uses `just` to enforce standards.
- **Mandatory Documentation**: `just commit` and `just release` will fail if `README.md` hasn't been updated.
- **Version Tracking**: `just bump` maintains the `version.js` file and build timestamps.
- **AI-Agent Ready**: Follows rules defined in the `.agent/rules` directory.

### 🧪 Automated Testing (v1.18+)
- **Comprehensive Test Suite**: 85 Playwright tests covering all core and specialty modes, contextual navigation, background timer preservation, reusable routine management and execution, timer isolation, persistence and recovery, history details, PWA installability, offline loading, browser notifications, background audio fallback, Screen Wake Lock, and desktop/tablet/mobile responsiveness.
- **Environment Stability**: Optimized for execution in high-resource environments (e.g., WSL2) with specialized stability handling for CSS transitions.
- **Regression Prevention**: Automated verification of:
    - High-precision timestamp-based timers.
    - Mode-specific UI states (Breathing phases, Interval configurations).
    - Data persistence in `localStorage`.
    - Turn management and history recording.
    - Routine library filters, editor validation, execution controls, step recovery, Active Timers integration and structured routine history.

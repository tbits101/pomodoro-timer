/**
 * Layer 2: Timer Presentation Renderers
 * Renders all 8 interchangeable visualisations from a unified TimerViewModel,
 * plus a standalone live preview renderer for the Appearance Settings panel.
 */
(function (global) {
    'use strict';

    const VISUALISATION_META = [
        { id: 'circular', label: 'Circular', desc: 'Classic progress ring around countdown' },
        { id: 'horizontal', label: 'Horizontal Bar', desc: 'Linear bar with start & end anchors' },
        { id: 'digital', label: 'Digital', desc: 'Clean minimalist typographic readout' },
        { id: 'segments', label: 'Radial Segments', desc: 'Discrete segments for rounds & intervals' },
        { id: 'analog', label: 'Analog Clock', desc: 'Clock face with moving hands & arc' },
        { id: 'vertical', label: 'Vertical Bar', desc: 'Tall column fill alongside countdown' },
        { id: 'hourglass', label: 'Hourglass', desc: 'Top-to-bottom sand flow visualisation' },
        { id: 'pie', label: 'Pie Fill', desc: 'Solid radial sector filling over time' }
    ];

    function buildPiePath(cx, cy, r, percent) {
        const clamped = Math.max(0, Math.min(100, percent));
        if (clamped <= 0) return '';
        if (clamped >= 99.99) {
            return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
        }
        const angle = (clamped / 100) * 2 * Math.PI - Math.PI / 2;
        const x = cx + r * Math.cos(angle);
        const y = cy + r * Math.sin(angle);
        const largeArc = clamped > 50 ? 1 : 0;
        return `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;
    }

    function renderSegmentsSvg(svgEl, count, percent, isRestPhase, isRunning) {
        if (!svgEl) return;
        const total = Math.max(4, Math.min(36, count || 12));
        const cx = 150;
        const cy = 150;
        const r = 132;
        const gapDeg = total > 20 ? 3 : 5;
        const segDeg = (360 / total) - gapDeg;
        const filledFloat = (Math.max(0, Math.min(100, percent)) / 100) * total;

        let html = '';
        for (let i = 0; i < total; i++) {
            const startDeg = -90 + i * (360 / total) + gapDeg / 2;
            const endDeg = startDeg + segDeg;
            const startRad = (startDeg * Math.PI) / 180;
            const endRad = (endDeg * Math.PI) / 180;

            const x1 = cx + r * Math.cos(startRad);
            const y1 = cy + r * Math.sin(startRad);
            const x2 = cx + r * Math.cos(endRad);
            const y2 = cy + r * Math.sin(endRad);
            const largeArc = segDeg > 180 ? 1 : 0;

            const isFilled = i < Math.round(filledFloat);
            const isCurrent = isRunning && i === Math.min(total - 1, Math.floor(filledFloat));
            const cls = [
                'viz-segment',
                isFilled ? 'filled' : 'empty',
                isRestPhase ? 'rest' : 'work',
                isCurrent ? 'current' : ''
            ].filter(Boolean).join(' ');

            html += `<path class="${cls}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none" stroke-width="12" stroke-linecap="round" />`;
        }
        svgEl.innerHTML = html;
    }

    function updateAnalogSvg(refs, viewModel, percent) {
        if (!refs.analogProgressArc || !refs.analogProgressHand || !refs.analogSecondHand) return;

        // Progress arc around the outer dial
        const circ = 2 * Math.PI * 124;
        refs.analogProgressArc.style.strokeDasharray = `${circ} ${circ}`;
        refs.analogProgressArc.style.strokeDashoffset = circ - (Math.max(0, Math.min(100, percent)) / 100) * circ;

        // Progress hand rotates 360 deg over the session (or 60s sweep in count-up)
        const progressAngle = (Math.max(0, Math.min(100, percent)) / 100) * 360;
        refs.analogProgressHand.style.transform = `rotate(${progressAngle.toFixed(1)}deg)`;

        // Second hand sweeps every 60s using the actual timestamp-derived seconds
        const secValue = viewModel.isCountUp
            ? (viewModel.elapsedSeconds % 60)
            : ((60 - (viewModel.remainingSeconds % 60)) % 60);
        const secondAngle = (secValue / 60) * 360;
        refs.analogSecondHand.style.transform = `rotate(${secondAngle.toFixed(1)}deg)`;
    }

    function updateHourglassSvg(refs, percentElapsed, isRunning, animationMode) {
        if (!refs.hourglassTopSand || !refs.hourglassBottomSand || !refs.hourglassStream) return;

        // Clamp between 0 and 100
        const p = Math.max(0, Math.min(100, percentElapsed)) / 100;
        const topRatio = Math.max(0, 1 - p);
        const bottomRatio = Math.max(0, p);

        // Top chamber spans y=42..142 (height=100), narrowing to neck (150,145)
        const topSurfaceY = 142 - (topRatio * 96);
        const topHalfW = 10 + (topRatio * 52);
        refs.hourglassTopSand.setAttribute(
            'points',
            topRatio <= 0.01
                ? '150,144 150,144 150,144'
                : `${150 - topHalfW},${topSurfaceY.toFixed(1)} ${150 + topHalfW},${topSurfaceY.toFixed(1)} 154,144 146,144`
        );

        // Bottom chamber spans y=156..258 (base at y=258)
        const bottomPeakY = 258 - (bottomRatio * 92);
        const bottomBaseHalfW = 62;
        const bottomMoundSideY = 258 - (bottomRatio * 68);
        refs.hourglassBottomSand.setAttribute(
            'points',
            bottomRatio <= 0.01
                ? '150,258 150,258 150,258'
                : `150,${bottomPeakY.toFixed(1)} ${150 + bottomBaseHalfW},${bottomMoundSideY.toFixed(1)} ${150 + bottomBaseHalfW},258 ${150 - bottomBaseHalfW},258 ${150 - bottomBaseHalfW},${bottomMoundSideY.toFixed(1)}`
        );

        const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const showStream = isRunning && topRatio > 0.01 && animationMode !== 'none' && !reducedMotion;
        refs.hourglassStream.style.opacity = showStream ? '1' : '0';
        refs.hourglassStream.classList.toggle('streaming', showStream);
    }

    function updatePieSvg(refs, percent) {
        if (!refs.pieSector) return;
        refs.pieSector.setAttribute('d', buildPiePath(150, 150, 132, percent));
    }

    function renderMainTimer(refs, viewModel, displayPrefs, helpers) {
        const {
            shell,
            progressRingCircle,
            progressCircumference,
            horizontalFill,
            horizontalStartLabel,
            horizontalEndLabel,
            verticalFill,
            segmentsSvg,
            analogRefs,
            hourglassRefs,
            pieRefs,
            timeInfoBar,
            srStatusEl
        } = refs;

        const {
            visualisation,
            progressDirection,
            size,
            animation,
            appearance,
            segmentCount,
            timeFormat,
            info
        } = displayPrefs;

        if (shell) {
            shell.dataset.visualisation = visualisation;
            shell.dataset.size = size || 'normal';
            shell.dataset.animation = animation || 'smooth';
            shell.dataset.appearance = appearance || 'transparent';
            shell.dataset.status = viewModel.status || 'ready';
            shell.dataset.phase = viewModel.isRestPhase ? 'rest' : 'work';
            shell.dataset.showRemaining = info && info.remaining === false ? 'false' : 'true';

            const pctText = Math.round(progressDirection === 'elapsed' ? viewModel.progressElapsed : viewModel.progressRemaining);
            shell.setAttribute('aria-label', `${viewModel.mode} timer, ${pctText}% ${progressDirection}`);
        }

        const activePercent = progressDirection === 'elapsed'
            ? viewModel.progressElapsed
            : viewModel.progressRemaining;

        // 1. Circular ring (also remains accurate in breath mode)
        if (progressRingCircle && progressCircumference) {
            const currentCirc = progressRingCircle.getTotalLength
                ? progressRingCircle.getTotalLength()
                : progressCircumference;
            const targetPct = viewModel.mode === 'turns' && viewModel.isOvertime ? 100 : activePercent;
            const offset = currentCirc - (Math.max(0, Math.min(100, targetPct)) / 100) * currentCirc;
            progressRingCircle.style.strokeDashoffset = offset;
        }

        // 2. Horizontal bar
        if (horizontalFill) {
            horizontalFill.style.width = `${Math.max(0, Math.min(100, activePercent)).toFixed(1)}%`;
        }
        if (horizontalStartLabel && horizontalEndLabel) {
            horizontalStartLabel.textContent = info?.startTime && viewModel.startedAt
                ? `Start ${helpers.formatClockTime(viewModel.startedAt, timeFormat)}`
                : (info?.startTime ? 'Start --:--' : '');
            if (info?.endTime && viewModel.expectedEndTime) {
                const prov = viewModel.isProvisionalEnd ? ' (est.)' : '';
                horizontalEndLabel.textContent = `End ${helpers.formatClockTime(viewModel.expectedEndTime, timeFormat)}${prov}`;
            } else {
                horizontalEndLabel.textContent = info?.endTime ? (viewModel.isCountUp ? 'Open-ended' : 'End --:--') : '';
            }
        }

        // 3. Vertical bar
        if (verticalFill) {
            verticalFill.style.height = `${Math.max(0, Math.min(100, activePercent)).toFixed(1)}%`;
        }

        // 4. Radial segments
        if (visualisation === 'segments' && segmentsSvg) {
            renderSegmentsSvg(
                segmentsSvg,
                segmentCount,
                activePercent,
                viewModel.isRestPhase,
                viewModel.status === 'running'
            );
        }

        // 5. Analog clock
        if (visualisation === 'analog') {
            updateAnalogSvg(analogRefs, viewModel, activePercent);
        }

        // 6. Hourglass
        if (visualisation === 'hourglass') {
            const sandElapsedPct = progressDirection === 'remaining'
                ? viewModel.progressElapsed
                : viewModel.progressRemaining;
            updateHourglassSvg(hourglassRefs, sandElapsedPct, viewModel.status === 'running', animation);
        }

        // 7. Pie fill
        if (visualisation === 'pie') {
            updatePieSvg(pieRefs, activePercent);
        }

        // Time Information Strip (independent of visualisation)
        if (timeInfoBar) {
            renderTimeInfoBar(timeInfoBar, viewModel, displayPrefs, helpers);
        }

        // Periodic non-spammy accessible label update (never announces every second!)
        if (srStatusEl && srStatusEl.dataset.lastState !== `${viewModel.mode}:${viewModel.status}`) {
            srStatusEl.dataset.lastState = `${viewModel.mode}:${viewModel.status}`;
            const stateWord = viewModel.status === 'running'
                ? 'running'
                : (viewModel.status === 'paused' ? 'paused' : (viewModel.status === 'completed' ? 'completed' : 'ready'));
            srStatusEl.textContent = `${viewModel.mode} timer ${stateWord}`;
        }
    }

    function renderTimeInfoBar(container, viewModel, displayPrefs, helpers) {
        const info = displayPrefs.info || {};
        const timeFormat = displayPrefs.timeFormat || 'auto';
        const isHorizontal = displayPrefs.visualisation === 'horizontal';
        const chips = [];

        if (info.startTime && !isHorizontal && !(viewModel.mode === 'deadline' && !viewModel.startedAt)) {
            const val = viewModel.startedAt
                ? helpers.formatClockTime(viewModel.startedAt, timeFormat)
                : '--:--';
            chips.push({ label: 'Started', value: val, id: 'info-start-time' });
        }

        if (info.endTime && !isHorizontal && !(viewModel.mode === 'stopwatch' && !viewModel.expectedEndTime)) {
            let val = '--:--';
            if (viewModel.expectedEndTime) {
                val = helpers.formatClockTime(viewModel.expectedEndTime, timeFormat);
                if (viewModel.isProvisionalEnd) val += ' (est.)';
            } else if (viewModel.isCountUp) {
                val = 'Open';
            }
            chips.push({ label: 'Finish', value: val, id: 'info-end-time' });
        }

        if (info.elapsed) {
            chips.push({
                label: 'Elapsed',
                value: helpers.formatDurationSeconds(viewModel.elapsedSeconds),
                id: 'info-elapsed-time'
            });
        }

        if (info.totalDuration && viewModel.totalSeconds > 0) {
            chips.push({
                label: 'Total',
                value: helpers.formatDurationSeconds(viewModel.totalSeconds),
                id: 'info-total-duration'
            });
        }

        if (info.routineFinish && viewModel.routineEndTime && viewModel.expectedEndTime && viewModel.routineEndTime !== viewModel.expectedEndTime) {
            let val = helpers.formatClockTime(viewModel.routineEndTime, timeFormat);
            if (viewModel.isProvisionalEnd) val += ' (est.)';
            chips.push({ label: 'Routine End', value: val, id: 'info-routine-end' });
        }

        if (viewModel.nextActivityLabel) {
            chips.push({ label: 'Up Next', value: viewModel.nextActivityLabel.replace(/^Next:\s*/, ''), id: 'info-next-activity' });
        }

        if (chips.length === 0) {
            container.innerHTML = '';
            container.classList.add('hidden');
            return;
        }

        container.classList.remove('hidden');
        container.innerHTML = chips.map(chip => `
            <div class="time-info-chip" data-info-id="${chip.id}">
                <span class="time-info-label">${chip.label}</span>
                <span class="time-info-value">${helpers.escapeHtml(chip.value)}</span>
            </div>
        `).join('');
    }

    function renderPreview(container, styleId, segmentCount = 12) {
        if (!container) return;
        const pct = 64;
        if (styleId === 'digital') {
            container.innerHTML = `
                <div class="preview-stage preview-digital">
                    <span class="preview-digits">16:00</span>
                    <span class="preview-meta">14:00 → 14:25</span>
                </div>`;
        } else if (styleId === 'horizontal') {
            container.innerHTML = `
                <div class="preview-stage preview-horizontal">
                    <span class="preview-digits">16:00</span>
                    <div class="preview-hbar"><div class="preview-hbar-fill" style="width:${pct}%"></div></div>
                    <span class="preview-meta">14:00 · 14:25</span>
                </div>`;
        } else if (styleId === 'vertical') {
            container.innerHTML = `
                <div class="preview-stage preview-vertical">
                    <div class="preview-vbar"><div class="preview-vbar-fill" style="height:${pct}%"></div></div>
                    <div class="preview-vtext">
                        <span class="preview-digits">16:00</span>
                        <span class="preview-meta">14:00 → 14:25</span>
                    </div>
                </div>`;
        } else if (styleId === 'segments') {
            const total = Math.max(6, Math.min(24, segmentCount || 12));
            let paths = '';
            for (let i = 0; i < total; i++) {
                const startDeg = -90 + i * (360 / total) + 3;
                const endDeg = startDeg + (360 / total) - 6;
                const r = 38;
                const x1 = 50 + r * Math.cos((startDeg * Math.PI) / 180);
                const y1 = 50 + r * Math.sin((startDeg * Math.PI) / 180);
                const x2 = 50 + r * Math.cos((endDeg * Math.PI) / 180);
                const y2 = 50 + r * Math.sin((endDeg * Math.PI) / 180);
                const filled = i < Math.round((pct / 100) * total);
                paths += `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" opacity="${filled ? '1' : '0.2'}" />`;
            }
            container.innerHTML = `
                <div class="preview-stage preview-svg-box">
                    <svg viewBox="0 0 100 100" width="92" height="92">${paths}</svg>
                    <span class="preview-digits small">16:00</span>
                </div>`;
        } else if (styleId === 'analog') {
            container.innerHTML = `
                <div class="preview-stage preview-svg-box">
                    <svg viewBox="0 0 100 100" width="92" height="92">
                        <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="3" opacity="0.25" />
                        <circle cx="50" cy="50" r="40" fill="none" stroke="var(--accent)" stroke-width="4" stroke-dasharray="251" stroke-dashoffset="90" transform="rotate(-90 50 50)" />
                        <line x1="50" y1="50" x2="50" y2="22" stroke="currentColor" stroke-width="3" stroke-linecap="round" transform="rotate(130 50 50)" />
                        <line x1="50" y1="50" x2="50" y2="16" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" transform="rotate(220 50 50)" />
                        <circle cx="50" cy="50" r="3" fill="currentColor" />
                    </svg>
                    <span class="preview-meta">16:00</span>
                </div>`;
        } else if (styleId === 'hourglass') {
            container.innerHTML = `
                <div class="preview-stage preview-svg-box">
                    <svg viewBox="0 0 100 100" width="92" height="92">
                        <path d="M25 14 H75 L54 48 V52 L75 86 H25 L46 52 V48 Z" fill="none" stroke="currentColor" stroke-width="3" opacity="0.55" />
                        <polygon points="36,30 64,30 52,48 48,48" fill="var(--accent)" opacity="0.9" />
                        <polygon points="50,62 70,84 30,84" fill="var(--accent)" opacity="0.9" />
                    </svg>
                    <span class="preview-meta">16:00</span>
                </div>`;
        } else if (styleId === 'pie') {
            const p = buildPiePath(50, 50, 38, pct);
            container.innerHTML = `
                <div class="preview-stage preview-svg-box">
                    <svg viewBox="0 0 100 100" width="92" height="92">
                        <circle cx="50" cy="50" r="38" fill="currentColor" opacity="0.14" />
                        <path d="${p}" fill="var(--accent)" opacity="0.88" />
                    </svg>
                    <span class="preview-digits small">16:00</span>
                </div>`;
        } else {
            // circular
            container.innerHTML = `
                <div class="preview-stage preview-svg-box">
                    <svg viewBox="0 0 100 100" width="92" height="92">
                        <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" stroke-width="6" opacity="0.18" />
                        <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-dasharray="239" stroke-dashoffset="86" transform="rotate(-90 50 50)" />
                    </svg>
                    <span class="preview-digits small">16:00</span>
                </div>`;
        }
    }

    global.TimerPresentations = {
        VISUALISATION_META,
        renderMainTimer,
        renderPreview,
        buildPiePath
    };
})(window);

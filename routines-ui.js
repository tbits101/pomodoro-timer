/**
 * Layer 2: Reusable Routines UI Renderers
 * Pure HTML template builders for Routine Library, Editor, Execution Stage,
 * Completion Screen, and Execution Settings.
 */
(function (global) {
    'use strict';

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatClock(ts, timeFormat = 'auto') {
        if (!ts || !global.TimerEngine) return '--:--';
        return global.TimerEngine.formatClockTime(ts, timeFormat);
    }

    function formatMinSec(seconds) {
        const safe = Math.max(0, Math.floor(seconds || 0));
        const hrs = Math.floor(safe / 3600);
        const mins = Math.floor((safe % 3600) / 60);
        const secs = safe % 60;
        if (hrs > 0) {
            return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    function describeStepDuration(step) {
        const RE = global.RoutineEngine;
        const meta = RE.getStepTypeMeta(step.type);
        if (step.type === 'manual') return 'Manual';
        if (step.type === 'stopwatch') return 'Stopwatch';
        if (step.type === 'interval') {
            const total = RE.computeIntervalDurationSeconds(step.config);
            return RE.formatDurationHuman(total);
        }
        if (!meta.timed) return 'Manual';
        return RE.formatDurationHuman(step.durationSeconds || 0);
    }

    function renderRoutineCard(routine, activeRoutine) {
        const RE = global.RoutineEngine;
        const durationSummary = RE.computeRoutineDurationSummary(routine);
        const catLabel = RE.CATEGORY_LABELS[routine.category] || routine.category;
        const isExecuting = Boolean(activeRoutine && activeRoutine.routineId === routine.id && !activeRoutine.completedAt);

        const stepPreview = routine.steps.slice(0, 4).map((s, idx) =>
            `<span class="routine-step-chip">${idx + 1}. ${esc(s.name)} <small>(${esc(describeStepDuration(s))})</small></span>`
        ).join('');
        const extraSteps = routine.steps.length > 4
            ? `<span class="routine-step-chip more">+${routine.steps.length - 4} more</span>`
            : '';

        const tagsHtml = Array.isArray(routine.tags) && routine.tags.length > 0
            ? `<div class="routine-card-tags">${routine.tags.map(t => `<span class="routine-tag">#${esc(t)}</span>`).join('')}</div>`
            : '';

        return `
            <article class="routine-card${routine.favorite ? ' is-favorite' : ''}${isExecuting ? ' is-running' : ''}" data-routine-id="${esc(routine.id)}">
                <div class="routine-card-top">
                    <div class="routine-card-identity">
                        <span class="routine-card-icon" aria-hidden="true">${esc(routine.icon || '⏱️')}</span>
                        <div>
                            <div class="routine-card-badges">
                                <span class="routine-cat-badge ${esc(routine.category)}">${esc(catLabel)}</span>
                                ${routine.builtIn ? '<span class="routine-builtin-badge">Template</span>' : ''}
                                ${isExecuting ? '<span class="routine-live-badge">Active</span>' : ''}
                            </div>
                            <h3 class="routine-card-title">${esc(routine.name)}</h3>
                        </div>
                    </div>
                    <button type="button" class="routine-fav-btn${routine.favorite ? ' active' : ''}"
                        data-routine-action="favorite" data-routine-id="${esc(routine.id)}"
                        aria-label="${routine.favorite ? 'Remove from favorites' : 'Mark as favorite'}"
                        aria-pressed="${routine.favorite ? 'true' : 'false'}"
                        title="${routine.favorite ? 'Unfavorite' : 'Favorite'}">
                        ${routine.favorite ? '★' : '☆'}
                    </button>
                </div>

                ${routine.description ? `<p class="routine-card-desc">${esc(routine.description)}</p>` : ''}

                <div class="routine-card-metrics">
                    <span class="routine-metric"><strong>${routine.steps.length}</strong> ${routine.steps.length === 1 ? 'step' : 'steps'}</span>
                    <span class="routine-metric-dot" aria-hidden="true">·</span>
                    <span class="routine-metric${durationSummary.hasVariableDuration ? ' is-estimate' : ''}" title="${durationSummary.hasVariableDuration ? 'Includes manual or stopwatch steps with variable duration' : 'Exact total duration'}">
                        ${esc(durationSummary.formattedShort)}
                    </span>
                </div>

                <div class="routine-card-steps-preview">${stepPreview}${extraSteps}</div>
                ${tagsHtml}

                <div class="routine-card-actions">
                    <button type="button" class="btn-chip primary routine-launch-btn" data-routine-action="launch" data-routine-id="${esc(routine.id)}">
                        ${isExecuting ? 'Open Active' : 'Launch'}
                    </button>
                    <button type="button" class="btn-chip subtle" data-routine-action="edit" data-routine-id="${esc(routine.id)}">Edit</button>
                    <button type="button" class="btn-chip subtle" data-routine-action="duplicate" data-routine-id="${esc(routine.id)}">Duplicate</button>
                    <button type="button" class="btn-chip subtle danger" data-routine-action="delete" data-routine-id="${esc(routine.id)}" aria-label="Delete ${esc(routine.name)}">Delete</button>
                </div>
            </article>
        `;
    }

    function renderEditorStepRow(step, index, totalSteps, stepErrors = []) {
        const RE = global.RoutineEngine;
        const meta = RE.getStepTypeMeta(step.type);
        const mins = Math.floor((step.durationSeconds || 0) / 60);
        const secs = (step.durationSeconds || 0) % 60;

        const basicTypes = RE.STEP_TYPE_LIST.filter(t => t.group === 'basic');
        const specTypes = RE.STEP_TYPE_LIST.filter(t => t.group === 'specialised');

        const typeOptionsHtml = `
            <optgroup label="Basic Activities">
                ${basicTypes.map(t => `<option value="${esc(t.id)}"${step.type === t.id ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}
            </optgroup>
            <optgroup label="Specialised Tools">
                ${specTypes.map(t => `<option value="${esc(t.id)}"${step.type === t.id ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}
            </optgroup>
        `;

        const catOptionsHtml = RE.VALID_CATEGORIES.map(c =>
            `<option value="${esc(c)}"${step.category === c ? ' selected' : ''}>${esc(RE.CATEGORY_LABELS[c] || c)}</option>`
        ).join('');

        let durationHtml = '';
        if (step.type === 'manual') {
            durationHtml = `<div class="step-mode-note">Manual confirmation — no timer needed (variable duration).</div>`;
        } else if (step.type === 'stopwatch') {
            durationHtml = `<div class="step-mode-note">Stopwatch — counts elapsed time until you tap Finish Step.</div>`;
        } else if (step.type === 'interval') {
            const work = step.config?.intervalWorkTime ?? 40;
            const rest = step.config?.intervalRestTime ?? 20;
            const cycles = step.config?.totalIntervalCycles ?? 4;
            const total = RE.computeIntervalDurationSeconds({ intervalWorkTime: work, intervalRestTime: rest, totalIntervalCycles: cycles });
            durationHtml = `
                <div class="step-interval-fields">
                    <label><span>Work (s)</span><input type="number" class="select-input step-field-input" data-step-field="intervalWorkTime" min="5" max="3600" value="${work}"></label>
                    <label><span>Rest (s)</span><input type="number" class="select-input step-field-input" data-step-field="intervalRestTime" min="0" max="3600" value="${rest}"></label>
                    <label><span>Cycles</span><input type="number" class="select-input step-field-input" data-step-field="totalIntervalCycles" min="1" max="50" value="${cycles}"></label>
                    <span class="step-interval-total">Total: ${esc(RE.formatDurationHuman(total))}</span>
                </div>
            `;
        } else {
            let extraPresetHtml = '';
            if (step.type === 'breath') {
                const sess = step.config?.breathSession || 'micro';
                extraPresetHtml = `
                    <label class="step-inline-field">
                        <span>Pattern</span>
                        <select class="select-input step-field-input" data-step-field="breathSession">
                            <option value="micro"${sess === 'micro' ? ' selected' : ''}>Micro-Reset (2-1-4)</option>
                            <option value="standard"${sess === 'standard' ? ' selected' : ''}>Standard Prep (5-5)</option>
                            <option value="deep"${sess === 'deep' ? ' selected' : ''}>Deep Transition (6-4-6)</option>
                            <option value="box"${sess === 'box' ? ' selected' : ''}>Box (4-4-4-4)</option>
                            <option value="relax"${sess === 'relax' ? ' selected' : ''}>Relax (4-7-8)</option>
                        </select>
                    </label>
                `;
            } else if (step.type === 'cooking') {
                const dish = step.config?.cookingName || '';
                extraPresetHtml = `
                    <label class="step-inline-field">
                        <span>Dish Name</span>
                        <input type="text" class="select-input step-field-input" data-step-field="cookingName" value="${esc(dish)}" placeholder="e.g. Pasta">
                    </label>
                `;
            }
            durationHtml = `
                <div class="step-duration-fields">
                    ${extraPresetHtml}
                    <label class="step-dur-part">
                        <span>Min</span>
                        <input type="number" class="select-input step-field-input" data-step-field="durationMins" min="0" max="1440" value="${mins}" aria-label="Step ${index + 1} minutes">
                    </label>
                    <label class="step-dur-part">
                        <span>Sec</span>
                        <input type="number" class="select-input step-field-input" data-step-field="durationSecs" min="0" max="59" value="${secs}" aria-label="Step ${index + 1} seconds">
                    </label>
                </div>
            `;
        }

        const errorHtml = stepErrors.length > 0
            ? `<div class="step-inline-errors" role="alert">${stepErrors.map(e => `<span>${esc(e)}</span>`).join('')}</div>`
            : '';

        return `
            <li class="routine-editor-step${stepErrors.length > 0 ? ' has-error' : ''}" data-step-index="${index}" data-step-id="${esc(step.id)}" draggable="true">
                <div class="editor-step-header">
                    <div class="editor-step-order">
                        <span class="step-drag-handle" title="Drag to reorder" aria-hidden="true">⋮⋮</span>
                        <span class="step-index-badge">#${index + 1}</span>
                    </div>
                    <div class="editor-step-controls">
                        <button type="button" class="btn-icon-xs" data-step-action="move-up" data-step-index="${index}" ${index === 0 ? 'disabled' : ''} aria-label="Move step ${index + 1} up" title="Move Up">↑</button>
                        <button type="button" class="btn-icon-xs" data-step-action="move-down" data-step-index="${index}" ${index === totalSteps - 1 ? 'disabled' : ''} aria-label="Move step ${index + 1} down" title="Move Down">↓</button>
                        <button type="button" class="btn-icon-xs" data-step-action="duplicate" data-step-index="${index}" aria-label="Duplicate step ${index + 1}" title="Duplicate">⎘</button>
                        <button type="button" class="btn-icon-xs danger" data-step-action="remove" data-step-index="${index}" aria-label="Remove step ${index + 1}" title="Remove">✕</button>
                    </div>
                </div>

                <div class="editor-step-main-grid">
                    <label class="editor-field">
                        <span>Step Name</span>
                        <input type="text" class="select-input step-field-input" data-step-field="name" value="${esc(step.name)}" maxlength="60" placeholder="Step name">
                    </label>
                    <label class="editor-field">
                        <span>Activity Type</span>
                        <select class="select-input step-field-input" data-step-field="type">${typeOptionsHtml}</select>
                    </label>
                    <label class="editor-field">
                        <span>Category</span>
                        <select class="select-input step-field-input" data-step-field="category">${catOptionsHtml}</select>
                    </label>
                </div>

                <div class="editor-step-duration-row">
                    ${durationHtml}
                </div>

                ${errorHtml}

                <details class="step-advanced-details">
                    <summary>Step options &amp; instructions</summary>
                    <div class="step-advanced-grid">
                        <label class="editor-field">
                            <span>Description</span>
                            <input type="text" class="select-input step-field-input" data-step-field="description" value="${esc(step.description || '')}" maxlength="200" placeholder="Short note about this step">
                        </label>
                        <label class="editor-field">
                            <span>Transition Behaviour</span>
                            <select class="select-input step-field-input" data-step-field="transitionBehaviour">
                                <option value="inherit"${step.transitionBehaviour === 'inherit' ? ' selected' : ''}>Use routine / global setting</option>
                                <option value="auto"${step.transitionBehaviour === 'auto' ? ' selected' : ''}>Auto-advance on completion</option>
                                <option value="confirm"${step.transitionBehaviour === 'confirm' ? ' selected' : ''}>Wait for confirmation</option>
                            </select>
                        </label>
                        <label class="editor-field">
                            <span>Preparation Instructions</span>
                            <input type="text" class="select-input step-field-input" data-step-field="preparationInstructions" value="${esc(step.preparationInstructions || '')}" maxlength="300" placeholder="What to prepare before starting">
                        </label>
                        <label class="editor-field">
                            <span>Completion Instructions</span>
                            <input type="text" class="select-input step-field-input" data-step-field="completionInstructions" value="${esc(step.completionInstructions || '')}" maxlength="300" placeholder="What to do when finished">
                        </label>
                    </div>
                    <div class="step-advanced-toggles">
                        <label class="step-check"><input type="checkbox" class="step-field-input" data-step-field="sound" ${step.sound !== false ? 'checked' : ''}> Sound</label>
                        <label class="step-check"><input type="checkbox" class="step-field-input" data-step-field="notification" ${step.notification !== false ? 'checked' : ''}> Notification</label>
                        <label class="step-check"><input type="checkbox" class="step-field-input" data-step-field="skippable" ${step.skippable !== false ? 'checked' : ''}> Skippable</label>
                        <label class="step-check"><input type="checkbox" class="step-field-input" data-step-field="repeatable" ${step.repeatable ? 'checked' : ''}> Repeatable</label>
                    </div>
                </details>
            </li>
        `;
    }

    function renderExecutionView(ctx) {
        const {
            execution,
            routine,
            step,
            stepIndex,
            totalSteps,
            stepRemainingSeconds,
            stepElapsedSeconds,
            totalRoutineElapsedSeconds,
            guidanceText,
            remainingEstimate,
            routineSettings,
            timeFormat,
            confirmingStop
        } = ctx;

        const RE = global.RoutineEngine;
        const meta = RE.getStepTypeMeta(step.type);
        const catLabel = RE.CATEGORY_LABELS[step.category] || step.category;
        const nextStep = routine.steps[stepIndex + 1] || null;
        const isAwaitingConfirm = execution.phase === 'awaiting_confirm';
        const isCountdown = execution.phase === 'transition_countdown';
        const isPaused = Boolean(execution.isPaused);
        const canSkip = Boolean(routineSettings.allowSkip && step.skippable !== false);
        const canRestart = Boolean(routineSettings.allowRestart);
        const canPrev = stepIndex > 0;

        // Overall routine progress
        let stepFraction = 0;
        if (isAwaitingConfirm || isCountdown) {
            stepFraction = 1;
        } else if (meta.timed && !meta.openEnded && step.durationSeconds > 0) {
            stepFraction = Math.max(0, Math.min(1, 1 - (stepRemainingSeconds / step.durationSeconds)));
        }
        const overallPct = totalSteps > 0
            ? Math.max(0, Math.min(100, ((stepIndex + stepFraction) / totalSteps) * 100))
            : 0;

        let statusText = 'Running';
        let statusClass = 'running';
        if (isAwaitingConfirm) {
            statusText = 'Waiting for Confirmation';
            statusClass = 'waiting';
        } else if (isCountdown) {
            statusText = 'Next Step Starting';
            statusClass = 'waiting';
        } else if (isPaused) {
            statusText = 'Paused';
            statusClass = 'paused';
        }

        const estRemainStr = remainingEstimate.remainingKnownSeconds > 0
            ? `${remainingEstimate.hasVariableRemaining ? 'Est. ~' : ''}${RE.formatDurationHuman(remainingEstimate.remainingKnownSeconds)}${remainingEstimate.hasVariableRemaining ? '+' : ''} remaining`
            : (remainingEstimate.hasVariableRemaining ? 'Variable time remaining' : 'Finishing soon');

        const estFinishTs = remainingEstimate.remainingKnownSeconds > 0 && !isPaused
            ? Date.now() + (remainingEstimate.remainingKnownSeconds * 1000)
            : null;

        let stageBodyHtml = '';
        if (isAwaitingConfirm || isCountdown) {
            const transitionCountdownLeft = execution.transitionEndsAt
                ? Math.max(0, Math.ceil((execution.transitionEndsAt - Date.now()) / 1000))
                : 0;
            stageBodyHtml = `
                <div class="routine-transition-card" role="status" aria-live="polite">
                    <div class="routine-transition-check" aria-hidden="true">✓</div>
                    <h3 class="routine-transition-title">${esc(step.name)} Complete!</h3>
                    ${step.completionInstructions ? `<p class="routine-transition-instructions">${esc(step.completionInstructions)}</p>` : ''}
                    ${nextStep ? `
                        <div class="routine-transition-next">
                            <span>Up Next:</span>
                            <strong>${esc(nextStep.name)}</strong>
                            <span class="routine-transition-next-meta">${esc(RE.CATEGORY_LABELS[nextStep.category] || nextStep.category)} · ${esc(describeStepDuration(nextStep))}</span>
                        </div>
                    ` : ''}
                    ${isCountdown ? `<p class="routine-transition-countdown">Starting next step in <strong>${transitionCountdownLeft}s</strong>...</p>` : ''}
                    <div class="routine-transition-actions">
                        <button type="button" id="routine-confirm-next-btn" class="btn primary">
                            ${nextStep ? (isCountdown ? 'Start Now' : `Start ${esc(nextStep.name)}`) : 'Finish Routine'}
                        </button>
                        ${isCountdown ? `<button type="button" id="routine-hold-transition-btn" class="btn secondary">Wait</button>` : ''}
                        ${step.repeatable ? `<button type="button" id="routine-repeat-step-btn" class="btn secondary">Repeat Step</button>` : ''}
                    </div>
                </div>
            `;
        } else if (step.type === 'manual') {
            stageBodyHtml = `
                <div class="routine-manual-stage">
                    <div class="routine-manual-badge">Manual Activity · No Timer</div>
                    <div class="routine-manual-elapsed">Time on step: <strong id="routine-exec-timer">${formatMinSec(stepElapsedSeconds)}</strong></div>
                    ${step.preparationInstructions ? `<p class="routine-step-instructions">${esc(step.preparationInstructions)}</p>` : ''}
                    <div class="routine-primary-action-row">
                        <button type="button" id="routine-complete-step-btn" class="btn primary routine-big-action">Complete Step</button>
                    </div>
                </div>
            `;
        } else if (step.type === 'stopwatch') {
            stageBodyHtml = `
                <div class="routine-timed-stage is-stopwatch">
                    <div class="routine-step-mode-pill">Elapsed Time</div>
                    <div id="routine-exec-timer" class="routine-exec-timer">${formatMinSec(stepElapsedSeconds)}</div>
                    ${step.preparationInstructions ? `<p class="routine-step-instructions">${esc(step.preparationInstructions)}</p>` : ''}
                    <div class="routine-primary-action-row">
                        <button type="button" id="routine-finish-stopwatch-btn" class="btn primary routine-big-action">Finish Step</button>
                        <button type="button" id="routine-pause-resume-btn" class="btn secondary">${isPaused ? 'Resume' : 'Pause'}</button>
                    </div>
                </div>
            `;
        } else {
            const stepTotal = Math.max(1, step.durationSeconds || 1);
            const stepPct = Math.max(0, Math.min(100, ((stepTotal - stepRemainingSeconds) / stepTotal) * 100));
            stageBodyHtml = `
                <div class="routine-timed-stage">
                    ${guidanceText ? `<div id="routine-exec-guidance" class="routine-exec-guidance">${esc(guidanceText)}</div>` : ''}
                    <div id="routine-exec-timer" class="routine-exec-timer">${formatMinSec(stepRemainingSeconds)}</div>
                    <div class="routine-step-progress-track" role="progressbar" aria-label="Current step progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(stepPct)}">
                        <div class="routine-step-progress-fill" style="width: ${stepPct.toFixed(1)}%"></div>
                    </div>
                    ${step.preparationInstructions ? `<p class="routine-step-instructions">${esc(step.preparationInstructions)}</p>` : ''}
                    <div class="routine-primary-action-row">
                        <button type="button" id="routine-pause-resume-btn" class="btn primary routine-big-action">${isPaused ? 'Resume' : 'Pause'}</button>
                        <button type="button" id="routine-complete-step-btn" class="btn secondary">Mark Done</button>
                    </div>
                </div>
            `;
        }

        const stopConfirmHtml = confirmingStop ? `
            <div id="routine-stop-confirm" class="routine-stop-confirm" role="alertdialog" aria-label="Confirm stopping routine">
                <p>Stop <strong>${esc(routine.name)}</strong>? Completed steps will be saved to history as an interrupted run.</p>
                <div class="routine-stop-confirm-actions">
                    <button type="button" id="routine-confirm-stop-btn" class="btn-chip danger">Confirm Stop</button>
                    <button type="button" id="routine-cancel-stop-btn" class="btn-chip subtle">Keep Running</button>
                </div>
            </div>
        ` : '';

        const stepsListHtml = routine.steps.map((s, idx) => {
            const isCompleted = execution.completedStepIds.includes(s.id);
            const isSkipped = execution.skippedStepIds.includes(s.id);
            const isCurrent = idx === stepIndex;
            let stateCls = 'upcoming';
            let stateIcon = `${idx + 1}`;
            if (isCurrent) {
                stateCls = 'current';
                stateIcon = '●';
            } else if (isCompleted) {
                stateCls = 'completed';
                stateIcon = '✓';
            } else if (isSkipped) {
                stateCls = 'skipped';
                stateIcon = '↷';
            }
            return `
                <li class="routine-exec-seq-item ${stateCls}">
                    <span class="seq-marker" aria-hidden="true">${stateIcon}</span>
                    <span class="seq-name">${esc(s.name)}</span>
                    <span class="seq-meta">${esc(describeStepDuration(s))}</span>
                </li>
            `;
        }).join('');

        return `
            <div class="routine-exec-header">
                <div class="routine-exec-title-group">
                    <div class="routine-exec-badges">
                        <span class="routine-exec-icon" aria-hidden="true">${esc(routine.icon || '⏱️')}</span>
                        <span id="routine-exec-step-counter" class="category-badge">Step ${stepIndex + 1} of ${totalSteps}</span>
                        <span id="routine-exec-status" class="status-badge ${statusClass}">${esc(statusText)}</span>
                    </div>
                    <h2 id="routine-exec-name" class="routine-exec-title">${esc(routine.name)}</h2>
                </div>
                <div class="routine-exec-header-actions">
                    <button type="button" id="routine-exec-library-btn" class="btn-chip subtle">Routine Library</button>
                </div>
            </div>

            <div class="routine-overall-progress-block">
                <div class="routine-overall-progress-meta">
                    <span>Overall Progress (${Math.round(overallPct)}%)</span>
                    <span>Elapsed: <strong>${formatMinSec(totalRoutineElapsedSeconds)}</strong> · ${esc(estRemainStr)}${estFinishTs ? ` · Finish ~${esc(formatClock(estFinishTs, timeFormat))}` : ''}</span>
                </div>
                <div class="routine-progress-track" role="progressbar" aria-label="Overall routine progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(overallPct)}">
                    <div id="routine-exec-progress-fill" class="routine-progress-fill" style="width: ${overallPct.toFixed(1)}%"></div>
                </div>
            </div>

            <section class="routine-exec-stage glass-surface" aria-label="Current routine step">
                <div class="routine-step-identity">
                    <span class="routine-cat-badge ${esc(step.category)}">${esc(catLabel)}</span>
                    <span class="routine-step-type-badge">${esc(meta.label)}</span>
                </div>
                <h3 id="routine-exec-step-name" class="routine-step-name">${esc(step.name)}</h3>
                ${step.description ? `<p class="routine-step-desc">${esc(step.description)}</p>` : ''}
                ${stageBodyHtml}
            </section>

            <div class="routine-secondary-controls">
                <button type="button" id="routine-prev-step-btn" class="btn-chip subtle" ${canPrev ? '' : 'disabled'}>← Previous</button>
                ${canRestart && !isAwaitingConfirm && !isCountdown ? `<button type="button" id="routine-restart-step-btn" class="btn-chip subtle">↻ Restart Step</button>` : ''}
                ${canSkip && !isAwaitingConfirm && !isCountdown ? `<button type="button" id="routine-skip-step-btn" class="btn-chip subtle">Skip Step →</button>` : ''}
                <button type="button" id="routine-stop-btn" class="btn-chip subtle danger">Stop Routine</button>
            </div>

            ${stopConfirmHtml}

            <div class="routine-next-card">
                <span class="routine-next-label">Up Next</span>
                ${nextStep
                    ? `<strong class="routine-next-name">${esc(nextStep.name)}</strong><span class="routine-next-meta">${esc(RE.CATEGORY_LABELS[nextStep.category] || nextStep.category)} · ${esc(describeStepDuration(nextStep))}</span>`
                    : `<strong class="routine-next-name">Final step — routine completes after this</strong>`
                }
            </div>

            <div class="routine-seq-container">
                <h4 class="routine-seq-heading">Routine Steps</h4>
                <ol class="routine-exec-seq-list">${stepsListHtml}</ol>
            </div>
        `;
    }

    function renderCompletionView(execution) {
        const routine = execution.routineSnapshot;
        const totalElapsed = execution.completedAt && execution.startedAt
            ? Math.max(0, Math.floor((execution.completedAt - execution.startedAt) / 1000))
            : 0;
        const completedMap = new Map((execution.stepDurations || []).map(d => [d.stepId, d.durationSeconds]));
        const completedCount = execution.completedStepIds.length;
        const skippedCount = execution.skippedStepIds.length;

        const breakdownHtml = routine.steps.map((step, idx) => {
            const isSkipped = execution.skippedStepIds.includes(step.id);
            const dur = completedMap.get(step.id);
            return `
                <li class="routine-completion-step ${isSkipped ? 'skipped' : 'completed'}">
                    <span class="seq-marker" aria-hidden="true">${isSkipped ? '↷' : '✓'}</span>
                    <span class="seq-name">${idx + 1}. ${esc(step.name)}</span>
                    <span class="seq-meta">${isSkipped ? 'Skipped' : (dur !== undefined ? formatMinSec(dur) : 'Done')}</span>
                </li>
            `;
        }).join('');

        return `
            <div class="routine-completion-card">
                <div class="routine-completion-hero">
                    <span class="routine-completion-icon" aria-hidden="true">${esc(routine.icon || '🎉')}</span>
                    <span class="category-badge">Routine Complete</span>
                    <h2 class="routine-completion-title">${esc(routine.name)}</h2>
                    <p class="routine-completion-subtitle">All steps finished and recorded in your history.</p>
                </div>

                <div class="routine-completion-stats">
                    <div class="completion-stat">
                        <span class="stat-label">Total Elapsed</span>
                        <strong class="stat-value">${formatMinSec(totalElapsed)}</strong>
                    </div>
                    <div class="completion-stat">
                        <span class="stat-label">Completed Steps</span>
                        <strong class="stat-value">${completedCount} / ${routine.steps.length}</strong>
                    </div>
                    <div class="completion-stat">
                        <span class="stat-label">Skipped Steps</span>
                        <strong class="stat-value">${skippedCount}</strong>
                    </div>
                </div>

                <ol class="routine-completion-breakdown">${breakdownHtml}</ol>

                <div class="routine-completion-actions">
                    <button type="button" id="routine-repeat-btn" class="btn primary">Repeat Routine</button>
                    <button type="button" id="routine-done-library-btn" class="btn secondary">Routine Library</button>
                    <button type="button" id="routine-view-history-btn" class="btn-chip subtle">View History</button>
                </div>
            </div>
        `;
    }

    global.RoutinesUI = {
        esc,
        formatMinSec,
        describeStepDuration,
        renderRoutineCard,
        renderEditorStepRow,
        renderExecutionView,
        renderCompletionView
    };
})(window);

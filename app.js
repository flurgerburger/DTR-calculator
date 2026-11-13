/**
 * DTR CALCULATOR - Daily Time Record System
 * Client-side personal time card with smart AM/PM auto-detection
 * and configurable Start Cut-Off rules
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'dtr_calculator_v2';
  const WEEKDAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  // Default Application State
  let state = {
    cards: [],
    activeCardId: null,
    settings: {
      theme: 'theme-manila',
      format: 'decimal', // 'decimal' | 'hhmm'
      targetHours: 300,
      cutoff: {
        enabled: true,
        amStart: '7:00',
        pmStart: '1:00'
      }
    }
  };

  /* ==========================================================================
     Smart Time & Date Parser
     Automatically assumes AM for Morning and PM for Afternoon/Overtime
     ========================================================================== */

  /**
   * Parse user input and normalize it based on column context:
   * - In A.M. columns: 8 -> 8:00 (8:00 AM), 12 -> 12:00 (12:00 PM noon)
   * - In P.M. columns: 1 -> 1:00 (1:00 PM = 13:00), 5 -> 5:00 (5:00 PM = 17:00), 12 -> 12:00
   * - In Overtime columns: 5 -> 5:00 (5:00 PM = 17:00), 7 -> 7:00 (7:00 PM = 19:00)
   * 
   * Returns: { display: "8:00", minutes: 480 }
   */
  function parseAndNormalizeTime(raw, fieldType = 'amIn') {
    if (!raw || typeof raw !== 'string') return { display: '', minutes: null };
    const str = raw.trim();
    if (!str) return { display: '', minutes: null };

    let hours = 0;
    let minutes = 0;

    // Case 1: Decimal entry e.g. "8.5" -> 8 hours 30 mins
    if (/^\d+(\.\d+)?$/.test(str) && str.includes('.')) {
      const val = parseFloat(str);
      hours = Math.floor(val);
      minutes = Math.round((val - hours) * 60);
    }
    // Case 2: Numbers without colon e.g. "8" -> 8:00, "830" -> 8:30, "1230" -> 12:30
    else if (/^\d{1,4}$/.test(str)) {
      if (str.length <= 2) {
        hours = parseInt(str, 10);
        minutes = 0;
      } else if (str.length === 3) {
        hours = parseInt(str[0], 10);
        minutes = parseInt(str.slice(1), 10);
      } else { // 4 digits e.g. 0800, 1200, 1700
        hours = parseInt(str.slice(0, 2), 10);
        minutes = parseInt(str.slice(2), 10);
      }
    }
    // Case 3: Colon separated e.g. "8:00", "08:30", "1:15"
    else if (str.includes(':')) {
      const parts = str.split(':');
      hours = parseInt(parts[0], 10);
      minutes = parseInt(parts[1], 10);
    } else {
      return { display: raw, minutes: null };
    }

    if (isNaN(hours) || isNaN(minutes) || minutes < 0 || minutes >= 60 || hours < 0 || hours > 24) {
      return { display: raw, minutes: null };
    }

    // Normalizing display string (clean 12-hour representation without redundant AM/PM)
    let displayHours = hours;
    if (hours > 12) {
      displayHours = hours - 12; // e.g. 13 -> 1, 17 -> 5
    } else if (hours === 0) {
      displayHours = 12;
    }
    const display = `${displayHours}:${String(minutes).padStart(2, '0')}`;

    // Calculation context: determine actual 24-hour minutes from midnight
    let calcHours = hours;
    const isAm = fieldType.startsWith('am');
    const isPm = fieldType.startsWith('pm');
    const isOt = fieldType.startsWith('ot');

    if (isAm) {
      calcHours = hours;
    } else if (isPm) {
      if (hours >= 1 && hours < 12) {
        calcHours = hours + 12;
      } else if (hours === 12) {
        calcHours = 12;
      }
    } else if (isOt) {
      if (hours >= 1 && hours < 12) {
        calcHours = hours + 12;
      }
    }

    const totalMinutesFromMidnight = calcHours * 60 + minutes;

    return {
      display,
      minutes: totalMinutesFromMidnight
    };
  }

  /**
   * Format minutes according to selected format setting
   * @param {number} totalMinutes
   * @param {string} format 'decimal' or 'hhmm'
   * @param {boolean} showUnit
   */
  function formatHours(totalMinutes, format = state.settings.format, showUnit = false) {
    if (!totalMinutes || totalMinutes <= 0) {
      return format === 'decimal' ? '0.00' + (showUnit ? ' hrs' : '') : '0h 00m';
    }
    if (format === 'decimal') {
      const dec = (totalMinutes / 60).toFixed(2);
      return dec + (showUnit ? ' hrs' : '');
    } else {
      const h = Math.floor(totalMinutes / 60);
      const m = Math.round(totalMinutes % 60);
      return `${h}h ${String(m).padStart(2, '0')}m`;
    }
  }

  /**
   * Return number of days in a given year and month (1-indexed month)
   */
  function getDaysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  /**
   * Get Day of Week short name for a specific year, month (1-12), and day
   */
  function getDayOfWeek(year, month, day) {
    if (!year || !month) return '';
    const date = new Date(year, month - 1, day);
    if (isNaN(date.getTime())) return '';
    return WEEKDAYS_SHORT[date.getDay()];
  }

  /**
   * Check if a day is weekend (Saturday or Sunday)
   */
  function isWeekendDay(year, month, day) {
    if (!year || !month) return false;
    const date = new Date(year, month - 1, day);
    if (isNaN(date.getTime())) return false;
    const dow = date.getDay();
    return dow === 0 || dow === 6; // 0=Sun, 6=Sat
  }

  /* ==========================================================================
     Factory / Model Initialization
     ========================================================================== */

  /**
   * Create a new blank Time Card object
   */
  function createTimeCard(options = {}) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
    const monthYear = options.monthYear || `${currentYear}-${currentMonth}`;

    const cardId = 'card_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const rows = {};

    for (let day = 1; day <= 31; day++) {
      rows[day] = {
        amIn: '',
        amOut: '',
        pmIn: '',
        pmOut: '',
        otIn: '',
        otOut: '',
        note: ''
      };
    }

    return {
      id: cardId,
      cardNo: options.cardNo || String(state.cards.length + 1).padStart(2, '0'),
      monthYear: monthYear,
      rows: options.rows || rows
    };
  }

  /**
   * Populate realistic sample data on first visit
   */
  function createInitialSampleCard() {
    const card = createTimeCard({
      cardNo: '01'
    });

    const [yearStr, monthStr] = card.monthYear.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const daysInMonth = getDaysInMonth(year, month);

    // Fill sample hours for the first 12 weekdays
    let daysFilled = 0;
    for (let d = 1; d <= daysInMonth && daysFilled < 12; d++) {
      if (!isWeekendDay(year, month, d)) {
        // Sample includes an early punch on day 1 to show cut-off feature!
        card.rows[d].amIn = (d === 1) ? '6:50' : '8:00';
        card.rows[d].amOut = (d === 1) ? '10:00' : '12:00';
        card.rows[d].pmIn = '1:00';
        card.rows[d].pmOut = '5:00';

        // Add 2 hours overtime on every 4th day
        if (d % 4 === 0) {
          card.rows[d].otIn = '5:30';
          card.rows[d].otOut = '7:30';
        }
        daysFilled++;
      }
    }

    return card;
  }

  /* ==========================================================================
     Storage & Persistence
     ========================================================================== */

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.cards) && parsed.cards.length > 0) {
          state.cards = parsed.cards;
          state.activeCardId = parsed.activeCardId || parsed.cards[0].id;
          if (parsed.settings) {
            state.settings = Object.assign(state.settings, parsed.settings);
            if (!state.settings.cutoff) {
              state.settings.cutoff = { enabled: true, amStart: '7:00', pmStart: '1:00' };
            }
          }
          return;
        }
      }
    } catch (e) {
      console.warn('Could not load saved state:', e);
    }

    // Default seed
    const sample = createInitialSampleCard();
    state.cards = [sample];
    state.activeCardId = sample.id;
    saveState();
  }

  function saveState() {
    const saveIndicator = document.getElementById('saveStatus');
    if (saveIndicator) {
      const dot = saveIndicator.querySelector('.status-dot');
      const text = saveIndicator.querySelector('.status-text');
      if (dot) dot.classList.add('saving');
      if (text) text.textContent = 'Saving...';
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setTimeout(() => {
        if (saveIndicator) {
          const dot = saveIndicator.querySelector('.status-dot');
          const text = saveIndicator.querySelector('.status-text');
          if (dot) dot.classList.remove('saving');
          if (text) text.textContent = 'Saved';
        }
      }, 200);
    } catch (e) {
      console.error('Failed to save to localStorage:', e);
      showToast('Warning: LocalStorage quota exceeded or disabled.', 'warning');
    }
  }

  function getActiveCard() {
    return state.cards.find(c => c.id === state.activeCardId) || state.cards[0];
  }

  /* ==========================================================================
     Calculation Core with Cut-Off Logic
     ========================================================================== */

  /**
   * Computes totals for a single day row, accounting for cut-off rules:
   * If cut-off is enabled, any arrival earlier than the cut-off time (e.g. 6:50 vs 7:00 cut-off)
   * has its early minutes disregarded, crediting from the cut-off start time.
   */
  function computeRowTotals(row) {
    if (!row) return { regularMinutes: 0, otMinutes: 0, totalMinutes: 0, isIncomplete: false, isAmClamped: false, isPmClamped: false };

    const parsedAmIn = parseAndNormalizeTime(row.amIn, 'amIn');
    const parsedAmOut = parseAndNormalizeTime(row.amOut, 'amOut');
    const parsedPmIn = parseAndNormalizeTime(row.pmIn, 'pmIn');
    const parsedPmOut = parseAndNormalizeTime(row.pmOut, 'pmOut');
    const parsedOtIn = parseAndNormalizeTime(row.otIn, 'otIn');
    const parsedOtOut = parseAndNormalizeTime(row.otOut, 'otOut');

    const cutoffEnabled = state.settings.cutoff && state.settings.cutoff.enabled;
    const cutoffAm = (state.settings.cutoff && state.settings.cutoff.amStart) || '7:00';
    const cutoffPm = (state.settings.cutoff && state.settings.cutoff.pmStart) || '1:00';

    let isAmClamped = false;
    let isPmClamped = false;

    // Morning Block Duration
    let amMinutes = 0;
    if (parsedAmIn.minutes !== null && parsedAmOut.minutes !== null) {
      let effectiveIn = parsedAmIn.minutes;
      if (cutoffEnabled) {
        const parsedCutoff = parseAndNormalizeTime(cutoffAm, 'amIn');
        if (parsedCutoff.minutes !== null && parsedAmIn.minutes < parsedCutoff.minutes) {
          effectiveIn = parsedCutoff.minutes;
          isAmClamped = true;
        }
      }
      amMinutes = Math.max(0, parsedAmOut.minutes - effectiveIn);
    }

    // Afternoon Block Duration
    let pmMinutes = 0;
    if (parsedPmIn.minutes !== null && parsedPmOut.minutes !== null) {
      let effectiveIn = parsedPmIn.minutes;
      if (cutoffEnabled) {
        const parsedCutoff = parseAndNormalizeTime(cutoffPm, 'pmIn');
        if (parsedCutoff.minutes !== null && parsedPmIn.minutes < parsedCutoff.minutes) {
          effectiveIn = parsedCutoff.minutes;
          isPmClamped = true;
        }
      }
      pmMinutes = Math.max(0, parsedPmOut.minutes - effectiveIn);
    }

    // Overtime Block Duration (handles overnight wrap)
    let otMinutes = 0;
    if (parsedOtIn.minutes !== null && parsedOtOut.minutes !== null) {
      let diff = parsedOtOut.minutes - parsedOtIn.minutes;
      if (diff < 0) diff += 24 * 60; // overnight shift
      otMinutes = diff;
    }

    const regularMinutes = amMinutes + pmMinutes;
    const totalMinutes = regularMinutes + otMinutes;

    // Check for incomplete time pairs (e.g. entered In without Out)
    const hasAmIncomplete = (row.amIn && !row.amOut) || (!row.amIn && row.amOut);
    const hasPmIncomplete = (row.pmIn && !row.pmOut) || (!row.pmIn && row.pmOut);
    const hasOtIncomplete = (row.otIn && !row.otOut) || (!row.otIn && row.otOut);
    const isIncomplete = hasAmIncomplete || hasPmIncomplete || hasOtIncomplete;

    return {
      regularMinutes,
      otMinutes,
      totalMinutes,
      isIncomplete,
      isAmClamped,
      isPmClamped
    };
  }

  /**
   * Computes aggregate totals for a full card
   */
  function computeCardTotals(card) {
    let regularMinutes = 0;
    let otMinutes = 0;
    let totalMinutes = 0;
    let daysLogged = 0;

    let daysInMonth = 31;
    if (card && card.monthYear) {
      const [y, m] = card.monthYear.split('-');
      if (y && m) {
        daysInMonth = getDaysInMonth(parseInt(y, 10), parseInt(m, 10));
      }
    }

    if (card && card.rows) {
      for (let day = 1; day <= daysInMonth; day++) {
        const row = card.rows[day];
        if (row) {
          const rowTotals = computeRowTotals(row);
          regularMinutes += rowTotals.regularMinutes;
          otMinutes += rowTotals.otMinutes;
          totalMinutes += rowTotals.totalMinutes;
          if (rowTotals.totalMinutes > 0) {
            daysLogged++;
          }
        }
      }
    }

    return {
      regularMinutes,
      otMinutes,
      totalMinutes,
      daysLogged,
      daysInMonth
    };
  }

  /**
   * Computes grand totals across ALL cards
   */
  function computeGrandTotals() {
    let grandRegularMinutes = 0;
    let grandOtMinutes = 0;
    let grandTotalMinutes = 0;
    let grandDaysLogged = 0;

    state.cards.forEach(card => {
      const totals = computeCardTotals(card);
      grandRegularMinutes += totals.regularMinutes;
      grandOtMinutes += totals.otMinutes;
      grandTotalMinutes += totals.totalMinutes;
      grandDaysLogged += totals.daysLogged;
    });

    const targetMinutes = (state.settings.targetHours || 300) * 60;
    const progressPercent = targetMinutes > 0 
      ? Math.min(100, Math.round((grandTotalMinutes / targetMinutes) * 100))
      : 0;

    return {
      grandRegularMinutes,
      grandOtMinutes,
      grandTotalMinutes,
      grandDaysLogged,
      progressPercent
    };
  }

  /* ==========================================================================
     UI Rendering
     ========================================================================== */

  /**
   * Render multi-card tabs
   */
  function renderTabs() {
    const container = document.getElementById('cardsTabsContainer');
    if (!container) return;
    container.innerHTML = '';

    state.cards.forEach((card, index) => {
      const tab = document.createElement('div');
      tab.className = `card-tab ${card.id === state.activeCardId ? 'active' : ''}`;
      tab.dataset.id = card.id;

      let monthLabel = `Month #${index + 1}`;
      if (card.monthYear) {
        const [y, m] = card.monthYear.split('-');
        if (y && m) {
          const date = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
          monthLabel = date.toLocaleString('default', { month: 'short', year: 'numeric' });
        }
      }

      tab.innerHTML = `
        <span class="tab-badge">#${index + 1}</span>
        <span class="tab-name">${monthLabel}</span>
        ${state.cards.length > 1 ? `<span class="tab-close" title="Delete card" data-id="${card.id}">&times;</span>` : ''}
      `;

      tab.addEventListener('click', (e) => {
        if (e.target.classList.contains('tab-close')) {
          e.stopPropagation();
          deleteCard(card.id);
          return;
        }
        selectCard(card.id);
      });

      container.appendChild(tab);
    });
  }

  /**
   * Render the paper card headers, table rows, and footer
   */
  function renderActiveCard() {
    const card = getActiveCard();
    if (!card) return;

    // Set Month picker value
    const inputMonthYear = document.getElementById('inputMonthYear');
    if (inputMonthYear) inputMonthYear.value = card.monthYear || '';

    // Date calculations for day-of-week
    let year = null, month = null, daysInCurrentMonth = 31;
    if (card.monthYear) {
      const parts = card.monthYear.split('-');
      if (parts.length === 2) {
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10);
        daysInCurrentMonth = getDaysInMonth(year, month);
      }
    }

    const cutoffAm = (state.settings.cutoff && state.settings.cutoff.amStart) || '7:00';
    const cutoffPm = (state.settings.cutoff && state.settings.cutoff.pmStart) || '1:00';

    // Render Table Rows (1 to 31)
    const tbody = document.getElementById('dtrTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    for (let day = 1; day <= 31; day++) {
      const rowData = card.rows[day] || { amIn: '', amOut: '', pmIn: '', pmOut: '', otIn: '', otOut: '', note: '' };
      const isPastMonthEnd = day > daysInCurrentMonth;
      const dow = isPastMonthEnd ? '-' : (year && month ? getDayOfWeek(year, month, day) : '');
      const isWeekend = !isPastMonthEnd && year && month ? isWeekendDay(year, month, day) : false;

      const rowTotals = computeRowTotals(rowData);
      const formattedDailyTotal = isPastMonthEnd ? '-' : formatHours(rowTotals.totalMinutes, state.settings.format);

      const tr = document.createElement('tr');
      tr.dataset.day = day;
      
      let rowClasses = [];
      if (isWeekend) rowClasses.push('row-weekend');
      if (rowTotals.otMinutes > 0) rowClasses.push('row-has-ot');
      if (rowTotals.isIncomplete) rowClasses.push('row-incomplete');
      if (isPastMonthEnd) rowClasses.push('row-disabled');
      tr.className = rowClasses.join(' ');

      const amClampedTooltip = rowTotals.isAmClamped ? `Early arrival before ${cutoffAm} cut-off disregarded. Work credited from ${cutoffAm}.` : '';
      const pmClampedTooltip = rowTotals.isPmClamped ? `Early arrival before ${cutoffPm} cut-off disregarded. Work credited from ${cutoffPm}.` : '';

      tr.innerHTML = `
        <td class="cell-day">${day}</td>
        <td class="cell-weekday">${dow}</td>
        <td class="cell-am-in">
          <input type="text" class="time-input ${rowTotals.isAmClamped ? 'is-clamped' : ''}" data-day="${day}" data-field="amIn" placeholder="--:--" value="${rowData.amIn}" ${isPastMonthEnd ? 'disabled' : ''} maxlength="8" autocomplete="off" spellcheck="false" ${amClampedTooltip ? `title="${amClampedTooltip}"` : ''}>
        </td>
        <td class="cell-am-out">
          <input type="text" class="time-input" data-day="${day}" data-field="amOut" placeholder="--:--" value="${rowData.amOut}" ${isPastMonthEnd ? 'disabled' : ''} maxlength="8" autocomplete="off" spellcheck="false">
        </td>
        <td class="cell-pm-in">
          <input type="text" class="time-input ${rowTotals.isPmClamped ? 'is-clamped' : ''}" data-day="${day}" data-field="pmIn" placeholder="--:--" value="${rowData.pmIn}" ${isPastMonthEnd ? 'disabled' : ''} maxlength="8" autocomplete="off" spellcheck="false" ${pmClampedTooltip ? `title="${pmClampedTooltip}"` : ''}>
        </td>
        <td class="cell-pm-out">
          <input type="text" class="time-input" data-day="${day}" data-field="pmOut" placeholder="--:--" value="${rowData.pmOut}" ${isPastMonthEnd ? 'disabled' : ''} maxlength="8" autocomplete="off" spellcheck="false">
        </td>
        <td class="cell-ot-in cell-ot">
          <input type="text" class="time-input" data-day="${day}" data-field="otIn" placeholder="--:--" value="${rowData.otIn}" ${isPastMonthEnd ? 'disabled' : ''} maxlength="8" autocomplete="off" spellcheck="false">
        </td>
        <td class="cell-ot-out cell-ot">
          <input type="text" class="time-input" data-day="${day}" data-field="otOut" placeholder="--:--" value="${rowData.otOut}" ${isPastMonthEnd ? 'disabled' : ''} maxlength="8" autocomplete="off" spellcheck="false">
        </td>
        <td class="cell-total ${rowTotals.totalMinutes > 0 ? 'has-hours' : ''}" id="totalCell_${day}">
          ${formattedDailyTotal}
        </td>
        <td class="cell-action no-print">
          ${!isPastMonthEnd ? `
            <div class="row-actions">
              <button class="btn-row-action btn-row-fill" title="Fill 8hrs (8-12 / 1-5)" data-day="${day}">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>
              </button>
              <button class="btn-row-action btn-row-clear" title="Clear Day" data-day="${day}">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
          ` : ''}
        </td>
      `;

      tbody.appendChild(tr);
    }

    // Attach event listeners to all time inputs inside tbody
    attachTableEventListeners();

    // Update Ribbon & Footer Summaries
    updateSummaries();
  }

  /**
   * Event delegation and input handling for time inputs
   */
  function attachTableEventListeners() {
    const tbody = document.getElementById('dtrTableBody');
    if (!tbody) return;

    tbody.querySelectorAll('.time-input').forEach(input => {
      // Live input update (updates calculations as user types)
      input.addEventListener('input', handleTimeInputChange);
      // Blur event (normalizes display format e.g. "8" -> "8:00")
      input.addEventListener('blur', handleTimeInputBlur);
      // Keyboard navigation
      input.addEventListener('keydown', handleTimeInputKeydown);
    });

    // Row action buttons
    tbody.querySelectorAll('.btn-row-fill').forEach(btn => {
      btn.addEventListener('click', () => {
        const day = parseInt(btn.dataset.day, 10);
        fillStandardDay(day);
      });
    });

    tbody.querySelectorAll('.btn-row-clear').forEach(btn => {
      btn.addEventListener('click', () => {
        const day = parseInt(btn.dataset.day, 10);
        clearDayRow(day);
      });
    });
  }

  /**
   * Handle change/input event on time inputs: Live calculation
   */
  function handleTimeInputChange(e) {
    const input = e.target;
    const day = parseInt(input.dataset.day, 10);
    const field = input.dataset.field;
    const value = input.value;

    const card = getActiveCard();
    if (!card || !card.rows[day]) return;

    card.rows[day][field] = value;

    // Instant update for the row total and classes
    const rowTotals = computeRowTotals(card.rows[day]);
    const totalCell = document.getElementById(`totalCell_${day}`);
    if (totalCell) {
      totalCell.textContent = formatHours(rowTotals.totalMinutes, state.settings.format);
      if (rowTotals.totalMinutes > 0) {
        totalCell.classList.add('has-hours');
      } else {
        totalCell.classList.remove('has-hours');
      }
    }

    // Update clamped styling
    if (field === 'amIn') {
      input.classList.toggle('is-clamped', rowTotals.isAmClamped);
    } else if (field === 'pmIn') {
      input.classList.toggle('is-clamped', rowTotals.isPmClamped);
    }

    // Update row warning styles
    const tr = input.closest('tr');
    if (tr) {
      tr.classList.toggle('row-incomplete', rowTotals.isIncomplete);
      tr.classList.toggle('row-has-ot', rowTotals.otMinutes > 0);
    }

    // Update summaries & autosave
    updateSummaries();
    saveState();
  }

  /**
   * Handle blur: Normalizes user entry (e.g. typing "8" becomes "8:00")
   */
  function handleTimeInputBlur(e) {
    const input = e.target;
    const day = parseInt(input.dataset.day, 10);
    const field = input.dataset.field;
    const raw = input.value.trim();

    if (!raw) return;

    const parsed = parseAndNormalizeTime(raw, field);
    if (parsed.display) {
      input.value = parsed.display;
      const card = getActiveCard();
      if (card && card.rows[day]) {
        card.rows[day][field] = parsed.display;
        
        // Re-check clamped status after normalization
        const rowTotals = computeRowTotals(card.rows[day]);
        if (field === 'amIn') {
          input.classList.toggle('is-clamped', rowTotals.isAmClamped);
        } else if (field === 'pmIn') {
          input.classList.toggle('is-clamped', rowTotals.isPmClamped);
        }

        saveState();
      }
    }
  }

  /**
   * Keyboard Navigation inside table inputs:
   * - Enter or Down Arrow moves to the same field in next row
   * - Up Arrow moves to previous row
   * - Tab works naturally
   */
  function handleTimeInputKeydown(e) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const currentDay = parseInt(e.target.dataset.day, 10);
      const field = e.target.dataset.field;
      const nextDay = currentDay + 1;
      if (nextDay <= 31) {
        const nextInput = document.querySelector(`.time-input[data-day="${nextDay}"][data-field="${field}"]`);
        if (nextInput && !nextInput.disabled) {
          nextInput.focus();
          nextInput.select();
        }
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const currentDay = parseInt(e.target.dataset.day, 10);
      const field = e.target.dataset.field;
      const prevDay = currentDay - 1;
      if (prevDay >= 1) {
        const prevInput = document.querySelector(`.time-input[data-day="${prevDay}"][data-field="${field}"]`);
        if (prevInput && !prevInput.disabled) {
          prevInput.focus();
          prevInput.select();
        }
      }
    }
  }

  /**
   * Update all calculation summaries (active card ribbon, footer, grand totals, and inline OJT goal progression)
   */
  function updateSummaries() {
    const card = getActiveCard();
    if (!card) return;

    const totals = computeCardTotals(card);
    const grand = computeGrandTotals();

    // 1. Live Ribbon on active paper card
    const cardRegularHours = document.getElementById('cardRegularHours');
    const cardOvertimeHours = document.getElementById('cardOvertimeHours');
    const cardTotalHours = document.getElementById('cardTotalHours');
    const cardDaysLogged = document.getElementById('cardDaysLogged');

    if (cardRegularHours) cardRegularHours.textContent = formatHours(totals.regularMinutes, state.settings.format);
    if (cardOvertimeHours) cardOvertimeHours.textContent = formatHours(totals.otMinutes, state.settings.format);
    if (cardTotalHours) cardTotalHours.textContent = formatHours(totals.totalMinutes, state.settings.format);
    if (cardDaysLogged) cardDaysLogged.textContent = `${totals.daysLogged} / ${totals.daysInMonth}`;

    // 2. Table Footer Totals
    const footOvertimeTotal = document.getElementById('footOvertimeTotal');
    const footGrandTotal = document.getElementById('footGrandTotal');

    if (footOvertimeTotal) footOvertimeTotal.textContent = formatHours(totals.otMinutes, state.settings.format, true);
    if (footGrandTotal) footGrandTotal.textContent = formatHours(totals.totalMinutes, state.settings.format, true);

    // 3. Top Header Target Tracker Widget (Inline OJT Goal & Progress)
    const grandTotalPill = document.getElementById('grandTotalPill');
    const inlineTargetHours = document.getElementById('inlineTargetHours');
    const grandProgressBar = document.getElementById('grandProgressBar');
    const targetPercentText = document.getElementById('targetPercentText');
    const targetRemainingText = document.getElementById('targetRemainingText');

    if (grandTotalPill) grandTotalPill.textContent = formatHours(grand.grandTotalMinutes, 'decimal', true);
    if (inlineTargetHours && document.activeElement !== inlineTargetHours) {
      inlineTargetHours.value = state.settings.targetHours || 300;
    }
    if (grandProgressBar) grandProgressBar.style.width = `${grand.progressPercent}%`;
    if (targetPercentText) targetPercentText.textContent = `${grand.progressPercent}% Completed`;
    
    if (targetRemainingText) {
      const remainingMinutes = Math.max(0, ((state.settings.targetHours || 300) * 60) - grand.grandTotalMinutes);
      targetRemainingText.textContent = remainingMinutes > 0 
        ? `${(remainingMinutes / 60).toFixed(2)} hrs remaining` 
        : 'Goal Achieved! 🎉';
    }

    // 4. Grand Summary Section
    const dashTotalCards = document.getElementById('dashTotalCards');
    const dashMonthRange = document.getElementById('dashMonthRange');
    const dashTotalRegular = document.getElementById('dashTotalRegular');
    const dashTotalOvertime = document.getElementById('dashTotalOvertime');
    const dashTotalHours = document.getElementById('dashTotalHours');
    const dashTargetProgressText = document.getElementById('dashTargetProgressText');

    if (dashTotalCards) dashTotalCards.textContent = state.cards.length;
    if (dashMonthRange) dashMonthRange.textContent = `${state.cards.length} ${state.cards.length === 1 ? 'Month card' : 'Month cards'} recorded`;
    if (dashTotalRegular) dashTotalRegular.textContent = formatHours(grand.grandRegularMinutes, state.settings.format, true);
    if (dashTotalOvertime) dashTotalOvertime.textContent = formatHours(grand.grandOtMinutes, state.settings.format, true);
    if (dashTotalHours) dashTotalHours.textContent = formatHours(grand.grandTotalMinutes, state.settings.format, true);
    if (dashTargetProgressText) {
      dashTargetProgressText.textContent = `${grand.progressPercent}% of target (${state.settings.targetHours}h)`;
    }

    // 5. Grand Summary Table (All cards overview)
    renderGrandSummaryTable();
  }

  /**
   * Render the summary table of all cards
   */
  function renderGrandSummaryTable() {
    const tbody = document.getElementById('cardsSummaryTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    state.cards.forEach((card, index) => {
      const totals = computeCardTotals(card);
      let monthLabel = `Month #${index + 1}`;
      if (card.monthYear) {
        const [y, m] = card.monthYear.split('-');
        if (y && m) {
          const date = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
          monthLabel = date.toLocaleString('default', { month: 'long', year: 'numeric' });
        }
      }

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <div class="table-card-title">${monthLabel}</div>
          <div class="table-card-period">Time Card #${index + 1}</div>
        </td>
        <td><strong>${totals.daysLogged}</strong> / ${totals.daysInMonth} days</td>
        <td class="text-primary font-mono">${formatHours(totals.regularMinutes, state.settings.format)}</td>
        <td class="text-ot font-mono">${formatHours(totals.otMinutes, state.settings.format)}</td>
        <td><strong class="text-total font-mono">${formatHours(totals.totalMinutes, state.settings.format, true)}</strong></td>
        <td class="text-right">
          <div class="btn-group" style="justify-content: flex-end;">
            <button class="btn btn-outline btn-sm btn-view-card" data-id="${card.id}">View Card</button>
            ${state.cards.length > 1 ? `<button class="btn btn-outline btn-sm text-danger btn-delete-card" data-id="${card.id}">Delete</button>` : ''}
          </div>
        </td>
      `;

      tr.querySelector('.btn-view-card').addEventListener('click', () => {
        selectCard(card.id);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      const delBtn = tr.querySelector('.btn-delete-card');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          deleteCard(card.id);
        });
      }

      tbody.appendChild(tr);
    });
  }

  /* ==========================================================================
     Actions: Card Management
     ========================================================================== */

  function selectCard(cardId) {
    if (state.activeCardId === cardId) return;
    state.activeCardId = cardId;
    renderTabs();
    renderActiveCard();
    saveState();
  }

  function addNewCard() {
    const current = getActiveCard();
    let nextMonthYear = '';

    if (current && current.monthYear) {
      const [yStr, mStr] = current.monthYear.split('-');
      let y = parseInt(yStr, 10);
      let m = parseInt(mStr, 10) + 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      nextMonthYear = `${y}-${String(m).padStart(2, '0')}`;
    }

    const newCard = createTimeCard({
      monthYear: nextMonthYear
    });

    state.cards.push(newCard);
    state.activeCardId = newCard.id;

    renderTabs();
    renderActiveCard();
    saveState();
    showToast(`Added new Month Card`, 'success');
  }

  function deleteCard(cardId) {
    if (state.cards.length <= 1) {
      showToast('You must keep at least one Time Card.', 'warning');
      return;
    }

    const targetCard = state.cards.find(c => c.id === cardId);
    let cardTitle = 'this card';
    if (targetCard && targetCard.monthYear) {
      const [y, m] = targetCard.monthYear.split('-');
      if (y && m) {
        cardTitle = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1).toLocaleString('default', { month: 'long', year: 'numeric' });
      }
    }

    if (!confirm(`Are you sure you want to delete ${cardTitle}? All entered hours for this period will be lost.`)) {
      return;
    }

    state.cards = state.cards.filter(c => c.id !== cardId);
    if (state.activeCardId === cardId) {
      state.activeCardId = state.cards[0].id;
    }

    renderTabs();
    renderActiveCard();
    saveState();
    showToast(`Deleted ${cardTitle}.`, 'success');
  }

  /* ==========================================================================
     Actions: Time Editing & Autofill
     ========================================================================== */

  /**
   * Fill standard 8-hour workday (8-12 and 1-5) for a single day
   */
  function fillStandardDay(day) {
    const card = getActiveCard();
    if (!card || !card.rows[day]) return;

    card.rows[day].amIn = '8:00';
    card.rows[day].amOut = '12:00';
    card.rows[day].pmIn = '1:00';
    card.rows[day].pmOut = '5:00';

    renderActiveCard();
    saveState();
    showToast(`Filled Day ${day} with standard 8 hours.`, 'success');
  }

  /**
   * Clear all time entries for a single day
   */
  function clearDayRow(day) {
    const card = getActiveCard();
    if (!card || !card.rows[day]) return;

    card.rows[day].amIn = '';
    card.rows[day].amOut = '';
    card.rows[day].pmIn = '';
    card.rows[day].pmOut = '';
    card.rows[day].otIn = '';
    card.rows[day].otOut = '';

    renderActiveCard();
    saveState();
  }

  /**
   * Quick fill standard hours (8-12 / 1-5) on all weekdays of the active month
   */
  function quickFillWeekdays() {
    const card = getActiveCard();
    if (!card) return;

    let year = null, month = null;
    if (card.monthYear) {
      const parts = card.monthYear.split('-');
      if (parts.length === 2) {
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10);
      }
    }

    if (!year || !month) {
      showToast('Please select "For the Month Of" in the card header first.', 'warning');
      return;
    }

    const daysInMonth = getDaysInMonth(year, month);
    let filledCount = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      if (!isWeekendDay(year, month, day)) {
        card.rows[day].amIn = '8:00';
        card.rows[day].amOut = '12:00';
        card.rows[day].pmIn = '1:00';
        card.rows[day].pmOut = '5:00';
        filledCount++;
      }
    }

    renderActiveCard();
    saveState();
    showToast(`Quick-filled ${filledCount} weekdays (8:00 - 12:00 | 1:00 - 5:00).`, 'success');
  }

  /**
   * Clear all time entries on the current card
   */
  function clearCurrentCardTimes() {
    const card = getActiveCard();
    if (!card) return;

    if (!confirm('Are you sure you want to clear ALL time entries on this card?')) {
      return;
    }

    for (let day = 1; day <= 31; day++) {
      card.rows[day] = {
        amIn: '',
        amOut: '',
        pmIn: '',
        pmOut: '',
        otIn: '',
        otOut: '',
        note: ''
      };
    }

    renderActiveCard();
    saveState();
    showToast('All times on this card have been cleared.', 'success');
  }

  /**
   * Apply custom schedule range from modal
   */
  function applyFillRange() {
    const card = getActiveCard();
    if (!card) return;

    const fromDay = parseInt(document.getElementById('fillFromDay').value, 10) || 1;
    const toDay = parseInt(document.getElementById('fillToDay').value, 10) || 31;
    const weekdaysOnly = document.getElementById('fillWeekdaysOnly').checked;
    const includeSaturdays = document.getElementById('fillSaturdays').checked;
    const overwrite = document.getElementById('fillOverwrite').checked;

    const amInRaw = document.getElementById('fillAmIn').value;
    const amOutRaw = document.getElementById('fillAmOut').value;
    const pmInRaw = document.getElementById('fillPmIn').value;
    const pmOutRaw = document.getElementById('fillPmOut').value;

    const amIn = parseAndNormalizeTime(amInRaw, 'amIn').display;
    const amOut = parseAndNormalizeTime(amOutRaw, 'amOut').display;
    const pmIn = parseAndNormalizeTime(pmInRaw, 'pmIn').display;
    const pmOut = parseAndNormalizeTime(pmOutRaw, 'pmOut').display;

    let year = null, month = null;
    if (card.monthYear) {
      const parts = card.monthYear.split('-');
      if (parts.length === 2) {
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10);
      }
    }

    const daysInMonth = year && month ? getDaysInMonth(year, month) : 31;
    const start = Math.max(1, Math.min(fromDay, toDay));
    const end = Math.min(daysInMonth, Math.max(fromDay, toDay));

    let appliedCount = 0;

    for (let d = start; d <= end; d++) {
      let allow = true;

      if (year && month) {
        const date = new Date(year, month - 1, d);
        const dow = date.getDay(); // 0=Sun, 6=Sat

        if (weekdaysOnly && (dow === 0 || dow === 6)) {
          if (!(includeSaturdays && dow === 6)) {
            allow = false;
          }
        }
      }

      if (allow) {
        const row = card.rows[d];
        const hasExisting = row.amIn || row.amOut || row.pmIn || row.pmOut;

        if (!hasExisting || overwrite) {
          row.amIn = amIn;
          row.amOut = amOut;
          row.pmIn = pmIn;
          row.pmOut = pmOut;
          appliedCount++;
        }
      }
    }

    closeModal('modalFillRange');
    renderActiveCard();
    saveState();
    showToast(`Applied schedule to ${appliedCount} days.`, 'success');
  }

  /* ==========================================================================
     Export & Print
     ========================================================================== */

  /**
   * Export active card or all cards to CSV
   */
  function exportToCsv() {
    const card = getActiveCard();
    if (!card) return;

    let year = null, month = null, monthName = 'Month';
    if (card.monthYear) {
      const parts = card.monthYear.split('-');
      if (parts.length === 2) {
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10);
        const date = new Date(year, month - 1, 1);
        monthName = date.toLocaleString('default', { month: 'long', year: 'numeric' });
      }
    }

    const totals = computeCardTotals(card);

    let csv = '';
    // Header information
    csv += `"DAILY TIME RECORD"\r\n`;
    csv += `"For the Month of","${monthName}"\r\n\r\n`;

    // Table Columns
    csv += `"Day","DOW","A.M. In","A.M. Out","P.M. In","P.M. Out","Overtime In","Overtime Out","Regular Hours","Overtime Hours","Daily Total Hours"\r\n`;

    const daysInMonth = year && month ? getDaysInMonth(year, month) : 31;

    for (let day = 1; day <= daysInMonth; day++) {
      const row = card.rows[day] || {};
      const dow = year && month ? getDayOfWeek(year, month, day) : '';
      const rowTotals = computeRowTotals(row);

      const regHours = (rowTotals.regularMinutes / 60).toFixed(2);
      const otHours = (rowTotals.otMinutes / 60).toFixed(2);
      const totHours = (rowTotals.totalMinutes / 60).toFixed(2);

      csv += `"${day}","${dow}","${row.amIn || ''}","${row.amOut || ''}","${row.pmIn || ''}","${row.pmOut || ''}","${row.otIn || ''}","${row.otOut || ''}","${regHours}","${otHours}","${totHours}"\r\n`;
    }

    // Totals Row
    csv += `\r\n`;
    csv += `"MONTH TOTALS","","","","","","","","${(totals.regularMinutes / 60).toFixed(2)}","${(totals.otMinutes / 60).toFixed(2)}","${(totals.totalMinutes / 60).toFixed(2)}"\r\n`;
    csv += `"Days Logged","${totals.daysLogged} of ${totals.daysInMonth} days"\r\n`;

    // Download CSV file
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeMonth = (card.monthYear || 'Month').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.href = url;
    a.download = `DTR_${safeMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Exported DTR to CSV successfully.', 'success');
  }

  /**
   * Export all data as JSON
   */
  function exportToJson() {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(state, null, 2));
    const a = document.createElement('a');
    a.setAttribute('href', dataStr);
    a.setAttribute('download', `DTR_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('Backup JSON downloaded.', 'success');
  }

  /**
   * Import data from JSON file
   */
  function importFromJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const parsed = JSON.parse(e.target.result);
        if (parsed && Array.isArray(parsed.cards) && parsed.cards.length > 0) {
          state = parsed;
          if (!state.activeCardId) {
            state.activeCardId = state.cards[0].id;
          }
          applyTheme(state.settings.theme);
          renderTabs();
          renderActiveCard();
          saveState();
          closeModal('modalSettings');
          showToast('Data successfully restored from backup!', 'success');
        } else {
          showToast('Invalid backup file structure.', 'danger');
        }
      } catch (err) {
        console.error(err);
        showToast('Error parsing backup JSON file.', 'danger');
      }
    };
    reader.readAsText(file);
  }

  /* ==========================================================================
     Theme & Display Settings
     ========================================================================== */

  function applyTheme(themeName) {
    document.body.classList.remove('theme-manila', 'theme-white', 'theme-dark');
    document.body.classList.add(themeName);
    state.settings.theme = themeName;

    document.querySelectorAll('.theme-option').forEach(opt => {
      if (opt.dataset.theme === themeName) {
        opt.classList.add('active');
      } else {
        opt.classList.remove('active');
      }
    });

    saveState();
  }

  function setHourFormat(format) {
    state.settings.format = format;
    document.querySelectorAll('.format-toggle .toggle-opt').forEach(opt => {
      if (opt.dataset.format === format) {
        opt.classList.add('active');
      } else {
        opt.classList.remove('active');
      }
    });

    renderActiveCard();
    saveState();
  }

  /* ==========================================================================
     Modal & Toast Utilities
     ========================================================================== */

  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.style.display = 'flex';
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.style.display = 'none';
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.25s ease';
      setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 250);
    }, 3200);
  }

  /* ==========================================================================
     Global Event Listeners Initialization
     ========================================================================== */

  function initEventListeners() {
    // Top Bar Action Buttons
    document.getElementById('btnNewCard').addEventListener('click', addNewCard);
    document.getElementById('btnExportCsv').addEventListener('click', exportToCsv);
    document.getElementById('btnPrintCard').addEventListener('click', () => window.print());
    document.getElementById('btnSettings').addEventListener('click', () => openModal('modalSettings'));

    // Inline OJT Target Hours (Directly editable right beside the goal progression)
    const inlineTargetHours = document.getElementById('inlineTargetHours');
    if (inlineTargetHours) {
      inlineTargetHours.value = state.settings.targetHours || 300;
      const handleTargetHoursChange = (e) => {
        const val = parseInt(e.target.value, 10);
        state.settings.targetHours = !isNaN(val) && val > 0 ? val : 300;
        updateSummaries();
        saveState();
      };
      inlineTargetHours.addEventListener('input', handleTargetHoursChange);
      inlineTargetHours.addEventListener('change', handleTargetHoursChange);
    }

    // Adjust OJT Target button in dashboard scrolls up and focuses the inline goal
    const btnTargetSettings = document.getElementById('btnTargetSettings');
    if (btnTargetSettings) {
      btnTargetSettings.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => {
          if (inlineTargetHours) {
            inlineTargetHours.focus();
            inlineTargetHours.select();
          }
        }, 200);
      });
    }

    // Cut-Off Controls in Toolbar
    const chkCutoffEnabled = document.getElementById('chkCutoffEnabled');
    const cutoffTimesWrap = document.getElementById('cutoffTimesWrap');
    const cutoffAmInput = document.getElementById('cutoffAmInput');
    const cutoffPmInput = document.getElementById('cutoffPmInput');

    if (chkCutoffEnabled) {
      chkCutoffEnabled.checked = state.settings.cutoff ? state.settings.cutoff.enabled : true;
      if (cutoffTimesWrap) {
        cutoffTimesWrap.classList.toggle('disabled', !chkCutoffEnabled.checked);
      }
      chkCutoffEnabled.addEventListener('change', (e) => {
        if (!state.settings.cutoff) {
          state.settings.cutoff = { enabled: true, amStart: '7:00', pmStart: '1:00' };
        }
        state.settings.cutoff.enabled = e.target.checked;
        if (cutoffTimesWrap) {
          cutoffTimesWrap.classList.toggle('disabled', !e.target.checked);
        }
        renderActiveCard();
        saveState();
        showToast(e.target.checked ? 'Start Cut-Off enabled.' : 'Start Cut-Off disabled.', 'info');
      });
    }

    if (cutoffAmInput) {
      cutoffAmInput.value = (state.settings.cutoff && state.settings.cutoff.amStart) || '7:00';
      const handleCutoffAm = (e) => {
        if (!state.settings.cutoff) {
          state.settings.cutoff = { enabled: true, amStart: '7:00', pmStart: '1:00' };
        }
        state.settings.cutoff.amStart = e.target.value.trim() || '7:00';
        renderActiveCard();
        saveState();
      };
      cutoffAmInput.addEventListener('input', handleCutoffAm);
      cutoffAmInput.addEventListener('blur', (e) => {
        const parsed = parseAndNormalizeTime(e.target.value, 'amIn');
        if (parsed.display) {
          e.target.value = parsed.display;
          state.settings.cutoff.amStart = parsed.display;
          renderActiveCard();
          saveState();
        }
      });
    }

    if (cutoffPmInput) {
      cutoffPmInput.value = (state.settings.cutoff && state.settings.cutoff.pmStart) || '1:00';
      const handleCutoffPm = (e) => {
        if (!state.settings.cutoff) {
          state.settings.cutoff = { enabled: true, amStart: '7:00', pmStart: '1:00' };
        }
        state.settings.cutoff.pmStart = e.target.value.trim() || '1:00';
        renderActiveCard();
        saveState();
      };
      cutoffPmInput.addEventListener('input', handleCutoffPm);
      cutoffPmInput.addEventListener('blur', (e) => {
        const parsed = parseAndNormalizeTime(e.target.value, 'pmIn');
        if (parsed.display) {
          e.target.value = parsed.display;
          state.settings.cutoff.pmStart = parsed.display;
          renderActiveCard();
          saveState();
        }
      });
    }

    // Card Toolbar Actions
    document.getElementById('btnQuickFill').addEventListener('click', quickFillWeekdays);
    document.getElementById('btnCustomFill').addEventListener('click', () => openModal('modalFillRange'));
    document.getElementById('btnClearTimes').addEventListener('click', clearCurrentCardTimes);

    // Format Toggles
    document.getElementById('btnFmtDecimal').addEventListener('click', () => setHourFormat('decimal'));
    document.getElementById('btnFmtHhMm').addEventListener('click', () => setHourFormat('hhmm'));

    // Month Selector Change
    const inputMonthYear = document.getElementById('inputMonthYear');
    if (inputMonthYear) {
      inputMonthYear.addEventListener('change', (e) => {
        const card = getActiveCard();
        if (card) {
          card.monthYear = e.target.value;
          renderTabs();
          renderActiveCard();
          saveState();
        }
      });
    }

    // Custom Fill Modal Apply
    document.getElementById('btnApplyFillRange').addEventListener('click', applyFillRange);

    // Settings Theme Selection
    document.querySelectorAll('.theme-option').forEach(btn => {
      btn.addEventListener('click', () => {
        applyTheme(btn.dataset.theme);
      });
    });

    // JSON Backup & Restore
    document.getElementById('btnExportJson').addEventListener('click', exportToJson);
    const inputImportJson = document.getElementById('inputImportJson');
    if (inputImportJson) {
      inputImportJson.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          importFromJson(e.target.files[0]);
        }
      });
    }

    // Reset All Data
    document.getElementById('btnResetAllData').addEventListener('click', () => {
      if (confirm('CRITICAL: Are you sure you want to completely erase ALL time cards and settings? This cannot be undone.')) {
        localStorage.removeItem(STORAGE_KEY);
        const sample = createInitialSampleCard();
        state.cards = [sample];
        state.activeCardId = sample.id;
        state.settings.theme = 'theme-manila';
        state.settings.format = 'decimal';
        state.settings.targetHours = 300;
        state.settings.cutoff = { enabled: true, amStart: '7:00', pmStart: '1:00' };
        applyTheme(state.settings.theme);
        setHourFormat(state.settings.format);
        renderTabs();
        renderActiveCard();
        saveState();
        closeModal('modalSettings');
        showToast('All records have been reset to default.', 'warning');
      }
    });

    // Modal Close Buttons (data-close)
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        const modalId = btn.getAttribute('data-close');
        closeModal(modalId);
      });
    });

    // Close modals on click outside dialog
    document.querySelectorAll('.modal-backdrop').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.style.display = 'none';
        }
      });
    });

    // Close modals on Escape key
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop').forEach(m => m.style.display = 'none');
      }
    });
  }

  /* ==========================================================================
     Application Bootstrap
     ========================================================================== */

  function init() {
    loadState();
    applyTheme(state.settings.theme || 'theme-manila');
    setHourFormat(state.settings.format || 'decimal');
    renderTabs();
    renderActiveCard();
    initEventListeners();
  }

  // Run on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();

(() => {
  if (globalThis.__DG_TRADE_UI__) {
    return;
  }

  const STYLE_ID = 'dg-ta-styles';
  const PANEL_ID = 'dgTradeAnalyzer';

  const FALLBACK = {
    localeTag: 'en-US',
    taTitle: 'Trade Analyzer & L or W',
    taDraftTitle: 'Live Draft Trade Analyzer',
    taLoading: 'Analyzing cards, odds, AREDL points, and collection impact...',
    taError: 'Could not analyze this trade ({detail}).',
    taRetryBtn: 'Re-analyze',
    taEmptyDraft: 'Pick cards on either side to see live L or W analysis.',
    taMeterLabel: 'Fairness meter ({pct}/100)',
    taBlockedOneSidedBadge: 'BLOCKED BY 50% RULE',
  };

  let enabled = true;
  let stringsCache = null;
  let routeObserver = null;
  let observedMain = null;
  let mainObserver = null;
  let observedTray = null;
  let trayObserver = null;
  let draftDebounceTimer = null;
  let activeRunSeq = 0;
  let lastDraftSignature = '';
  let detailsOpenState = true;

  function str(key, vars) {
    const raw = (stringsCache && stringsCache[key]) || FALLBACK[key] || key;
    if (!vars || typeof raw !== 'string') return raw;
    return raw.replace(/\{(\w+)\}/g, (_, k) =>
      vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
    );
  }

  function fmtNum(val, maxFrac = 0) {
    const tag = (stringsCache && stringsCache.localeTag) || FALLBACK.localeTag;
    const n = Number(val ?? 0);
    if (!Number.isFinite(n)) return '-';
    return n.toLocaleString(tag, { maximumFractionDigits: maxFrac });
  }

  function fmtSigned(val, maxFrac = 0) {
    const n = Number(val ?? 0);
    if (!Number.isFinite(n) || n === 0) return '±0';
    return n > 0 ? `+${fmtNum(n, maxFrac)}` : `-${fmtNum(Math.abs(n), maxFrac)}`;
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null) continue;
      if (key === 'className') node.className = val;
      else if (key === 'textContent') node.textContent = val;
      else if (key === 'dataset' && typeof val === 'object') {
        Object.assign(node.dataset, val);
      } else if (key in node && key !== 'list' && key !== 'type') {
        node[key] = val;
      } else {
        node.setAttribute(key, String(val));
      }
    }
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child !== null && child !== undefined) {
        node.append(child);
      }
    }
    return node;
  }

  function parseRoute() {
    const hash = location.hash || '';
    const detailMatch = /^#\/trade\/(\d+)(?:[?/]|$)/.exec(hash);
    if (detailMatch) {
      return { kind: 'detail', tradeId: detailMatch[1], key: `detail:${detailMatch[1]}` };
    }
    const newMatch = /^#\/trade\/new\/([^/?#]+)/.exec(hash);
    if (newMatch) {
      return {
        kind: 'draft',
        username: decodeURIComponent(newMatch[1]),
        key: `draft:${newMatch[1]}`,
      };
    }
    return null;
  }

  function getActiveMain() {
    return document.querySelector('main#main:not([inert])') || document.getElementById('main');
  }

  function removePanel() {
    const existing = document.getElementById(PANEL_ID);
    if (existing) {
      existing.remove();
    }
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .dg-ta-panel {
        display: flex;
        flex-direction: column;
        gap: 14px;
        border: 1px solid rgba(255, 77, 94, 0.28);
        background:
          radial-gradient(90% 45% at 100% 0%, rgba(255, 77, 94, 0.08), transparent 65%),
          var(--panel, rgba(22, 22, 30, 0.85));
      }

      .dg-ta-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .dg-ta-title-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .dg-ta-title {
        margin: 0;
        font-size: 1.08rem;
        font-weight: 800;
        letter-spacing: -0.01em;
      }

      .dg-ta-verdict-box {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 14px;
        align-items: center;
        padding: 12px 14px;
        border-radius: 12px;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.08));
        background: rgba(0, 0, 0, 0.28);
      }

      .dg-ta-verdict-box[data-tone="win"] {
        border-color: rgba(74, 222, 128, 0.42);
        background: rgba(74, 222, 128, 0.09);
      }

      .dg-ta-verdict-box[data-tone="loss"] {
        border-color: rgba(248, 113, 113, 0.45);
        background: rgba(248, 113, 113, 0.1);
      }

      .dg-ta-verdict-box[data-tone="fair"] {
        border-color: rgba(251, 191, 36, 0.38);
        background: rgba(251, 191, 36, 0.08);
      }

      .dg-ta-verdict-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 108px;
        padding: 8px 14px;
        border-radius: 10px;
        font-size: 1.15rem;
        font-weight: 900;
        letter-spacing: 0.03em;
        background: rgba(255, 255, 255, 0.08);
        color: var(--text, #eceefa);
        border: 1px solid currentColor;
      }

      .dg-ta-verdict-box[data-tone="win"] .dg-ta-verdict-pill {
        color: var(--ok, #4ade80);
        background: rgba(74, 222, 128, 0.15);
      }

      .dg-ta-verdict-box[data-tone="loss"] .dg-ta-verdict-pill {
        color: var(--danger, #f87171);
        background: rgba(248, 113, 113, 0.16);
      }

      .dg-ta-verdict-box[data-tone="fair"] .dg-ta-verdict-pill {
        color: var(--gold, #fbbf24);
        background: rgba(251, 191, 36, 0.14);
      }

      .dg-ta-verdict-meta {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }

      .dg-ta-verdict-desc {
        margin: 0;
        font-size: 0.92rem;
        font-weight: 600;
      }

      .dg-ta-meter-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 0.78rem;
        color: var(--muted, #a2a8c3);
      }

      .dg-ta-meter-track {
        position: relative;
        flex: 1;
        min-width: 160px;
        max-width: 340px;
        height: 8px;
        border-radius: 999px;
        background: linear-gradient(90deg, rgba(248, 113, 113, 0.35), rgba(251, 191, 36, 0.25) 50%, rgba(74, 222, 128, 0.35));
        overflow: hidden;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.1));
      }

      .dg-ta-meter-mid {
        position: absolute;
        left: 50%;
        top: 0;
        bottom: 0;
        width: 2px;
        transform: translateX(-50%);
        background: rgba(255, 255, 255, 0.45);
      }

      .dg-ta-meter-marker {
        position: absolute;
        top: -2px;
        bottom: -2px;
        width: 6px;
        border-radius: 999px;
        transform: translateX(-50%);
        background: #ffffff;
        box-shadow: 0 0 6px rgba(255, 255, 255, 0.8);
      }

      .dg-ta-blocked-chip {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 6px;
        font-size: 0.72rem;
        font-weight: 800;
        color: var(--danger, #f87171);
        background: rgba(248, 113, 113, 0.16);
        border: 1px solid rgba(248, 113, 113, 0.4);
      }

      .dg-ta-alerts {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .dg-ta-alert {
        padding: 7px 11px;
        border-radius: 8px;
        font-size: 0.84rem;
        border-left: 3px solid var(--muted, #a2a8c3);
        background: rgba(0, 0, 0, 0.22);
      }

      .dg-ta-alert[data-severity="danger"] {
        border-left-color: var(--danger, #f87171);
        color: #fecaca;
        background: rgba(248, 113, 113, 0.12);
      }

      .dg-ta-alert[data-severity="warn"] {
        border-left-color: var(--gold, #fbbf24);
        color: #fde68a;
        background: rgba(251, 191, 36, 0.1);
      }

      .dg-ta-alert[data-severity="good"] {
        border-left-color: var(--ok, #4ade80);
        color: #bbf7d0;
        background: rgba(74, 222, 128, 0.1);
      }

      .dg-ta-alert[data-severity="info"] {
        border-left-color: #60a5fa;
        color: #bfdbfe;
        background: rgba(96, 165, 250, 0.1);
      }

      .dg-ta-metrics {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 10px;
      }

      .dg-ta-metric {
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.08));
        background: rgba(0, 0, 0, 0.24);
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-variant-numeric: tabular-nums;
      }

      .dg-ta-metric-label {
        font-size: 0.72rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--muted, #a2a8c3);
        font-weight: 700;
      }

      .dg-ta-metric-main {
        font-size: 1.06rem;
        font-weight: 800;
      }

      .dg-ta-metric-sub {
        font-size: 0.78rem;
        color: var(--muted, #a2a8c3);
      }

      .dg-ta-pos { color: var(--ok, #4ade80); }
      .dg-ta-neg { color: var(--danger, #f87171); }
      .dg-ta-neu { color: var(--gold, #fbbf24); }

      .dg-ta-pillars {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
        gap: 8px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.08));
        background: rgba(0, 0, 0, 0.18);
      }

      .dg-ta-pillar {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 0.8rem;
      }

      .dg-ta-pillar-head {
        display: flex;
        justify-content: space-between;
        gap: 6px;
        font-variant-numeric: tabular-nums;
      }

      .dg-ta-pillar-bar {
        position: relative;
        height: 5px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        overflow: hidden;
      }

      .dg-ta-pillar-fill {
        height: 100%;
        border-radius: 999px;
      }

      .dg-ta-details summary {
        cursor: pointer;
        font-weight: 700;
        font-size: 0.9rem;
        padding: 6px 0;
        color: var(--text, #eceefa);
      }

      .dg-ta-details summary:focus-visible,
      .dg-ta-table-scroll:focus-visible,
      .dg-ta-panel button:focus-visible {
        outline: 2px solid #ff4d5e;
        outline-offset: 2px;
      }

      .dg-ta-tables {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 8px;
      }

      @media (max-width: 900px) {
        .dg-ta-tables {
          grid-template-columns: 1fr;
        }
        .dg-ta-verdict-box {
          grid-template-columns: 1fr;
        }
      }

      .dg-ta-side-box {
        border: 1px solid var(--line, rgba(255, 255, 255, 0.08));
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.22);
        padding: 10px;
        min-width: 0;
      }

      .dg-ta-side-box h3 {
        margin: 0 0 8px;
        font-size: 0.92rem;
        display: flex;
        justify-content: space-between;
        gap: 8px;
      }

      .dg-ta-table-scroll {
        overflow-x: auto;
      }

      .dg-ta-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
        font-variant-numeric: tabular-nums;
      }

      .dg-ta-table th,
      .dg-ta-table td {
        padding: 6px 6px;
        text-align: left;
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.06));
        vertical-align: top;
      }

      .dg-ta-table th {
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted, #a2a8c3);
        white-space: nowrap;
      }

      .dg-ta-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 3px;
      }

      .dg-ta-chip {
        display: inline-block;
        padding: 1px 5px;
        border-radius: 4px;
        font-size: 0.68rem;
        font-weight: 800;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.14));
        background: rgba(255, 255, 255, 0.05);
      }

      .dg-ta-chip[data-kind="new"] { color: var(--ok, #4ade80); border-color: rgba(74, 222, 128, 0.4); }
      .dg-ta-chip[data-kind="warn"] { color: var(--gold, #fbbf24); border-color: rgba(251, 191, 36, 0.4); }
      .dg-ta-chip[data-kind="danger"] { color: var(--danger, #f87171); border-color: rgba(248, 113, 113, 0.4); }
      .dg-ta-chip[data-kind="holo"] {
        background: linear-gradient(90deg, #f0abfc, #93c5fd, #86efac);
        color: #111;
        border-color: transparent;
      }

      .dg-ta-visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    `;
    (document.head || document.documentElement).append(style);
  }

  function toneFromVerdict(code) {
    if (code === 'BIG_W' || code === 'W' || code === 'SLIGHT_W') return 'win';
    if (code === 'BIG_L' || code === 'L' || code === 'SLIGHT_L') return 'loss';
    return 'fair';
  }

  function deltaClass(num) {
    if (num > 0) return 'dg-ta-pos';
    if (num < 0) return 'dg-ta-neg';
    return 'dg-ta-neu';
  }

  function renderAlertMessage(alert) {
    return str(`taAlert${alert.code}`, alert);
  }

  function formatScarcitySub(giveRolls, getRolls) {
    if (giveRolls === null || getRolls === null) {
      return str('taScarcityNa');
    }
    if (getRolls > giveRolls && giveRolls > 0) {
      return str('taScarcityRatioHigher', { ratio: (getRolls / giveRolls).toFixed(1) });
    }
    if (giveRolls > getRolls && getRolls > 0) {
      return str('taScarcityRatioLower', { ratio: (giveRolls / getRolls).toFixed(1) });
    }
    return str('taScarcityBalanced');
  }

  function buildCardTable(cards, sideLabel, totalCopies) {
    const box = el('div', { className: 'dg-ta-side-box' });
    box.append(
      el('h3', {}, [
        el('span', { textContent: sideLabel }),
        el('span', { className: 'muted', textContent: str('taCopiesBadge', { count: totalCopies }) }),
      ])
    );

    if (!cards || cards.length === 0) {
      box.append(el('p', { className: 'muted small', textContent: str('taEmptySide') }));
      return box;
    }

    const scroller = el('div', { className: 'dg-ta-table-scroll', tabindex: 0 });
    const table = el('table', { className: 'dg-ta-table' });
    table.append(el('caption', { className: 'dg-ta-visually-hidden', textContent: sideLabel }));

    table.append(
      el('thead', {}, [
        el('tr', {}, [
          el('th', { scope: 'col', textContent: str('taColCard') }),
          el('th', { scope: 'col', textContent: str('taColValue') }),
          el('th', { scope: 'col', textContent: str('taColScoreDelta') }),
          el('th', { scope: 'col', textContent: str('taColOdds') }),
          el('th', { scope: 'col', textContent: str('taColAredl') }),
          el('th', { scope: 'col', textContent: str('taColStatus') }),
        ]),
      ])
    );

    const tbody = el('tbody');
    for (const c of cards) {
      const tierLower = String(c.tier || 'common').toLowerCase();
      const cardMeta = el('div', { className: 'dg-ta-chips' }, [
        el('span', {
          className: `tier-text t-${tierLower}`,
          textContent: String(c.tier || '').toUpperCase(),
        }),
        c.holo ? el('span', { className: 'dg-ta-chip', dataset: { kind: 'holo' }, textContent: 'HOLO' }) : null,
        c.count > 1 ? el('span', { className: 'dg-ta-chip', textContent: `×${c.count}` }) : null,
        c.rankMomentum && c.rankMomentum.delta !== 0
          ? el('span', {
              className: 'dg-ta-chip',
              dataset: { kind: c.rankMomentum.delta > 0 ? 'new' : 'warn' },
              textContent:
                c.rankMomentum.delta > 0
                  ? str('taRankClimb', { delta: c.rankMomentum.delta })
                  : str('taRankDrop', { delta: Math.abs(c.rankMomentum.delta) }),
            })
          : null,
      ]);

      const cardCell = el('td', {}, [
        el('strong', {
          textContent: `${c.isLimited || c.rank === null ? '#-' : `#${c.rank}`} ${c.name}`,
        }),
        cardMeta,
      ]);

      const valueCell = el('td', { textContent: fmtNum(c.totalMarketValue) });
      const scoreCell = el('td', {
        className: deltaClass(c.scoreDelta),
        textContent: fmtSigned(c.scoreDelta),
      });

      const oddsNodes = [];
      if (c.nonDroppable) {
        oddsNodes.push(el('span', { className: 'muted', textContent: str('taNotDroppable') }));
      } else if (c.oneInCardRolls !== null) {
        oddsNodes.push(el('div', { textContent: str('taOddsPerCard', { rolls: fmtNum(c.oneInCardRolls) }) }));
        if (c.oneInPacks !== null) {
          oddsNodes.push(
            el('div', {
              className: 'muted',
              textContent: str('taOddsPerPack', { packs: fmtNum(c.oneInPacks) }),
            })
          );
        }
      } else {
        oddsNodes.push(el('span', { className: 'muted', textContent: '-' }));
      }
      const oddsCell = el('td', {}, oddsNodes);

      const aredlCell = el('td', {
        textContent: c.aredlPoints > 0 ? fmtNum(c.aredlPoints, 1) : '-',
      });

      const statusChips = [];
      if (c.relationTag === 'new') {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'new' }, textContent: str('taTagNew') }));
      } else if (c.relationTag === 'new_holo') {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'new' }, textContent: str('taTagNewHolo') }));
      } else if (c.relationTag === 'dupe') {
        statusChips.push(el('span', { className: 'dg-ta-chip', textContent: str('taTagDupe') }));
      } else if (c.relationTag === 'last_copy') {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'danger' }, textContent: str('taTagLastCopy') }));
      } else if (c.relationTag === 'last_holo') {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'danger' }, textContent: str('taTagLastHolo') }));
      } else if (c.relationTag === 'spare') {
        statusChips.push(el('span', { className: 'dg-ta-chip', textContent: str('taTagSpare') }));
      }

      if (c.isFavorite) {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'warn' }, textContent: `★ ${str('taTagFav')}` }));
      }
      if (c.isRetired) {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'danger' }, textContent: str('taTagRetired') }));
      } else if (c.isLimited) {
        statusChips.push(el('span', { className: 'dg-ta-chip', dataset: { kind: 'warn' }, textContent: str('taTagLimited') }));
      }

      const statusCell = el('td', {}, [el('div', { className: 'dg-ta-chips' }, statusChips)]);

      tbody.append(el('tr', {}, [cardCell, valueCell, scoreCell, oddsCell, aredlCell, statusCell]));
    }

    table.append(tbody);
    scroller.append(table);
    box.append(scroller);
    return box;
  }

  function renderAnalysisIntoPanel(panel, analysis, { isDraft, onRetry }) {
    panel.textContent = '';

    const retryBtn = el('button', {
      type: 'button',
      className: 'btn sm',
      textContent: str('taRetryBtn'),
    });
    retryBtn.addEventListener('click', onRetry);

    panel.append(
      el('div', { className: 'dg-ta-head' }, [
        el('div', { className: 'dg-ta-title-wrap' }, [
          el('h2', {
            className: 'dg-ta-title',
            textContent: isDraft ? str('taDraftTitle') : str('taTitle'),
          }),
        ]),
        retryBtn,
      ])
    );

    const tone = toneFromVerdict(analysis.verdict.code);
    const verdictLabel = str(`taVerdict${analysis.verdict.code}`);
    const verdictDesc = str(`taVerdictDesc${analysis.verdict.code}`);

    const meterTrack = el(
      'div',
      {
        className: 'dg-ta-meter-track',
        role: 'meter',
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': analysis.verdict.meterPercent,
        'aria-label': str('taMeterLabel', { pct: analysis.verdict.meterPercent }),
      },
      [
        el('div', { className: 'dg-ta-meter-mid' }),
        el('div', {
          className: 'dg-ta-meter-marker',
          style: `left: ${analysis.verdict.meterPercent}%`,
        }),
      ]
    );

    const meterRow = el('div', { className: 'dg-ta-meter-row' }, [
      el('span', { textContent: str('taMeterLabel', { pct: analysis.verdict.meterPercent }) }),
      meterTrack,
      analysis.verdict.valueRatio !== null
        ? el('span', { textContent: str('taRatioLabel', { ratio: analysis.verdict.valueRatio }) })
        : null,
      analysis.verdict.blockedOneSided
        ? el('span', { className: 'dg-ta-blocked-chip', textContent: str('taBlockedOneSidedBadge') })
        : null,
    ]);

    panel.append(
      el('div', { className: 'dg-ta-verdict-box', dataset: { tone } }, [
        el('div', { className: 'dg-ta-verdict-pill', textContent: verdictLabel }),
        el('div', { className: 'dg-ta-verdict-meta' }, [
          el('p', { className: 'dg-ta-verdict-desc', textContent: verdictDesc }),
          meterRow,
        ]),
      ])
    );

    if (Array.isArray(analysis.alerts) && analysis.alerts.length > 0) {
      const alertList = el('ul', { className: 'dg-ta-alerts' });
      for (const alert of analysis.alerts) {
        alertList.append(
          el('li', {
            className: 'dg-ta-alert',
            dataset: { severity: alert.severity },
            textContent: renderAlertMessage(alert),
          })
        );
      }
      panel.append(alertList);
    }

    const { give, get, deltas, pillars } = analysis;

    const metricCard = (label, mainText, mainClass, subText) =>
      el('div', { className: 'dg-ta-metric' }, [
        el('span', { className: 'dg-ta-metric-label', textContent: label }),
        el('strong', { className: `dg-ta-metric-main ${mainClass || ''}`, textContent: mainText }),
        el('span', { className: 'dg-ta-metric-sub', textContent: subText }),
      ]);

    const rankText = `${str('taGetLabel')} ${get.bestRank ? `#${get.bestRank}` : '-'} · ${str('taGiveLabel')} ${give.bestRank ? `#${give.bestRank}` : '-'}`;
    const rankSub = `${str('taGetLabel')} ${get.avgRank ? str('taAvgRank', { rank: get.avgRank }) : '-'} · ${str('taGiveLabel')} ${give.avgRank ? str('taAvgRank', { rank: give.avgRank }) : '-'}`;

    const collectionBadges = [
      get.newLevelCount > 0 ? str('taNewLevelsBadge', { count: get.newLevelCount }) : null,
      get.newHoloCount > 0 ? str('taNewHolosBadge', { count: get.newHoloCount }) : null,
      get.dupeCount > 0 ? str('taDupesBadge', { count: get.dupeCount }) : null,
      give.lastCopyCount > 0 ? str('taLastCopyBadge', { count: give.lastCopyCount }) : null,
    ].filter(Boolean);

    panel.append(
      el('div', { className: 'dg-ta-metrics' }, [
        metricCard(
          str('taMetricValue'),
          `${fmtSigned(deltas.cardValue)}`,
          deltaClass(deltas.cardValue),
          `${str('taGiveLabel')}: ${fmtNum(give.authoritativeValue)} · ${str('taGetLabel')}: ${fmtNum(get.authoritativeValue)}`
        ),
        metricCard(
          str('taMetricScore'),
          `${fmtSigned(deltas.scoreNet)} pts`,
          deltaClass(deltas.scoreNet),
          `${fmtSigned(deltas.scoreLose)} · ${fmtSigned(deltas.scoreGain)}`
        ),
        metricCard(
          str('taMetricScarcity'),
          deltas.expectedRolls !== null ? `${fmtSigned(deltas.expectedRolls)} rolls` : str('taScarcityNa'),
          deltas.expectedRolls !== null ? deltaClass(deltas.expectedRolls) : '',
          give.expectedRollsTotal !== null && get.expectedRollsTotal !== null
            ? `${fmtNum(give.expectedRollsTotal)} vs ${fmtNum(get.expectedRollsTotal)} (${formatScarcitySub(give.expectedRollsTotal, get.expectedRollsTotal)})`
            : formatScarcitySub(give.expectedRollsTotal, get.expectedRollsTotal)
        ),
        metricCard(
          str('taMetricAredl'),
          `${fmtSigned(deltas.aredlPoints, 1)}`,
          deltaClass(deltas.aredlPoints),
          `${str('taGiveLabel')}: ${fmtNum(give.aredlPoints, 1)} · ${str('taGetLabel')}: ${fmtNum(get.aredlPoints, 1)}`
        ),
        metricCard(str('taMetricRank'), rankText, '', rankSub),
        metricCard(
          str('taMetricCollection'),
          collectionBadges.length > 0 ? collectionBadges.join(' · ') : str('taCopiesBadge', { count: get.totalCopies }),
          get.newLevelCount > 0 && give.lastCopyCount === 0 ? 'dg-ta-pos' : give.lastCopyCount > 0 ? 'dg-ta-neg' : '',
          `${str('taGiveLabel')}: ${give.totalCopies} (${give.holoCount} holo) · ${str('taGetLabel')}: ${get.totalCopies} (${get.holoCount} holo)`
        ),
      ])
    );

    const pillarEntries = [
      { key: 'taPillarMarket', data: pillars.marketValue },
      { key: 'taPillarScore', data: pillars.leaderboardScore },
      { key: 'taPillarScarcity', data: pillars.pullScarcity },
      { key: 'taPillarCollection', data: pillars.collectionImpact },
    ];

    const pillarsRow = el('div', { className: 'dg-ta-pillars' });
    for (const p of pillarEntries) {
      const pctEdge = Math.round((p.data.edge || 0) * 100);
      const fillPct = Math.min(100, Math.max(4, Math.round(50 + (p.data.edge || 0) * 50)));
      const weightPct = Math.round((p.data.weight || 0) * 100);
      const fillColor =
        pctEdge > 4 ? 'var(--ok, #4ade80)' : pctEdge < -4 ? 'var(--danger, #f87171)' : 'var(--gold, #fbbf24)';

      pillarsRow.append(
        el('div', { className: 'dg-ta-pillar' }, [
          el('div', { className: 'dg-ta-pillar-head' }, [
            el('span', { textContent: `${str(p.key)} (${weightPct}%)` }),
            el('strong', {
              className: deltaClass(pctEdge),
              textContent: p.data.available === false ? 'N/A' : fmtSigned(pctEdge) + '%',
            }),
          ]),
          el('div', { className: 'dg-ta-pillar-bar' }, [
            el('div', {
              className: 'dg-ta-pillar-fill',
              style: `width: ${p.data.available === false ? 50 : fillPct}%; background: ${p.data.available === false ? 'rgba(255,255,255,0.2)' : fillColor}`,
            }),
          ]),
        ])
      );
    }
    panel.append(pillarsRow);

    const details = el('details', {
      className: 'dg-ta-details',
      open: isDraft ? false : detailsOpenState,
    });
    details.addEventListener('toggle', () => {
      if (!isDraft) {
        detailsOpenState = details.open;
      }
    });

    details.append(
      el('summary', {
        textContent: str('taCardsSummaryToggle', {
          giveCount: give.totalCopies,
          getCount: get.totalCopies,
        }),
      }),
      el('div', { className: 'dg-ta-tables' }, [
        buildCardTable(analysis.cards.give, str('taGiveLabel'), give.totalCopies),
        buildCardTable(analysis.cards.get, str('taGetLabel'), get.totalCopies),
      ])
    );

    panel.append(details);
  }

  function renderPanelState(panel, title, message, { showRetry = false, onRetry = null } = {}) {
    panel.textContent = '';
    const row = [el('h2', { className: 'dg-ta-title', textContent: title })];
    if (showRetry && onRetry) {
      const btn = el('button', { type: 'button', className: 'btn sm', textContent: str('taRetryBtn') });
      btn.addEventListener('click', onRetry);
      row.push(btn);
    }
    panel.append(
      el('div', { className: 'dg-ta-head' }, row),
      el('p', { className: 'muted small', style: 'margin:0', textContent: message })
    );
  }

  async function runDetailAnalysis(tradeId, panel) {
    const api = globalThis.__DG_TRADE_API__;
    if (!api) return;
    const seq = ++activeRunSeq;

    renderPanelState(panel, str('taTitle'), str('taLoading'));

    try {
      const tradeRes = await api.fetchTradeDetail(tradeId);
      if (seq !== activeRunSeq || !panel.isConnected) return;

      if (!tradeRes?.ok || !tradeRes.data) {
        renderPanelState(panel, str('taTitle'), str('taError', { detail: tradeRes?.message || 'API error' }), {
          showRetry: true,
          onRetry: () => runDetailAnalysis(tradeId, panel),
        });
        return;
      }

      const trade = tradeRes.data;
      const allCards = [
        ...(Array.isArray(trade.fromGives) ? trade.fromGives : []),
        ...(Array.isArray(trade.toGives) ? trade.toGives : []),
      ];
      const levelIds = allCards.map((c) => c?.id).filter((id) => id !== undefined && id !== null);
      const levelsRes = await api.fetchLevelsById(levelIds, { fresh: false });
      if (seq !== activeRunSeq || !panel.isConnected) return;

      const swRes = await chrome.runtime.sendMessage({
        type: 'ANALYZE_TRADE',
        trade,
        levelsById: levelsRes.levelsById || {},
      });
      if (seq !== activeRunSeq || !panel.isConnected) return;

      if (swRes?.strings) stringsCache = swRes.strings;
      if (!swRes?.ok || !swRes.analysis) {
        renderPanelState(panel, str('taTitle'), str('taError', { detail: swRes?.message || 'Service worker error' }), {
          showRetry: true,
          onRetry: () => runDetailAnalysis(tradeId, panel),
        });
        return;
      }

      renderAnalysisIntoPanel(panel, swRes.analysis, {
        isDraft: false,
        onRetry: () => runDetailAnalysis(tradeId, panel),
      });
    } catch (err) {
      if (seq !== activeRunSeq || !panel.isConnected) return;
      renderPanelState(panel, str('taTitle'), str('taError', { detail: err?.message || 'Unexpected error' }), {
        showRetry: true,
        onRetry: () => runDetailAnalysis(tradeId, panel),
      });
    }
  }

  function readDraftPicksFromTray(tray) {
    const offer = [];
    const request = [];
    if (!tray) return { offer, request };

    for (const btn of tray.querySelectorAll('[data-unpick]')) {
      const raw = btn.dataset.unpick || '';
      const parts = raw.split(':');
      if (parts.length < 3) continue;
      const side = parts[0];
      const holo = parts[parts.length - 1] === '1';
      const idRaw = parts.slice(1, -1).join(':');
      const id = /^\d+$/.test(idRaw) ? Number(idRaw) : idRaw;

      let count = 1;
      const prev = btn.previousSibling;
      if (prev && prev.nodeType === Node.TEXT_NODE) {
        const m = /\u00d7\s*(\d+)\s*$/.exec(prev.textContent || '');
        if (m) count = Math.max(1, Number(m[1]) || 1);
      }

      const chip = btn.closest('.pick-chip');
      const chipText = chip ? chip.textContent || '' : '';
      const rankMatch = /^#(\d+)/.exec(chipText.trim());
      const entry = {
        id,
        holo,
        count,
        rank: rankMatch ? Number(rankMatch[1]) : null,
      };
      if (side === 'offer') offer.push(entry);
      else if (side === 'request') request.push(entry);
    }

    return { offer, request };
  }

  async function runDraftAnalysis(username, panel, tray) {
    const api = globalThis.__DG_TRADE_API__;
    if (!api) return;
    const { offer, request } = readDraftPicksFromTray(tray);

    if (offer.length === 0 && request.length === 0) {
      renderPanelState(panel, str('taDraftTitle'), str('taEmptyDraft'));
      return;
    }

    const seq = ++activeRunSeq;
    renderPanelState(panel, str('taDraftTitle'), str('taLoading'));

    try {
      const levelIds = [...offer, ...request].map((c) => c.id);
      const asSide = (cards) => cards.map((c) => ({ level: c.id, holo: c.holo, n: c.count }));
      const [levelsRes, scoreRes] = await Promise.all([
        api.fetchLevelsById(levelIds, { fresh: true }),
        api.fetchTradeScore(username, asSide(offer), asSide(request)),
      ]);
      if (seq !== activeRunSeq || !panel.isConnected) return;

      const swRes = await chrome.runtime.sendMessage({
        type: 'ANALYZE_TRADE',
        giveCards: offer,
        getCards: request,
        levelsById: levelsRes.levelsById || {},
        serverScore: scoreRes?.ok ? scoreRes.data : null,
      });
      if (seq !== activeRunSeq || !panel.isConnected) return;

      if (swRes?.strings) stringsCache = swRes.strings;
      if (!swRes?.ok || !swRes.analysis) {
        renderPanelState(panel, str('taDraftTitle'), str('taError', { detail: swRes?.message || 'Service worker error' }), {
          showRetry: true,
          onRetry: () => runDraftAnalysis(username, panel, tray),
        });
        return;
      }

      renderAnalysisIntoPanel(panel, swRes.analysis, {
        isDraft: true,
        onRetry: () => runDraftAnalysis(username, panel, tray),
      });
    } catch (err) {
      if (seq !== activeRunSeq || !panel.isConnected) return;
      renderPanelState(panel, str('taDraftTitle'), str('taError', { detail: err?.message || 'Unexpected error' }), {
        showRetry: true,
        onRetry: () => runDraftAnalysis(username, panel, tray),
      });
    }
  }

  function observeTray(tray, username, panel) {
    if (!tray) return;
    if (observedTray !== tray) {
      if (trayObserver) trayObserver.disconnect();
      observedTray = tray;
      trayObserver = new MutationObserver(() => {
        const picks = readDraftPicksFromTray(tray);
        const sig = JSON.stringify(picks);
        if (sig === lastDraftSignature) return;
        lastDraftSignature = sig;
        clearTimeout(draftDebounceTimer);
        draftDebounceTimer = setTimeout(() => {
          if (enabled && panel.isConnected) {
            runDraftAnalysis(username, panel, tray);
          }
        }, 450);
      });
      trayObserver.observe(tray, { childList: true, subtree: true });
    }
  }

  function checkAndMount() {
    if (!enabled) {
      removePanel();
      return;
    }

    const route = parseRoute();
    const main = getActiveMain();
    if (!route || !main) {
      removePanel();
      return;
    }

    ensureStyles();

    if (route.kind === 'detail') {
      const tradeView = main.querySelector('.trade-view');
      if (!tradeView) return;

      let panel = main.querySelector(`#${PANEL_ID}`);
      if (panel && panel.dataset.routeKey === route.key) {
        return;
      }
      if (!panel) {
        panel = el('section', { id: PANEL_ID, className: 'panel section dg-ta-panel', 'aria-live': 'polite' });
        tradeView.insertAdjacentElement('afterend', panel);
      }
      panel.dataset.routeKey = route.key;
      runDetailAnalysis(route.tradeId, panel);
      return;
    }

    if (route.kind === 'draft') {
      const traySection = main.querySelector('.trade-tray');
      const tray = main.querySelector('#tray');
      if (!traySection || !tray) return;

      let panel = main.querySelector(`#${PANEL_ID}`);
      const isNewPanel = !panel || panel.dataset.routeKey !== route.key;
      if (!panel) {
        panel = el('section', { id: PANEL_ID, className: 'panel section dg-ta-panel', 'aria-live': 'polite' });
        traySection.insertAdjacentElement('afterend', panel);
      }
      panel.dataset.routeKey = route.key;
      observeTray(tray, route.username, panel);

      const picks = readDraftPicksFromTray(tray);
      const sig = JSON.stringify(picks);
      if (isNewPanel || sig !== lastDraftSignature) {
        lastDraftSignature = sig;
        clearTimeout(draftDebounceTimer);
        draftDebounceTimer = setTimeout(() => {
          if (enabled && panel.isConnected) {
            runDraftAnalysis(route.username, panel, tray);
          }
        }, isNewPanel ? 150 : 450);
      }
    }
  }

  function observeMain(main) {
    if (!main || main === observedMain) return;
    if (mainObserver) mainObserver.disconnect();
    observedMain = main;
    mainObserver = new MutationObserver((mutations) => {
      const panel = document.getElementById(PANEL_ID);
      const onlyInsideAnalyzer =
        panel && mutations.every((m) => panel.contains(m.target));
      if (!onlyInsideAnalyzer) {
        checkAndMount();
      }
    });
    mainObserver.observe(main, { childList: true, subtree: true });
  }

  async function syncSettings() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'GET_SNAPSHOT' });
      if (res?.ok && res.snapshot) {
        enabled = res.snapshot.settings?.tradeAnalyzerEnabled !== false;
        stringsCache = res.snapshot.strings || stringsCache;
      }
    } catch {
      // Safe default
    }
    checkAndMount();
  }

  function init() {
    ensureStyles();
    syncSettings();

    const main = getActiveMain();
    if (main) observeMain(main);

    if (document.body && !routeObserver) {
      routeObserver = new MutationObserver(() => {
        const currentMain = getActiveMain();
        if (currentMain) observeMain(currentMain);
        checkAndMount();
      });
      routeObserver.observe(document.body, { childList: true, subtree: false });
    }

    window.addEventListener('hashchange', () => {
      lastDraftSignature = '';
      clearTimeout(draftDebounceTimer);
      setTimeout(checkAndMount, 40);
    });

    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if ('dg_settings' in changes) {
          const nextSettings = changes.dg_settings?.newValue || {};
          enabled = nextSettings.tradeAnalyzerEnabled !== false;
          lastDraftSignature = '';
          const existing = document.getElementById(PANEL_ID);
          if (existing) delete existing.dataset.routeKey;
          syncSettings();
        }
      });
    }
  }

  globalThis.__DG_TRADE_UI__ = { init };
})();
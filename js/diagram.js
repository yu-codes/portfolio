/**
 * Article diagrams: render ```mermaid blocks with the site's colour tokens and
 * redraw them when the light / dark theme changes. Loaded only on pages that
 * contain a diagram (see layouts/partials/scripts.html).
 *
 * Legibility: a left-to-right flowchart that would shrink below FLIP_BELOW in
 * the column is redrawn top-to-bottom; any other diagram keeps a minimum width
 * (SCROLL_FLOOR) and scrolls sideways. Every figure has an "enlarge" button that shows the
 * diagram at its natural size (in its original direction) in a dialog.
 */
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs';

// Below FLIP_BELOW a horizontal flowchart is redrawn vertically; any diagram
// still narrower than SCROLL_FLOOR of its natural width scrolls instead.
const FLIP_BELOW = 0.85;
const FORCE_FLIP_BELOW = 0.6;
const SCROLL_FLOOR = 0.65;
const FLIPPABLE = /^(\s*(?:%%[^\n]*\n\s*)*(?:flowchart|graph)\s+)(LR|RL)\b/;

const blocks = Array.from(document.querySelectorAll('pre.mermaid'));
// Keep the source so the diagram can be redrawn after a theme change
blocks.forEach((el) => { el.dataset.source = el.textContent; });

const zh = document.documentElement.lang.startsWith('zh');
const LABEL = zh ? { open: '放大檢視圖表', close: '關閉' } : { open: 'Enlarge diagram', close: 'Close' };

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const isDark = () => document.documentElement.classList.contains('dark');

function palette() {
    const dark = isDark();
    return {
        dark,
        canvas: token('--paper'),
        node: token(dark ? '--sheet-2' : '--sheet'),
        ink: token('--ink'),
        ink2: token('--ink-2'),
        ink3: token('--ink-3'),
        rule: token('--rule-strong'),
        signal: token('--signal'),
        wash: token('--signal-wash'),
        series: [token('--signal'), token('--dom-computer-science'), token('--dom-frontend'), token('--dom-cloud'), token('--dom-ai'), token('--dom-backend'), token('--danger')],
    };
}

function themeVariables(c) {
    const pie = {};
    c.series.forEach((col, i) => { pie['pie' + (i + 1)] = col; });
    return {
        darkMode: c.dark,
        fontFamily: token('--font-sans'),
        fontSize: '15px',
        background: c.canvas,
        primaryColor: c.node,
        primaryTextColor: c.ink,
        primaryBorderColor: c.rule,
        secondaryColor: c.node,
        secondaryTextColor: c.ink,
        secondaryBorderColor: c.rule,
        tertiaryColor: c.canvas,
        tertiaryTextColor: c.ink,
        tertiaryBorderColor: c.rule,
        lineColor: c.ink3,
        textColor: c.ink,
        mainBkg: c.node,
        nodeBorder: c.rule,
        clusterBkg: 'transparent',
        clusterBorder: c.rule,
        titleColor: c.ink,
        edgeLabelBackground: c.canvas,
        // Sequence diagrams
        actorBkg: c.node,
        actorBorder: c.rule,
        actorTextColor: c.ink,
        actorLineColor: c.rule,
        signalColor: c.ink3,
        signalTextColor: c.ink2,
        labelBoxBkgColor: c.node,
        labelBoxBorderColor: c.rule,
        labelTextColor: c.ink,
        loopTextColor: c.ink2,
        noteBkgColor: token('--amber-wash'),
        noteBorderColor: token('--amber'),
        noteTextColor: c.ink,
        activationBkgColor: c.wash,
        activationBorderColor: c.signal,
        // State diagrams
        stateBkg: c.node,
        altBackground: c.canvas,
        // Pie, quadrant and xy charts
        ...pie,
        pieStrokeColor: c.canvas,
        pieStrokeWidth: '2px',
        pieOpacity: '1',
        pieOuterStrokeColor: c.rule,
        pieTitleTextColor: c.ink,
        pieSectionTextColor: '#ffffff',
        pieLegendTextColor: c.ink2,
        quadrant1Fill: c.node,
        quadrant2Fill: c.canvas,
        quadrant3Fill: c.node,
        quadrant4Fill: c.canvas,
        quadrantPointFill: c.signal,
        quadrantTitleFill: c.ink,
        quadrantPointTextFill: c.ink2,
        quadrantXAxisTextFill: c.ink3,
        quadrantYAxisTextFill: c.ink3,
        quadrantInternalBorderStrokeFill: c.rule,
        quadrantExternalBorderStrokeFill: c.rule,
        xyChart: {
            backgroundColor: c.canvas,
            titleColor: c.ink,
            xAxisLabelColor: c.ink3,
            xAxisTitleColor: c.ink2,
            xAxisTickColor: c.rule,
            xAxisLineColor: c.rule,
            yAxisLabelColor: c.ink3,
            yAxisTitleColor: c.ink2,
            yAxisTickColor: c.rule,
            yAxisLineColor: c.rule,
            plotColorPalette: c.series.join(','),
        },
    };
}

// Shape and line details the theme variables cannot express. Mermaid scopes
// this CSS to each diagram, after its own rules, so plain selectors win.
function themeCSS(c) {
    return `
    .node rect.label-container, .node path.label-container, .node polygon.label-container, .node circle.label-container {
        fill: ${c.node}; stroke: ${c.rule}; stroke-width: 1px;
    }
    .node rect.label-container { rx: 8px; ry: 8px; }
    .node polygon.label-container { fill: ${c.wash}; stroke: ${c.signal}; }
    .node path.label-container { fill: color-mix(in srgb, ${c.signal} 7%, ${c.node}); stroke: color-mix(in srgb, ${c.signal} 45%, ${c.rule}); }
    .nodeLabel, .node .label { color: ${c.ink}; font-weight: 500; line-height: 1.45; }
    .edgePaths path { stroke: ${c.ink3}; }
    .edgePaths path.edge-thickness-normal { stroke-width: 1.4px; }
    .edgePaths path.edge-pattern-dotted { stroke-dasharray: 2 4; stroke-linecap: round; }
    marker path, marker circle, .arrowMarkerPath, .arrowheadPath { fill: ${c.ink3}; stroke: ${c.ink3}; }
    .edgeLabel, .edgeLabel p, .edgeLabel span, .labelBkg { background-color: ${c.canvas}; color: ${c.ink2}; }
    .edgeLabel { font-size: 13px; }
    .cluster rect { fill: color-mix(in srgb, ${c.signal} 3%, transparent); stroke: ${c.rule}; stroke-dasharray: 5 4; rx: 12px; ry: 12px; }
    .cluster-label .nodeLabel, .cluster-label span { color: ${c.ink3}; font-size: 13px; font-weight: 600; letter-spacing: 0.04em; }
    rect.actor { rx: 8px; ry: 8px; stroke-width: 1px; }
    line.actor-line, .actor-line { stroke-dasharray: 3 4; }
    .messageText { font-size: 13.5px; }
    .note { rx: 6px; ry: 6px; }
    .labelBox { rx: 4px; ry: 4px; }
    `;
}

async function draw(el, source) {
    el.removeAttribute('data-processed');
    el.textContent = source;
    try {
        await mermaid.run({ nodes: [el] });
    } catch (e) {
        console.warn('diagram render failed', e);
    }
}

// Mermaid lays out an unconnected subgraph in the opposite direction of its
// parent, so a vertical redraw pins those subgraphs to TB explicitly.
function vertical(source) {
    const lines = source.replace(FLIPPABLE, '$1TB').split('\n');
    const out = [];
    lines.forEach((line, i) => {
        out.push(line);
        const next = (lines.slice(i + 1).find((l) => l.trim()) || '').trim();
        if (/^\s*subgraph\b/.test(line) && !/^direction\b/.test(next)) {
            out.push(line.match(/^\s*/)[0] + '    direction TB');
        }
    });
    return out.join('\n');
}

// Width available to the drawing (the canvas minus its padding)
function roomOf(el) {
    const cs = getComputedStyle(el);
    return Math.max(0, el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
}

const naturalWidth = (svg) => (svg && svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal.width : 0);

// Draw one block, flipping a too-wide horizontal flowchart to vertical.
// The vertical version is kept only when it fits in about one screen, or when
// the horizontal one would be far too small to read.
async function layout(el) {
    const source = el.dataset.source;
    const room = roomOf(el);
    el._room = room;
    await draw(el, source);
    const svg = el.querySelector('svg');
    el._wide = svg ? svg.outerHTML : '';
    el._wideW = naturalWidth(svg);
    el.dataset.layout = 'wide';
    const scale = el._wideW ? room / el._wideW : 1;
    if (room && FLIPPABLE.test(source) && scale < FLIP_BELOW) {
        await draw(el, vertical(source));
        const tall = el.querySelector('svg');
        const tw = naturalWidth(tall);
        const shown = tw ? tall.viewBox.baseVal.height * Math.min(1, room / tw) : Infinity;
        if (scale < FORCE_FLIP_BELOW || shown <= window.innerHeight * 0.9) {
            el.dataset.layout = 'flipped';
        } else {
            el.innerHTML = el._wide;
        }
    }
    keepReadable(el);
}

// A diagram that cannot be re-laid out keeps a legible width and scrolls
function keepReadable(el) {
    const svg = el.querySelector('svg');
    const natural = naturalWidth(svg);
    if (!natural) return;
    const floor = Math.round(natural * SCROLL_FLOOR);
    const room = roomOf(el);
    svg.style.minWidth = room && room < floor ? floor + 'px' : '';
}

async function renderAll() {
    const c = palette();
    mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: themeVariables(c),
        themeCSS: themeCSS(c),
        flowchart: { htmlLabels: true, curve: 'basis', useMaxWidth: true, nodeSpacing: 40, rankSpacing: 48, padding: 14 },
        sequence: { useMaxWidth: true, mirrorActors: false, actorMargin: 40, messageMargin: 36 },
        state: { useMaxWidth: true },
        xyChart: { width: 720, height: 380 },
    });
    for (const el of blocks) {
        await layout(el);
        el.closest('.diagram')?.classList.add('is-ready');
    }
}

// Re-check the layout when the column width changes enough to matter
let resizeTimer;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(async () => {
        for (const el of blocks) {
            if (!el._wideW) continue;
            if (FLIPPABLE.test(el.dataset.source) && Math.abs(roomOf(el) - el._room) > 40) {
                await layout(el);
            } else {
                keepReadable(el);
            }
        }
    }, 200);
});

// Enlarge dialog: shows the diagram at natural size in its original direction
let dialog;
function zoomDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.className = 'diagram-zoom';
    dialog.innerHTML = `<button type="button" class="diagram-zoom__close" aria-label="${LABEL.close}">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button><div class="diagram-zoom__canvas"></div><p class="diagram-zoom__caption"></p>`;
    dialog.querySelector('.diagram-zoom__close').addEventListener('click', () => dialog.close());
    // A click on the backdrop (outside the panel) closes the dialog
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.querySelector('.diagram-zoom__canvas').innerHTML = ''; });
    document.body.appendChild(dialog);
    return dialog;
}

function openZoom(el) {
    const d = zoomDialog();
    const canvas = d.querySelector('.diagram-zoom__canvas');
    canvas.innerHTML = el._wide || el.innerHTML;
    const svg = canvas.querySelector('svg');
    if (svg) {
        svg.removeAttribute('style');
        svg.style.width = (el._wideW || naturalWidth(svg)) + 'px';
        svg.style.maxWidth = 'none';
        svg.style.height = 'auto';
    }
    const cap = el.closest('.diagram')?.querySelector('figcaption');
    d.querySelector('.diagram-zoom__caption').textContent = cap ? cap.textContent : '';
    d.showModal();
}

function addZoomButton(el) {
    const fig = el.closest('.diagram');
    if (!fig || fig.querySelector('.diagram__zoom')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'diagram__zoom';
    btn.setAttribute('aria-label', LABEL.open);
    btn.title = LABEL.open;
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    btn.addEventListener('click', () => openZoom(el));
    fig.appendChild(btn);
}

if (blocks.length) {
    blocks.forEach(addZoomButton);
    renderAll();
    let last = isDark();
    new MutationObserver(() => {
        const now = isDark();
        if (now !== last) { last = now; renderAll(); }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

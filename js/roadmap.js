/**
 * Articles roadmap - interactive mind map + outline view of the knowledge base.
 *
 * Data: window.roadmapData (tree of {id, title, url, n?, key?, children})
 * rendered by layouts/articles/section.html.
 *
 * Map view    : left-to-right tree of square-cut "panel" nodes (accent bar,
 *               corner ticks, mono index), elbow connectors, coloured per domain.
 *               Click a node to open it, click its count bubble to expand.
 *               Drag to pan, Ctrl/Cmd + wheel or pinch to zoom, keyboard
 *               navigation (arrows / Enter / Space). Expanding keeps the
 *               clicked node where it was and pans to reveal the new branch.
 * Outline view: the same tree as a nested, collapsible list (default on
 *               narrow screens). Both views share one expanded-state set.
 * Search      : matches node titles, lists results with their path, and
 *               reveals the chosen node in the active view.
 */
(function () {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const FONT_STACK = 'Inter, -apple-system, "Segoe UI", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    const MONO_STACK = '"JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace';
    const NUM_GAP = 8;          // index -> title
    const ACCENT_W = 3;         // coloured bar on the left edge
    const RADIUS = 3;           // hard, barely rounded corners

    // Visual metrics per depth (depth >= 3 shares the last entry)
    const METRICS = [
        { font: 16, weight: 650, height: 40, padX: 18 },
        { font: 15, weight: 600, height: 34, padX: 15 },
        { font: 14, weight: 520, height: 30, padX: 12 },
        { font: 13.5, weight: 450, height: 26, padX: 10 }
    ];
    const TOGGLE_R = 9;         // half the side of the square toggle
    const TOGGLE_GAP = 14;      // pill edge -> toggle centre
    const CHILD_GAP = 40;       // toggle centre -> child pill
    const SIBLING_GAP = 8;
    const GROUP_GAP = 18;       // around siblings that have an expanded subtree
    const DOMAIN_GAP = 22;

    const metricsFor = (depth) => METRICS[Math.min(depth, METRICS.length - 1)];
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function svgEl(tag, attrs) {
        const el = document.createElementNS(SVG_NS, tag);
        if (attrs) Object.keys(attrs).forEach((k) => el.setAttribute(k, String(attrs[k])));
        return el;
    }

    class RoadmapRenderer {
        constructor(options = {}) {
            this.svgElement = document.getElementById('roadmap-svg');
            this.wrapper = document.getElementById('roadmap-wrapper');
            this.data = null;
            this.expandedNodes = new Set();
            this.positions = new Map();
            this.index = new Map();       // id -> { node, parent, depth, key }
            this.rendered = new Set();    // ids drawn in the previous render
            this.matches = new Set();     // search hits
            this.panX = 0;
            this.panY = 0;
            this.zoom = 1;
            this.zoomMin = 0.25;
            this.zoomMax = 2.5;
            this.options = options;
            this.anim = null;
            this.measureCtx = document.createElement('canvas').getContext('2d');
            this.widthCache = new Map();
        }

        /* ---------- data ---------- */

        setData(data) {
            this.data = data;
            this.index.clear();
            const walk = (node, parent, depth, key) => {
                const k = depth === 1 ? (node.key || 'default') : key;
                this.index.set(node.id, { node, parent, depth, key: k });
                (node.children || []).forEach((c) => walk(c, node, depth + 1, k));
            };
            walk(data, null, 0, null);
        }

        info(id) { return this.index.get(id); }

        findNode(node, targetId) {
            const hit = this.index.get(targetId);
            return hit ? hit.node : null;
        }

        hasChildren(node) { return Array.isArray(node.children) && node.children.length > 0; }

        visibleChildren(node) {
            return this.hasChildren(node) && this.expandedNodes.has(node.id) ? node.children : [];
        }

        pathOf(id) {
            const out = [];
            let cur = this.index.get(id);
            while (cur && cur.parent) {
                out.unshift(cur.node);
                cur = this.index.get(cur.parent.id);
            }
            return out; // domain ... node (root excluded)
        }

        expandPathTo(id) {
            let cur = this.index.get(id);
            while (cur && cur.parent) {
                this.expandedNodes.add(cur.parent.id);
                cur = this.index.get(cur.parent.id);
            }
        }

        setInitialExpansion() {
            const ids = this.options.initialExpanded || [this.data.id];
            ids.forEach((id) => { if (this.index.has(id)) this.expandedNodes.add(id); });
        }

        expandAll(node) {
            if (!node) return;
            if (this.hasChildren(node)) this.expandedNodes.add(node.id);
            (node.children || []).forEach((c) => this.expandAll(c));
        }

        collapseAll() {
            this.expandedNodes.clear();
            this.expandedNodes.add(this.data.id);
            this.render();
        }

        collapseNodeAndDescendants(id) {
            this.expandedNodes.delete(id);
            const hit = this.index.get(id);
            if (hit) (hit.node.children || []).forEach((c) => this.collapseNodeAndDescendants(c.id));
        }

        /* ---------- layout ---------- */

        indexLabel(node) {
            return node.n ? String(node.n).padStart(2, '0') : '';
        }

        textWidth(text, depth, mono) {
            const m = metricsFor(depth);
            const size = mono ? m.font - 2.5 : m.font;
            const cacheKey = `${depth}|${mono ? 'm' : 't'}|${text}`;
            if (this.widthCache.has(cacheKey)) return this.widthCache.get(cacheKey);
            this.measureCtx.font = mono ? `500 ${size}px ${MONO_STACK}` : `${m.weight} ${m.font}px ${FONT_STACK}`;
            const w = Math.ceil(this.measureCtx.measureText(text).width);
            this.widthCache.set(cacheKey, w);
            return w;
        }

        indexWidth(node, depth) {
            const idx = this.indexLabel(node);
            return idx ? this.textWidth(idx, depth, true) + NUM_GAP : 0;
        }

        nodeWidth(node, depth) {
            const m = metricsFor(depth);
            const bar = depth > 0 ? ACCENT_W + 3 : 0;
            return bar + this.indexWidth(node, depth) + this.textWidth(node.title, depth, false) + m.padX * 2;
        }

        gapBetween(a, b, depth) {
            if (depth === 0) return DOMAIN_GAP;
            const open = (n) => this.visibleChildren(n).length > 0;
            return open(a) || open(b) ? GROUP_GAP : SIBLING_GAP;
        }

        layout() {
            this.positions.clear();
            const heights = new Map();
            const subtree = (node, depth) => {
                const kids = this.visibleChildren(node);
                let h = metricsFor(depth).height;
                if (kids.length) {
                    let total = 0;
                    kids.forEach((c, i) => {
                        total += subtree(c, depth + 1);
                        if (i < kids.length - 1) total += this.gapBetween(c, kids[i + 1], depth);
                    });
                    h = Math.max(h, total);
                }
                heights.set(node.id, h);
                return h;
            };
            const place = (node, x, top, depth) => {
                const h = heights.get(node.id);
                const y = top + h / 2;
                const w = this.nodeWidth(node, depth);
                const hasKids = this.hasChildren(node);
                this.positions.set(node.id, { x, y, w, h: metricsFor(depth).height, depth, node, hasKids });
                const kids = this.visibleChildren(node);
                if (!kids.length) return;
                const childX = x + w + (hasKids ? TOGGLE_GAP + CHILD_GAP : CHILD_GAP);
                let total = 0;
                kids.forEach((c, i) => {
                    total += heights.get(c.id);
                    if (i < kids.length - 1) total += this.gapBetween(c, kids[i + 1], depth);
                });
                let cur = y - total / 2;
                kids.forEach((c, i) => {
                    place(c, childX, cur, depth + 1);
                    cur += heights.get(c.id);
                    if (i < kids.length - 1) cur += this.gapBetween(c, kids[i + 1], depth);
                });
            };
            const total = subtree(this.data, 0);
            place(this.data, 0, -total / 2, 0);
        }

        bounds(ids) {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            (ids || Array.from(this.positions.keys())).forEach((id) => {
                const p = this.positions.get(id);
                if (!p) return;
                const right = p.x + p.w + (p.hasKids ? TOGGLE_GAP + TOGGLE_R : 0);
                minX = Math.min(minX, p.x);
                maxX = Math.max(maxX, right);
                minY = Math.min(minY, p.y - p.h / 2);
                maxY = Math.max(maxY, p.y + p.h / 2);
            });
            if (minX === Infinity) return { x: 0, y: 0, w: 1, h: 1 };
            return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        }

        subtreeIds(id) {
            const out = [];
            const walk = (node) => {
                if (!this.positions.has(node.id)) return;
                out.push(node.id);
                this.visibleChildren(node).forEach(walk);
            };
            const hit = this.index.get(id);
            if (hit) walk(hit.node);
            return out;
        }

        /* ---------- drawing ---------- */

        render() {
            if (!this.svgElement || !this.data) return;
            const focusedId = document.activeElement && document.activeElement.closest
                ? (document.activeElement.closest('.rm-node') || {}).dataset?.id
                : null;

            this.layout();
            const svg = this.svgElement;
            svg.innerHTML = '';
            const viewport = svgEl('g', { class: 'rm-viewport' });
            const links = svgEl('g', { class: 'rm-links' });
            const nodes = svgEl('g', { class: 'rm-nodes' });
            viewport.appendChild(links);
            viewport.appendChild(nodes);
            svg.appendChild(viewport);
            this.viewport = viewport;

            const searching = this.matches.size > 0;
            const drawn = new Set();
            this.positions.forEach((p, id) => {
                const hit = this.index.get(id);
                const color = hit.key ? `var(--dom-${hit.key}, var(--dom-default))` : 'var(--dom-default)';
                const isNew = this.rendered.size > 0 && !this.rendered.has(id);

                // Connector from the parent's toggle to this pill
                if (hit.parent) {
                    const pp = this.positions.get(hit.parent.id);
                    const x1 = pp.x + pp.w + TOGGLE_GAP + TOGGLE_R;
                    const y1 = pp.y;
                    const x2 = p.x;
                    const y2 = p.y;
                    const mid = x1 + Math.min(18, (x2 - x1) * 0.45);
                    const dy = y2 - y1;
                    const r = Math.min(5, Math.abs(dy) / 2);
                    const sgn = dy > 0 ? 1 : -1;
                    const d = Math.abs(dy) < 0.5
                        ? `M ${x1} ${y1} H ${x2}`
                        : `M ${x1} ${y1} H ${mid - r} Q ${mid} ${y1} ${mid} ${y1 + sgn * r} V ${y2 - sgn * r} Q ${mid} ${y2} ${mid + r} ${y2} H ${x2}`;
                    const path = svgEl('path', {
                        d,
                        class: `rm-link d${Math.min(p.depth, 3)}${isNew ? ' rm-enter' : ''}${searching && !this.matches.has(id) ? ' is-dim' : ''}`
                    });
                    path.style.setProperty('--c', color);
                    links.appendChild(path);
                }

                nodes.appendChild(this.createNode(p, color, isNew, searching));
                drawn.add(id);
            });
            this.rendered = drawn;
            this.applyTransform();

            if (focusedId) {
                const el = svg.querySelector(`.rm-node[data-id="${CSS.escape(focusedId)}"]`);
                if (el) el.focus({ preventScroll: true });
            }
        }

        createNode(p, color, isNew, searching) {
            const { node, depth, w, h, hasKids } = p;
            const d = Math.min(depth, 3);
            const expanded = this.expandedNodes.has(node.id);
            const g = svgEl('g', {
                class: `rm-node d${d}${hasKids ? ' has-kids' : ''}${expanded ? ' is-open' : ''}${this.matches.has(node.id) ? ' is-match' : ''}${searching && !this.matches.has(node.id) ? ' is-dim' : ''}`,
                transform: `translate(${p.x} ${p.y})`,
                tabindex: 0,
                role: 'treeitem',
                'aria-level': depth + 1,
                'aria-label': node.title,
                'data-id': node.id
            });
            if (hasKids) g.setAttribute('aria-expanded', String(expanded));
            g.style.setProperty('--c', color);

            const body = svgEl('g', { class: `rm-body${isNew ? ' rm-enter' : ''}` });
            body.appendChild(svgEl('rect', { class: 'rm-pill', x: 0, y: -h / 2, width: w, height: h, rx: RADIUS }));
            const m = metricsFor(depth);
            let tx = m.padX;
            if (depth > 0) {
                body.appendChild(svgEl('rect', { class: 'rm-accent', x: 0, y: -h / 2, width: ACCENT_W, height: h, rx: 1 }));
                tx += ACCENT_W + 3;
            }
            // Corner ticks on the root and the domains (HUD-style brackets)
            if (depth <= 1) {
                const o = 3.5, l = 7;
                const x0 = -o, x1 = w + o, y0 = -h / 2 - o, y1 = h / 2 + o;
                body.appendChild(svgEl('path', {
                    class: 'rm-corners',
                    d: `M ${x0} ${y0 + l} V ${y0} H ${x0 + l} M ${x1 - l} ${y0} H ${x1} V ${y0 + l} M ${x1} ${y1 - l} V ${y1} H ${x1 - l} M ${x0 + l} ${y1} H ${x0} V ${y1 - l}`
                }));
            }
            const idx = this.indexLabel(node);
            if (idx) {
                const num = svgEl('text', { class: 'rm-num', x: tx, y: 0, dy: '0.35em', 'font-size': m.font - 2.5 });
                num.textContent = idx;
                body.appendChild(num);
                tx += this.indexWidth(node, depth);
            }
            const text = svgEl('text', { class: 'rm-label', x: tx, y: 0, dy: '0.35em', 'font-size': m.font });
            text.textContent = node.title;
            const tip = svgEl('title');
            tip.textContent = this.pathOf(node.id).map((n) => n.title).join(' › ') || node.title;
            text.appendChild(tip);
            body.appendChild(text);

            if (hasKids) {
                const cx = w + TOGGLE_GAP;
                const tg = svgEl('g', { class: 'rm-toggle', 'data-toggle': node.id });
                tg.appendChild(svgEl('rect', { class: 'rm-toggle-hit', x: cx - TOGGLE_R - 6, y: -TOGGLE_R - 6, width: TOGGLE_R * 2 + 12, height: TOGGLE_R * 2 + 12 }));
                tg.appendChild(svgEl('rect', { class: 'rm-toggle-c', x: cx - TOGGLE_R, y: -TOGGLE_R, width: TOGGLE_R * 2, height: TOGGLE_R * 2, rx: 2 }));
                const ct = svgEl('text', { class: 'rm-toggle-t', x: cx, y: 0, dy: '0.35em' });
                ct.textContent = expanded ? '−' : String(node.children.length);
                tg.appendChild(ct);
                const tt = svgEl('title');
                tt.textContent = expanded ? 'Collapse' : `Expand (${node.children.length})`;
                tg.appendChild(tt);
                body.appendChild(tg);
            }
            g.appendChild(body);
            return g;
        }

        /* ---------- pan / zoom ---------- */

        applyTransform() {
            if (this.viewport) {
                this.viewport.setAttribute('transform', `translate(${this.panX} ${this.panY}) scale(${this.zoom})`);
            }
            if (this.wrapper) this.wrapper.style.setProperty('--rm-zoom', this.zoom);
        }

        size() {
            return { W: this.wrapper.clientWidth, H: this.wrapper.clientHeight };
        }

        animateTo(panX, panY, zoom) {
            if (this.anim) cancelAnimationFrame(this.anim);
            if (reducedMotion()) {
                this.panX = panX; this.panY = panY; this.zoom = zoom;
                this.applyTransform();
                return;
            }
            const from = { x: this.panX, y: this.panY, z: this.zoom };
            const start = performance.now();
            const dur = 320;
            const step = (now) => {
                const t = easeOut(Math.min(1, (now - start) / dur));
                this.panX = from.x + (panX - from.x) * t;
                this.panY = from.y + (panY - from.y) * t;
                this.zoom = from.z + (zoom - from.z) * t;
                this.applyTransform();
                this.anim = t < 1 ? requestAnimationFrame(step) : null;
            };
            this.anim = requestAnimationFrame(step);
        }

        zoomAt(sx, sy, target, animate) {
            const z = clamp(target, this.zoomMin, this.zoomMax);
            const cx = (sx - this.panX) / this.zoom;
            const cy = (sy - this.panY) / this.zoom;
            const px = sx - cx * z;
            const py = sy - cy * z;
            if (animate) this.animateTo(px, py, z);
            else { this.zoom = z; this.panX = px; this.panY = py; this.applyTransform(); }
        }

        zoomBy(factor) {
            const { W, H } = this.size();
            this.zoomAt(W / 2, H / 2, this.zoom * factor, true);
        }

        /** Fit a set of nodes (default: everything visible) into the viewport. */
        fit(ids, opts = {}) {
            const { W, H } = this.size();
            if (!W || !H) return;
            const b = this.bounds(ids);
            const margin = opts.margin != null ? opts.margin : 40;
            let z = Math.min((W - margin * 2) / b.w, (H - margin * 2) / b.h);
            z = clamp(z, opts.min != null ? opts.min : this.zoomMin, opts.max != null ? opts.max : 1.15);
            let px = (W - b.w * z) / 2 - b.x * z;
            let py = (H - b.h * z) / 2 - b.y * z;
            // Too wide / tall to fit at this zoom: keep the start (left / anchor) in view
            if (b.w * z > W - margin * 2) px = margin - b.x * z;
            if (b.h * z > H - margin * 2 && opts.anchor) {
                const a = this.positions.get(opts.anchor);
                if (a) py = H / 2 - a.y * z;
            }
            if (opts.animate === false) {
                this.panX = px; this.panY = py; this.zoom = z; this.applyTransform();
            } else {
                this.animateTo(px, py, z);
            }
        }

        centerOnNode(nodeId) {
            if (!nodeId || nodeId === (this.data && this.data.id)) {
                this.fit(null, { anchor: this.data.id });
                return;
            }
            const p = this.positions.get(nodeId);
            if (!p) return;
            const { W, H } = this.size();
            const z = Math.max(this.zoom, 0.9);
            this.animateTo(W / 2 - (p.x + p.w / 2) * z, H / 2 - p.y * z, z);
        }

        screenPos(id) {
            const p = this.positions.get(id);
            return p ? { x: this.panX + p.x * this.zoom, y: this.panY + p.y * this.zoom } : null;
        }

        /** Pan just enough to bring a subtree into view (keeps the zoom). */
        reveal(id) {
            const ids = this.subtreeIds(id);
            const b = this.bounds(ids);
            const { W, H } = this.size();
            const m = 32;
            const z = this.zoom;
            const left = this.panX + b.x * z, right = left + b.w * z;
            const top = this.panY + b.y * z, bottom = top + b.h * z;
            let dx = 0, dy = 0;
            if (right > W - m) dx = Math.max((W - m) - right, m - left);
            if (left + dx < m) dx = m - left;
            if (b.h * z <= H - m * 2) {
                if (bottom > H - m) dy = (H - m) - bottom;
                if (top + dy < m) dy = m - top;
            } else {
                const node = this.screenPos(id);
                dy = H / 2 - node.y;
            }
            if (dx || dy) this.animateTo(this.panX + dx, this.panY + dy, z);
        }

        /** Expand / collapse a node, keeping it fixed on screen. */
        toggleNodeExpansion(nodeId, event) {
            if (event) { event.preventDefault(); event.stopPropagation(); }
            const before = this.screenPos(nodeId);
            const opening = !this.expandedNodes.has(nodeId);
            if (opening) this.expandedNodes.add(nodeId);
            else this.collapseNodeAndDescendants(nodeId);
            this.render();
            const after = this.screenPos(nodeId);
            if (before && after) {
                this.panX += before.x - after.x;
                this.panY += before.y - after.y;
                this.applyTransform();
            }
            if (opening) this.reveal(nodeId);
            if (this.onChange) this.onChange(nodeId);
        }

        flash(id) {
            const el = this.svgElement.querySelector(`.rm-node[data-id="${CSS.escape(id)}"]`);
            if (!el) return;
            el.classList.remove('is-flash');
            void el.getBoundingClientRect();
            el.classList.add('is-flash');
            el.focus({ preventScroll: true });
        }
    }

    /* ======================================================================
       Wiring
       ====================================================================== */

    document.addEventListener('DOMContentLoaded', () => {
        const svg = document.getElementById('roadmap-svg');
        const wrapper = document.getElementById('roadmap-wrapper');
        if (!svg || !wrapper || !window.roadmapData) return;
        if (window.__roadmapRendererInitialized) return;
        window.__roadmapRendererInitialized = true;

        const container = document.getElementById('roadmap');
        const outline = document.getElementById('roadmap-outline');
        const search = document.getElementById('roadmap-search');
        const results = document.getElementById('roadmap-results');
        const toast = document.getElementById('roadmap-toast');

        const renderer = new RoadmapRenderer(window.roadmapOptions || {});
        renderer.setData(window.roadmapData);
        renderer.setInitialExpansion();

        let view = 'map';
        let mapDirty = true;
        let fittedOnce = false;

        const renderMap = (refit) => {
            renderer.render();
            mapDirty = false;
            if (refit || !fittedOnce) {
                renderer.fit(null, { anchor: renderer.data.id, min: 0.75, max: 1, animate: false });
                fittedOnce = true;
            }
        };

        /* ---------- outline ---------- */

        const chevron = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg>';

        const buildOutline = () => {
            if (!outline) return;
            const make = (node, depth) => {
                const li = document.createElement('li');
                const hit = renderer.info(node.id);
                li.className = `ol-item d${Math.min(depth, 3)}`;
                li.dataset.id = node.id;
                li.setAttribute('role', 'treeitem');
                if (hit.key) li.style.setProperty('--c', `var(--dom-${hit.key}, var(--dom-default))`);
                const row = document.createElement('div');
                row.className = 'ol-row';
                const kids = renderer.hasChildren(node);
                if (kids) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'ol-toggle';
                    btn.dataset.toggle = node.id;
                    btn.setAttribute('aria-label', `${node.title} (${node.children.length})`);
                    btn.innerHTML = chevron;
                    row.appendChild(btn);
                } else {
                    const sp = document.createElement('span');
                    sp.className = 'ol-leaf';
                    sp.setAttribute('aria-hidden', 'true');
                    row.appendChild(sp);
                }
                const a = document.createElement('a');
                a.className = 'ol-link';
                a.href = node.url || '#';
                if (node.n) {
                    const num = document.createElement('span');
                    num.className = 'ol-num';
                    num.textContent = String(node.n);
                    a.appendChild(num);
                }
                const tt = document.createElement('span');
                tt.className = 'ol-title';
                tt.textContent = node.title;
                a.appendChild(tt);
                row.appendChild(a);
                if (kids) {
                    const c = document.createElement('span');
                    c.className = 'ol-count';
                    c.textContent = String(node.children.length);
                    row.appendChild(c);
                }
                li.appendChild(row);
                if (kids) {
                    const ul = document.createElement('ul');
                    ul.className = 'ol-group';
                    ul.setAttribute('role', 'group');
                    node.children.forEach((c) => ul.appendChild(make(c, depth + 1)));
                    li.appendChild(ul);
                }
                return li;
            };
            const root = document.createElement('ul');
            root.className = 'ol-tree';
            root.setAttribute('role', 'tree');
            root.setAttribute('aria-label', renderer.data.title);
            (renderer.data.children || []).forEach((c) => root.appendChild(make(c, 1)));
            outline.innerHTML = '';
            outline.appendChild(root);
        };

        const syncOutline = () => {
            if (!outline) return;
            outline.querySelectorAll('.ol-item').forEach((li) => {
                const hit = renderer.info(li.dataset.id);
                if (!hit || !renderer.hasChildren(hit.node)) return;
                const open = renderer.expandedNodes.has(li.dataset.id);
                li.classList.toggle('is-open', open);
                li.setAttribute('aria-expanded', String(open));
                const btn = li.querySelector(':scope > .ol-row > .ol-toggle');
                if (btn) btn.setAttribute('aria-expanded', String(open));
            });
            outline.querySelectorAll('.ol-item.is-match, .ol-item.is-flash').forEach((li) => li.classList.remove('is-match'));
            renderer.matches.forEach((id) => {
                const li = outline.querySelector(`.ol-item[data-id="${CSS.escape(id)}"]`);
                if (li) li.classList.add('is-match');
            });
        };

        if (outline) {
            buildOutline();
            outline.addEventListener('click', (e) => {
                const btn = e.target.closest('.ol-toggle');
                if (!btn) return;
                const id = btn.dataset.toggle;
                if (renderer.expandedNodes.has(id)) renderer.collapseNodeAndDescendants(id);
                else renderer.expandedNodes.add(id);
                mapDirty = true;
                syncOutline();
            });
        }

        /* ---------- views ---------- */

        const viewButtons = container.querySelectorAll('.rm-view-btn');
        const setView = (v, remember) => {
            view = v === 'outline' && outline ? 'outline' : 'map';
            container.dataset.view = view;
            viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
            wrapper.hidden = view !== 'map';
            if (outline) outline.hidden = view !== 'outline';
            if (view === 'map') {
                if (mapDirty) renderMap(!fittedOnce);
            } else {
                syncOutline();
            }
            if (remember) { try { localStorage.setItem('roadmap-view', view); } catch (e) {} }
        };
        viewButtons.forEach((b) => b.addEventListener('click', () => setView(b.dataset.view, true)));
        renderer.onChange = () => { if (outline) syncOutline(); };

        let initialView = null;
        try { initialView = localStorage.getItem('roadmap-view'); } catch (e) {}
        if (!initialView) initialView = container.clientWidth < 640 ? 'outline' : 'map';
        setView(initialView, false);
        if (view === 'map') renderMap(true);

        // Re-measure once web fonts are in, so pill widths match the real text
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                renderer.widthCache.clear();
                if (view === 'map') renderMap(true); else mapDirty = true;
            });
        }

        /* ---------- global controls (kept for the toolbar buttons) ---------- */

        const refresh = (fitAll) => {
            if (view === 'map') {
                renderer.render();
                renderer.fit(null, fitAll ? { anchor: renderer.data.id } : { anchor: renderer.data.id, min: 0.75, max: 1 });
            } else {
                mapDirty = true;
                syncOutline();
            }
        };

        window.roadmapRenderer = renderer;
        window.expandAllRoadmap = () => { renderer.expandAll(renderer.data); refresh(true); };
        window.collapseAllRoadmap = () => {
            renderer.expandedNodes.clear();
            renderer.expandedNodes.add(renderer.data.id);
            refresh(false);
        };
        window.centerRoadmapRoot = () => {
            if (view !== 'map') return;
            renderer.fit(null, { anchor: renderer.data.id });
        };

        /* ---------- reveal a node (search result / legend chip) ---------- */

        const revealNode = (id, wholeBranch) => {
            renderer.expandPathTo(id);
            if (wholeBranch) renderer.expandedNodes.add(id);
            if (view === 'map') {
                renderer.render();
                if (wholeBranch) renderer.fit(renderer.subtreeIds(id), { max: 1, min: 0.55, anchor: id });
                else renderer.centerOnNode(id);
                setTimeout(() => renderer.flash(id), reducedMotion() ? 0 : 330);
            } else {
                mapDirty = true;
                syncOutline();
                const li = outline.querySelector(`.ol-item[data-id="${CSS.escape(id)}"]`);
                if (li) {
                    li.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
                    li.classList.remove('is-flash');
                    void li.offsetWidth;
                    li.classList.add('is-flash');
                    const link = li.querySelector('.ol-link');
                    if (link) link.focus({ preventScroll: true });
                }
            }
        };

        container.querySelectorAll('.rm-chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                const domain = (renderer.data.children || []).find((d) => d.key === chip.dataset.domain);
                if (domain) revealNode(domain.id, true);
            });
        });

        /* ---------- map interaction ---------- */

        // Clicks: count bubble toggles, pill opens the page (root toggles)
        let suppressClick = false;
        svg.addEventListener('click', (e) => {
            if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
            const toggle = e.target.closest('.rm-toggle');
            if (toggle) { renderer.toggleNodeExpansion(toggle.dataset.toggle, e); return; }
            const nodeEl = e.target.closest('.rm-node');
            if (!nodeEl) return;
            const hit = renderer.info(nodeEl.dataset.id);
            if (!hit) return;
            if (hit.node.url) window.location.href = hit.node.url;
            else if (renderer.hasChildren(hit.node)) renderer.toggleNodeExpansion(hit.node.id, e);
        });

        // Keyboard on focused nodes
        svg.addEventListener('keydown', (e) => {
            const nodeEl = e.target.closest('.rm-node');
            if (!nodeEl) return;
            const id = nodeEl.dataset.id;
            const hit = renderer.info(id);
            const focus = (nid) => {
                const el = svg.querySelector(`.rm-node[data-id="${CSS.escape(nid)}"]`);
                if (el) { el.focus({ preventScroll: true }); renderer.reveal(nid); }
            };
            const siblings = hit.parent ? hit.parent.children : [hit.node];
            const idx = siblings.indexOf(hit.node);
            switch (e.key) {
                case 'Enter':
                    e.preventDefault();
                    if (hit.node.url) window.location.href = hit.node.url;
                    else renderer.toggleNodeExpansion(id);
                    break;
                case ' ':
                    e.preventDefault();
                    if (renderer.hasChildren(hit.node)) renderer.toggleNodeExpansion(id);
                    break;
                case 'ArrowRight':
                    e.preventDefault();
                    if (!renderer.hasChildren(hit.node)) break;
                    if (!renderer.expandedNodes.has(id)) renderer.toggleNodeExpansion(id);
                    else focus(hit.node.children[0].id);
                    break;
                case 'ArrowLeft':
                    e.preventDefault();
                    if (renderer.expandedNodes.has(id) && hit.parent) renderer.toggleNodeExpansion(id);
                    else if (hit.parent) focus(hit.parent.id);
                    break;
                case 'ArrowDown':
                    e.preventDefault();
                    if (idx < siblings.length - 1) focus(siblings[idx + 1].id);
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    if (idx > 0) focus(siblings[idx - 1].id);
                    break;
                default:
            }
        });

        // Pan with mouse / one finger, pinch with two fingers (pointer events)
        const pointers = new Map();
        let dragStart = null;
        let pinchStart = null;
        wrapper.addEventListener('pointerdown', (e) => {
            if (e.target.closest('.rm-zoom') || e.button > 0) return;
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pointers.size === 1) {
                dragStart = { x: e.clientX, y: e.clientY, panX: renderer.panX, panY: renderer.panY, moved: false };
            } else if (pointers.size === 2) {
                const [a, b] = Array.from(pointers.values());
                const rect = wrapper.getBoundingClientRect();
                pinchStart = {
                    dist: Math.hypot(a.x - b.x, a.y - b.y),
                    zoom: renderer.zoom,
                    cx: (a.x + b.x) / 2 - rect.left,
                    cy: (a.y + b.y) / 2 - rect.top
                };
                dragStart = null;
            }
        });
        window.addEventListener('pointermove', (e) => {
            if (!pointers.has(e.pointerId)) return;
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pinchStart && pointers.size === 2) {
                const [a, b] = Array.from(pointers.values());
                const dist = Math.hypot(a.x - b.x, a.y - b.y);
                renderer.zoomAt(pinchStart.cx, pinchStart.cy, pinchStart.zoom * (dist / pinchStart.dist), false);
                suppressClick = true;
                return;
            }
            if (!dragStart) return;
            const dx = e.clientX - dragStart.x;
            const dy = e.clientY - dragStart.y;
            if (!dragStart.moved && Math.hypot(dx, dy) < 4) return;
            if (!dragStart.moved) {
                dragStart.moved = true;
                if (renderer.anim) cancelAnimationFrame(renderer.anim);
                wrapper.classList.add('grabbing');
            }
            renderer.panX = dragStart.panX + dx;
            renderer.panY = dragStart.panY + dy;
            renderer.applyTransform();
        });
        const endPointer = (e) => {
            if (!pointers.has(e.pointerId)) return;
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinchStart = null;
            if (dragStart && dragStart.moved) suppressClick = true;
            if (pointers.size === 0) {
                dragStart = null;
                wrapper.classList.remove('grabbing');
                // A click event (if any) follows synchronously; reset afterwards
                setTimeout(() => { suppressClick = false; }, 0);
            }
        };
        window.addEventListener('pointerup', endPointer);
        window.addEventListener('pointercancel', endPointer);

        // Wheel: Ctrl/Cmd (or trackpad pinch) zooms; plain wheel scrolls the page,
        // except in full screen where there is no page to scroll.
        let toastTimer = null;
        wrapper.addEventListener('wheel', (e) => {
            const fullscreen = container.classList.contains('is-fullscreen');
            if (!(e.ctrlKey || e.metaKey || fullscreen)) {
                if (toast) {
                    toast.hidden = false;
                    clearTimeout(toastTimer);
                    toastTimer = setTimeout(() => { toast.hidden = true; }, 1400);
                }
                return;
            }
            e.preventDefault();
            const rect = wrapper.getBoundingClientRect();
            const factor = Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.0018));
            renderer.zoomAt(e.clientX - rect.left, e.clientY - rect.top, renderer.zoom * factor, false);
        }, { passive: false });

        // Zoom buttons + full screen
        container.querySelectorAll('.rm-zoom-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const z = btn.dataset.zoom;
                if (z === 'in') renderer.zoomBy(1.25);
                else if (z === 'out') renderer.zoomBy(0.8);
                else if (z === 'fullscreen') setFullscreen(!container.classList.contains('is-fullscreen'));
            });
        });

        const fsBtn = container.querySelector('[data-zoom="fullscreen"]');
        const setFullscreen = (on) => {
            container.classList.toggle('is-fullscreen', on);
            document.documentElement.classList.toggle('roadmap-fullscreen', on);
            if (fsBtn) fsBtn.setAttribute('aria-pressed', String(on));
            if (on && view !== 'map') setView('map', false);
            requestAnimationFrame(() => renderer.fit(null, { anchor: renderer.data.id, max: 1 }));
        };
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && container.classList.contains('is-fullscreen') && document.activeElement !== search) {
                setFullscreen(false);
            }
        });

        // Keep the view sensible when the stage is resized (sidebar toggle, rotation)
        if (window.ResizeObserver) {
            let last = { w: wrapper.clientWidth, h: wrapper.clientHeight };
            new ResizeObserver(() => {
                const w = wrapper.clientWidth, h = wrapper.clientHeight;
                if (!w || !h) return;
                renderer.panX += (w - last.w) / 2;
                renderer.panY += (h - last.h) / 2;
                last = { w, h };
                renderer.applyTransform();
            }).observe(wrapper);
        }

        /* ---------- search ---------- */

        if (search && results) {
            const entries = [];
            renderer.index.forEach((hit, id) => {
                if (!hit.parent) return;
                entries.push({
                    id,
                    title: hit.node.title,
                    lower: hit.node.title.toLowerCase(),
                    depth: hit.depth,
                    path: renderer.pathOf(id).slice(0, -1).map((n) => n.title).join(' › ')
                });
            });
            let active = -1;
            let current = [];
            let timer = null;

            const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
            const highlight = (title, q) => {
                const i = title.toLowerCase().indexOf(q);
                if (i < 0) return escapeHtml(title);
                return escapeHtml(title.slice(0, i)) + '<mark>' + escapeHtml(title.slice(i, i + q.length)) + '</mark>' + escapeHtml(title.slice(i + q.length));
            };
            const close = () => {
                results.hidden = true;
                search.setAttribute('aria-expanded', 'false');
                search.removeAttribute('aria-activedescendant');
                active = -1;
            };
            const setActive = (i) => {
                const items = results.querySelectorAll('.rm-result');
                items.forEach((el, k) => el.setAttribute('aria-selected', String(k === i)));
                active = i;
                if (items[i]) {
                    search.setAttribute('aria-activedescendant', items[i].id);
                    items[i].scrollIntoView({ block: 'nearest' });
                }
            };
            const applyMatches = (ids) => {
                renderer.matches = new Set(ids);
                if (view === 'map') renderer.render(); else { mapDirty = true; syncOutline(); }
            };
            const runSearch = () => {
                const q = search.value.trim().toLowerCase();
                if (!q) { current = []; applyMatches([]); close(); results.innerHTML = ''; return; }
                current = entries
                    .filter((en) => en.lower.includes(q))
                    .sort((a, b) => (b.lower.startsWith(q) - a.lower.startsWith(q)) || (a.depth - b.depth) || a.title.localeCompare(b.title));
                applyMatches(current.map((en) => en.id));
                results.innerHTML = current.length
                    ? current.slice(0, 30).map((en, i) => `<li class="rm-result" role="option" id="rm-result-${i}" data-id="${en.id}" aria-selected="false"><span class="rm-result-title">${highlight(en.title, q)}</span>${en.path ? `<span class="rm-result-path">${escapeHtml(en.path)}</span>` : ''}</li>`).join('')
                    : `<li class="rm-result-empty">${escapeHtml(results.dataset.empty || 'No results')}</li>`;
                results.hidden = false;
                search.setAttribute('aria-expanded', 'true');
                active = -1;
            };
            const choose = (id) => {
                close();
                revealNode(id, false);
            };

            search.addEventListener('input', () => {
                clearTimeout(timer);
                timer = setTimeout(runSearch, 90);
            });
            search.addEventListener('focus', () => { if (search.value.trim() && current.length) { results.hidden = false; search.setAttribute('aria-expanded', 'true'); } });
            search.addEventListener('keydown', (e) => {
                const count = Math.min(current.length, 30);
                if (e.key === 'ArrowDown' && count) { e.preventDefault(); setActive((active + 1) % count); }
                else if (e.key === 'ArrowUp' && count) { e.preventDefault(); setActive((active - 1 + count) % count); }
                else if (e.key === 'Enter') {
                    e.preventDefault();
                    const pick = current[active >= 0 ? active : 0];
                    if (pick) choose(pick.id);
                } else if (e.key === 'Escape') {
                    if (!results.hidden) close();
                    else if (search.value) { search.value = ''; runSearch(); }
                }
            });
            results.addEventListener('mousedown', (e) => e.preventDefault());
            results.addEventListener('click', (e) => {
                const li = e.target.closest('.rm-result');
                if (li) choose(li.dataset.id);
            });
            document.addEventListener('click', (e) => {
                if (!e.target.closest('.rm-search')) close();
            });
        }
    });

    // Globals
    window.RoadmapRenderer = RoadmapRenderer;
    window.MindmapRenderer = RoadmapRenderer;
})();

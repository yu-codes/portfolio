/**
 * Topic pages: highlight the table-of-contents entry of the section being read.
 * Works with both scroll roots (desktop .main-scroll, phone document scroll).
 */
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', () => {
        const toc = document.querySelector('.article-topic .article-toc');
        const body = document.querySelector('.article-topic .article-body');
        if (!toc || !body) return;
        // Narrow screens: the TOC sits above the text, so start it collapsed
        if (toc.tagName === 'DETAILS' && window.innerWidth < 1200) toc.open = false;
        if (!('IntersectionObserver' in window)) return;

        const links = new Map();
        toc.querySelectorAll('a[href^="#"]').forEach((a) => {
            const id = decodeURIComponent(a.getAttribute('href').slice(1));
            if (id) links.set(id, a);
        });
        const headings = Array.from(body.querySelectorAll('h2[id], h3[id], h4[id]')).filter((h) => links.has(h.id));
        if (!headings.length) return;

        const scroller = document.getElementById('main-scroll');
        const root = scroller && scroller.scrollHeight > scroller.clientHeight ? scroller : null;
        const visible = new Set();
        let current = null;

        const setActive = (id) => {
            if (id === current) return;
            if (current && links.has(current)) links.get(current).classList.remove('is-active');
            current = id;
            if (id && links.has(id)) {
                const a = links.get(id);
                a.classList.add('is-active');
                // Keep the active entry visible inside a scrolling sticky TOC
                if (toc.scrollHeight > toc.clientHeight) {
                    const top = a.offsetTop - toc.clientHeight / 2;
                    toc.scrollTo({ top, behavior: 'auto' });
                }
            }
        };

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                if (e.isIntersecting) visible.add(e.target.id);
                else visible.delete(e.target.id);
            });
            // First heading in the reading zone, or the last one scrolled past
            const inZone = headings.find((h) => visible.has(h.id));
            if (inZone) { setActive(inZone.id); return; }
            const rootTop = root ? root.getBoundingClientRect().top : 0;
            let passed = null;
            headings.forEach((h) => { if (h.getBoundingClientRect().top - rootTop < 0) passed = h.id; });
            if (passed) setActive(passed);
        }, { root, rootMargin: '0px 0px -65% 0px', threshold: 0 });

        headings.forEach((h) => observer.observe(h));
    });
})();

/**
 * Experience duration - computed client-side from a fixed start date so it
 * stays accurate over time without needing a rebuild.
 */
(function () {
    'use strict';

    function elapsedMonths(startDateStr) {
        const start = new Date(startDateStr + 'T00:00:00');
        const now = new Date();
        if (isNaN(start.getTime()) || now < start) return 0;

        let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
        if (now.getDate() < start.getDate()) months--;
        return Math.max(0, months);
    }

    function formatExperience(months, el) {
        const years = Math.floor(months / 12);
        const remMonths = months % 12;
        const yearsWord = el.dataset.i18nYears || 'yr';
        const monthsWord = el.dataset.i18nMonths || 'mo';
        const suffix = el.dataset.i18nSuffix ?? 'Experience';
        const isZh = document.documentElement.lang === 'zh';

        const parts = [];
        if (years > 0) parts.push(`${years} ${yearsWord}`);
        if (remMonths > 0 || years === 0) parts.push(`${remMonths} ${monthsWord}`);

        if (!suffix) return parts.join(' ');
        return isZh ? `${parts.join(' ')}${suffix}` : `${parts.join(' ')} ${suffix}`;
    }

    // Sidebar badge (full "X yr Y mo Experience" text) - may appear twice in
    // the DOM (desktop sidebar + mobile flyout panel), hence querySelectorAll.
    document.querySelectorAll('.experience-badge[data-start]').forEach((el) => {
        const textEl = el.querySelector('.experience-badge-text');
        if (!textEl) return;
        textEl.textContent = formatExperience(elapsedMonths(el.dataset.start), el);
    });
})();

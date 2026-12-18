/**
 * Theme Toggle - 深色/淺色模式切換
 */
function initializeThemeToggle() {
    // 主題初始 class 已由 <head> 內的同步 inline script 設定，避免淺色閃爍(FOUC)
    const html = document.documentElement;

    // 綁定所有 .theme-toggle 按鈕（桌面 + 手機面板各一個）
    document.querySelectorAll('.theme-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            if (html.classList.contains('dark')) {
                html.classList.remove('dark');
                localStorage.setItem('theme', 'light');
            } else {
                html.classList.add('dark');
                localStorage.setItem('theme', 'dark');
            }
        });
    });
}

/**
 * Mobile Menu - 手機導覽選單
 */
function initializeMobileMenu() {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const overlay = document.getElementById('mobile-nav-overlay');
    const closeBtn = document.getElementById('mobile-nav-close');
    
    if (!menuBtn || !overlay) return;
    
    menuBtn.addEventListener('click', () => {
        overlay.classList.add('active');
        document.body.style.overflow = 'hidden';
    });
    
    function closeMenu() {
        overlay.classList.remove('active');
        document.body.style.overflow = '';
    }
    
    if (closeBtn) closeBtn.addEventListener('click', closeMenu);
    
    // Close when clicking the backdrop
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeMenu();
    });
    
    // Close on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlay.classList.contains('active')) {
            closeMenu();
        }
    });
}

/**
 * Sidebar collapse (desktop) - the topbar hamburger hides/shows the sidebar.
 * The state is applied before first paint by the inline script in baseof.html.
 */
function initializeSidebarCollapse() {
    const btn = document.getElementById('sidebar-collapse-btn');
    if (!btn) return;
    const html = document.documentElement;
    const sync = () => btn.setAttribute('aria-pressed', String(html.classList.contains('sidebar-collapsed')));
    sync();
    btn.addEventListener('click', () => {
        const collapsed = html.classList.toggle('sidebar-collapsed');
        try { localStorage.setItem('sidebar', collapsed ? 'collapsed' : 'open'); } catch (e) {}
        sync();
    });
}

/**
 * On desktop the page scrolls inside .main-scroll (the topbar stays fixed).
 * Focus it on load so arrow keys / PageDown / Space scroll the page at once.
 */
function focusMainScroll() {
    const scroller = document.getElementById('main-scroll');
    if (!scroller || window.innerWidth <= 768) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    scroller.focus({ preventScroll: true });
}

/**
 * Initialize All
 */
document.addEventListener('DOMContentLoaded', () => {
    initializeThemeToggle();
    initializeMobileMenu();
    initializeSidebarCollapse();
    focusMainScroll();
});

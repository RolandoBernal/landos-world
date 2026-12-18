(() => {
  const root = document.documentElement;
  const standalone = matchMedia('(display-mode: standalone)');
  // The native shell is an installed app too, but WKWebView reports neither
  // display-mode: standalone nor navigator.standalone — detect it directly.
  const nativeApp = Boolean(globalThis.Capacitor?.isNativePlatform?.());
  // Presentation adapters only; the existing router continues to own navigation.
  const apps = new Map([
    ['', 'home'], ['/', 'home'], ['/settings', 'settings'],
    ['/daily-chief-briefing', 'briefing'], ['/weather', 'weather'],
    ['/lee-lees-tracker', 'llt'], ['/digital-clock', 'clock'],
    ['/violet-sprints', 'sprints'], ['/violet-futbol-game-tracker', 'vfgt'],
    ['/road-bike-checklist', 'checklist'], ['/maintenance-total', 'imt'],
    ['/violet-dineros', 'lwvd'],
    ['/workout-tracker', 'lwwt'],
    ['/tire-pressure-calculator', 'tpc'],
    ['/levi-school-agenda', 'lsa'],
  ]);
  // iOS can pan the visual viewport away from layout-viewport zero when
  // the keyboard opens. LLT's fixed status scrim is anchored to the
  // layout viewport, so move only the scrim to the visible top; the
  // document layout and its scrolling stay native.
  function updateLLTViewport() {
    if (root.dataset.statusApp === 'llt') {
      const top = `${Math.max(0, globalThis.visualViewport?.offsetTop || 0)}px`;
      if (root.style.getPropertyValue('--status-viewport-top') !== top) {
        root.style.setProperty('--status-viewport-top', top);
      }
    } else {
      root.style.removeProperty('--status-viewport-top');
    }
  }
  function update() {
    const installed = nativeApp || standalone.matches || navigator.standalone === true;
    const app = apps.get(location.hash.slice(1)) || '';
    if (installed && app) root.dataset.statusApp = app;
    else delete root.dataset.statusApp;
    if (nativeApp) root.dataset.nativeApp = 'true';
    else delete root.dataset.nativeApp;
    updateLLTViewport();
  }
  globalThis.visualViewport?.addEventListener('resize', updateLLTViewport, { passive: true });
  globalThis.visualViewport?.addEventListener('scroll', updateLLTViewport, { passive: true });
  addEventListener('hashchange', update);
  addEventListener('pageshow', update);
  standalone.addEventListener('change', update);
  update();
})();

// 全屏开关。能用 Fullscreen API 就真全屏；不能用（iPhone Safari）或被拒绝时，只由页面把画布铺满。
// 状态变化时调用 onChange(active)，布局由调用方改。
export function createFullscreen(doc, onChange) {
  let active = false;
  const set = on => { active = on; onChange(on); };
  // 旧浏览器的这两个方法不返回 Promise，也可能直接抛异常；失败了页面状态照样有效。
  const attempt = async fn => { try { await fn(); } catch { /* 忽略 */ } };

  // 用户也会用 Esc 或系统手势退出，以浏览器的状态为准。
  doc.addEventListener('fullscreenchange', () => set(!!doc.fullscreenElement));

  function enter() {
    set(true);
    const root = doc.documentElement;
    if (doc.fullscreenEnabled && root.requestFullscreen) attempt(() => root.requestFullscreen());
  }
  function exit() {
    set(false);
    if (doc.fullscreenElement) attempt(() => doc.exitFullscreen());
  }
  return {
    get active() { return active; },
    toggle: () => (active ? exit() : enter()),
    exit,
  };
}

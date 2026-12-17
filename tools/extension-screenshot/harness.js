// Screenshot harness: stands in for Twitch's helper and the game server, so the real extension
// page renders a fixed state. The state comes from the frame's ?state= (see shoot.mjs).
(() => {
  const state = JSON.parse(decodeURIComponent(new URLSearchParams(location.search).get('state')));
  window.Twitch = { ext: {
    viewer: { isLinked: true, opaqueId: 'U1' },
    actions: { requestIdShare() {} },
    onAuthorized(cb) { setTimeout(() => cb({ token: 't', helixToken: 'h', userId: '1', channelId: '1' }), 0); },
    onContext() {}, onVisibilityChanged() {},
  } };
  window.WebSocket = class {
    constructor() {
      this.readyState = 1;
      setTimeout(() => {
        this.onopen?.();
        const send = (m) => this.onmessage?.({ data: JSON.stringify(m) });
        send({ t: 'auth-ok', user: { name: 'NeonNova' }, live: true });
        send({ t: 'welcome' });
        send({ t: 'ctrl', state, you: { id: '1', name: 'NeonNova', watcher: false } });
      }, 0);
    }
    send() {}
    close() {}
  };
})();

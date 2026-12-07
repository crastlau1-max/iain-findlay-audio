// Live page: the Twitch player is always on the page. When the channel is offline,
// Twitch shows its own offline screen and past broadcasts.
import { $, api } from './lib.js?v=32';
import { onStatus, refreshStatus, renderPill } from './nav.js?v=32';

export function mountLive(channel) {
  const screen = $('#live-screen');
  if (!screen) return;
  const meta = $('#live-meta-text');
  const dot = $('#live-dot');
  const follow = $('#live-follow');
  const toggle = $('#sim-toggle');
  const toggleWrap = $('#sim-wrap');
  const parent = location.hostname || 'localhost';
  const frame = document.createElement('iframe');
  frame.src = `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=${encodeURIComponent(parent)}&muted=true&autoplay=false`;
  frame.title = `twitch.tv/${channel}`;
  frame.allow = 'autoplay; fullscreen';
  frame.allowFullscreen = true;
  frame.loading = 'lazy';
  screen.replaceChildren(frame);
  if (follow) follow.href = `https://www.twitch.tv/${encodeURIComponent(channel)}`;

  onStatus(s => {
    if (!meta || !meta.isConnected) return;
    const isLive = Boolean(s && s.live);
    if (dot) dot.classList.toggle('is-live', isLive);
    meta.textContent = isLive ? (s.title ? `On air now · ${s.title}` : 'On air now') : `Off-air · twitch.tv/${channel}`;
    if (follow) follow.textContent = isLive ? 'Watch on Twitch' : 'Follow on Twitch';
    if (toggleWrap) toggleWrap.hidden = !(s.canSimulate && new URLSearchParams(location.search).has('demo'));
    if (toggle) toggle.checked = Boolean(isLive && s.source === 'simulated');
  });
  toggle?.addEventListener('change', async () => {
    try { const s = await api('/api/twitch/simulate', { method: 'POST', body: { live: toggle.checked } }); renderPill(s); refreshStatus(); }
    catch { toggle.checked = !toggle.checked; }
  });
}

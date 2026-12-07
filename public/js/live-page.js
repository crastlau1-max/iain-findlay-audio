import { api } from './lib.js?v=11';
import { initNav } from './nav.js?v=11';
import { mountLive } from './live.js?v=11';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);

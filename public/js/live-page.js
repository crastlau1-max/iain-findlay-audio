import { api } from './lib.js?v=18';
import { initNav } from './nav.js?v=18';
import { mountLive } from './live.js?v=18';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
